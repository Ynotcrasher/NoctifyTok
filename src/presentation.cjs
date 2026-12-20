'use strict';
const fs=require('node:fs');
const path=require('node:path');
const DEFAULT_PRESENTATION=Object.freeze({mode:'app',panel:false});
function normalizePresentation(value){
  return {mode:value?.mode==='web'?'web':'app',panel:value?.panel===true};
}
function readPresentation(file){
  try{return normalizePresentation(JSON.parse(fs.readFileSync(file,'utf8')));}
  catch{return {...DEFAULT_PRESENTATION};}
}
function savePresentation(file,value){
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file+'.tmp',JSON.stringify(normalizePresentation(value),null,2));
  fs.renameSync(file+'.tmp',file);
}
function contentBounds(width,height,{mode,panel,fullscreen}){
  const app=mode!=='web';
  const x=fullscreen?0:(app?64:0)+(panel?300:0);
  const y=fullscreen?0:app?0:70;
  const footer=fullscreen||app?0:28;
  return {x,y,width:Math.max(1,width-x),height:Math.max(1,height-y-footer)};
}
function keyboardAction(input,fullscreen){
  if(input.type!=='keyDown'||input.isAutoRepeat||input.alt||input.meta||input.shift)return null;
  if(!input.control && input.key==='F11')return 'fullscreen';
  if(!input.control && input.key==='Escape' && fullscreen)return 'exit-fullscreen';
  if(!input.control && input.key==='F10' && !fullscreen)return 'mode';
  if(input.control && input.key===',' && !fullscreen)return 'settings';
  return null;
}
module.exports={DEFAULT_PRESENTATION,normalizePresentation,readPresentation,savePresentation,contentBounds,keyboardAction};
