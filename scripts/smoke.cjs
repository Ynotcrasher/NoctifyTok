'use strict';
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const executable = process.argv[2] ? path.resolve(process.argv[2]) : require('electron');
const packaged = Boolean(process.argv[2]);
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'noctify-smoke-'));
const args = [...(packaged ? [] : ['.']), '--smoke', '--user-data-dir='+userData];
console.log('Smoke executable: '+executable);
const child = spawn(executable, args, { stdio:['ignore','pipe','pipe'], windowsHide:true, env:{...process.env,ELECTRON_ENABLE_LOGGING:'1'} });
let marker=false, timedOut=false, tail='';
child.stdout.on('data', chunk=>{
  process.stdout.write(chunk);
  tail=(tail+chunk.toString()).slice(-4000);
  if(tail.includes('NOCTIFY_SMOKE_OK'))marker=true;
});
child.stderr.on('data', chunk=>process.stderr.write(chunk));
const timer=setTimeout(()=>{
  timedOut=true;
  console.error('Electron smoke process exceeded 90 seconds');
  if(process.platform==='win32')spawnSync('taskkill',['/pid',String(child.pid),'/t','/f'],{stdio:'inherit'});
  else child.kill('SIGKILL');
},90000);
child.once('error',error=>{
  clearTimeout(timer);console.error(error);process.exitCode=1;
});
child.once('close',(code,signal)=>{
  clearTimeout(timer);
  try{fs.rmSync(userData,{recursive:true,force:true,maxRetries:3,retryDelay:150});}catch{}
  if(timedOut||code!==0||!marker){
    console.error('Smoke failed: exit='+code+' signal='+signal+' marker='+marker);
    process.exitCode=1;
  }
});
