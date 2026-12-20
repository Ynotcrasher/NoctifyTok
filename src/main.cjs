'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, session, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { DEFAULTS, PROFILES, LANGUAGES, readConfig, writeConfig, normalize, chromiumDns } = require('./config.cjs');
const { isMediaHost, createCdnRelay } = require('./network.cjs');

const HOME='https://www.tiktok.com/';
const configFile=path.join(app.getPath('userData'),'network-profile.json');
let cfg=readConfig(configFile);
const quicAtLaunch=cfg.disableQuic;
if(quicAtLaunch) app.commandLine.appendSwitch('disable-quic');
let win, view, ses, relay, busy=false, quitting=false, panelOpen=true;
const logs=[];
let status={state:'starting',network:'Инициализация',proxy:'—',page:'www.tiktok.com',error:''};

function updateStatus(patch) { status={...status,...patch}; send('status', status); }
function send(channel,value) { if(win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel,value); }
function log(entry) {
  const clean={at:new Date().toISOString(),kind:entry.kind,host:entry.host,status:entry.status,ip:entry.ip,ms:entry.ms,candidates:entry.candidates};
  logs.push(clean); if(logs.length>250) logs.shift(); send('log',clean);
}
function safeHost(raw) {try{return new URL(raw).hostname;}catch{return '';}}
function allowedNavigation(raw) {
  try {
    const u=new URL(raw);
    return u.protocol==='https:' && (u.hostname==='tiktok.com'||u.hostname.endsWith('.tiktok.com')||
      ['accounts.google.com','appleid.apple.com','www.facebook.com'].includes(u.hostname));
  }catch{return false;}
}
function layout(){
  if(!win || !view || win.isDestroyed())return;
  const [width,height]=win.getContentSize();
  const top=70, left=panelOpen?300:0, footer=28;
  view.setBounds({x:left,y:top,width:Math.max(1,width-left),height:Math.max(1,height-top-footer)});
}
function webGuards(wc) {
  wc.on('will-navigate',(e,url)=>{if(!allowedNavigation(url))e.preventDefault();});
  wc.on('will-redirect',(e,url)=>{if(!allowedNavigation(url))e.preventDefault();});
  wc.setWindowOpenHandler(({url})=>{
    if(!allowedNavigation(url))return {action:'deny'};
    return {action:'allow',overrideBrowserWindowOptions:{width:520,height:700,autoHideMenuBar:true,webPreferences:{
      session:ses,sandbox:true,nodeIntegration:false,contextIsolation:true,webSecurity:true,spellcheck:false
    }}};
  });
  wc.on('did-create-window',child=>webGuards(child.webContents));
  wc.on('will-attach-webview',event=>event.preventDefault());
}
async function setLocale(wc) {
  const ua=ses.getUserAgent().replace(/\sElectron\/[^\s]+/g,'').replace(/\snoctifytok\/[^\s]+/gi,'').replace(/\sNoctifyTok\/[^\s]+/gi,'');
  const lang=cfg.language, fallback=lang.split('-')[0];
  ses.setUserAgent(ua,lang+','+fallback);
  wc.setUserAgent(ua);
  try{
    if(!wc.debugger.isAttached())wc.debugger.attach('1.3');
    await wc.debugger.sendCommand('Emulation.setLocaleOverride',{locale:lang.replace('-','_')});
    await wc.debugger.sendCommand('Emulation.setTimezoneOverride',{timezoneId:PROFILES[cfg.profile].timezone||''});
  }catch { log({kind:'profile',status:'Часовой пояс / locale не применились'}); }
}
async function configureNetwork() {
  updateStatus({state:'starting',network:'Настройка DNS…',error:''});
  app.configureHostResolver(chromiumDns(cfg));
  await ses.setProxy({mode:'direct'});
  await ses.closeAllConnections();
  if(relay){await relay.close();relay=null;}
  await ses.clearHostResolverCache();
  if(cfg.smartCdn && quicAtLaunch) {
    try {
      relay=await createCdnRelay({mode:cfg.dns,log});
      await ses.setProxy({mode:'pac_script',pacScript:relay.pacUrl});
      const route=await ses.resolveProxy('https://v16.tiktokcdn.com/example.mp4');
      const mainRoute=await ses.resolveProxy(HOME);
      if(!route.includes('127.0.0.1:'+relay.port) || mainRoute!=='DIRECT') throw new Error('PAC verification failed');
      updateStatus({proxy:'Локальный CDN-ретранслятор',network:'DNS + CDN'});
      log({kind:'network',status:'Локальная маршрутизация CDN проверена'});
    }catch{
      await ses.setProxy({mode:'direct'});
      if(relay){await relay.close();relay=null;}
      updateStatus({proxy:'Прямое соединение',network:'DNS',error:'CDN-режим не запустился; оставлен прямой доступ.'});
      log({kind:'network',status:'PAC недоступен, прямой режим'});
    }
  } else {
    updateStatus({proxy:'Прямое соединение',network:cfg.dns==='system'?'Системный DNS':'DNS-over-HTTPS'});
    if(cfg.smartCdn && !quicAtLaunch)updateStatus({error:'Для CDN-режима нужен выключенный QUIC. Перезапусти приложение.'});
  }
  await ses.clearHostResolverCache();
  updateStatus({state:'ready'});
}
function snapshot(){return {cfg,status,logs:logs.slice(),quicAtLaunch,profiles:Object.entries(PROFILES).map(([id,p])=>({id,...p})),languages:LANGUAGES,version:app.getVersion()};}
function loadHome(){view.webContents.loadURL(HOME).catch(()=>{});}
function reload(){const current=view.webContents.getURL(); if(allowedNavigation(current))view.webContents.reload();else loadHome();}
function showPage(){
  const url=view.webContents.getURL();
  updateStatus({page:safeHost(url)||'www.tiktok.com'});
}
function wireIPC(){
  function handle(name,fn){ipcMain.handle(name,async(event,...arg)=>{
    if(!win||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame)throw Error('Rejected IPC sender');
    return fn(...arg);
  });}
  handle('snapshot',snapshot);
  handle('navigate',async command=>{
    const wc=view.webContents;
    if(command==='home')loadHome();
    if(command==='reload')reload();
    if(command==='back'&&wc.navigationHistory.canGoBack())wc.navigationHistory.goBack();
    if(command==='forward'&&wc.navigationHistory.canGoForward())wc.navigationHistory.goForward();
    if(command==='stop')wc.stop();
  });
  handle('panel',open=>{panelOpen=open===true;layout();return panelOpen;});
  handle('save',async input=>{
    if(busy)return {ok:false,error:'Настройки уже применяются.'};
    busy=true;
    const previous=cfg;
    try {
      cfg=normalize(input); writeConfig(configFile,cfg);
      view.webContents.stop();
      await configureNetwork(); await setLocale(view.webContents);reload();
      return {ok:true,restart:cfg.disableQuic!==quicAtLaunch, snapshot:snapshot()};
    }catch{
      cfg=previous;try{writeConfig(configFile,cfg);await configureNetwork();await setLocale(view.webContents);reload();}catch{}
      return {ok:false,error:'Не удалось применить настройки.'};
    }finally{busy=false;}
  });
  handle('restart',()=>{app.relaunch();app.quit();});
  handle('clear-log',()=>{logs.length=0;send('reset-log',[]);});
  handle('export-log',async()=>{
    const result=await dialog.showSaveDialog(win,{title:'Сохранить диагностику',defaultPath:'NoctifyTok-diagnostics.json',filters:[{name:'JSON',extensions:['json']}]});
    if(result.canceled||!result.filePath)return {saved:false};
    await fs.writeFile(result.filePath,JSON.stringify({version:app.getVersion(),cfg,quicAtLaunch,status,log:logs},null,2));
    return {saved:true};
  });
  handle('reset-session',async()=>{
    const result=await dialog.showMessageBox(win,{type:'warning',title:'Очистить сессию?',message:'Будут удалены cookies, кэш и локальная авторизация TikTok.',buttons:['Отмена','Очистить'],defaultId:0,cancelId:0});
    if(result.response!==1)return {ok:false};
    view.webContents.stop();
    await ses.clearStorageData();await ses.clearCache();await ses.closeAllConnections();loadHome();
    log({kind:'network',status:'Сессия очищена'});return {ok:true};
  });
}
async function start(){
  ses=session.fromPartition('persist:noctifytok-v1');
  ses.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
  ses.setPermissionCheckHandler(()=>false);
  ses.webRequest.onCompleted({urls:['https://*/*']},details=>{
    const host=safeHost(details.url);
    if(isMediaHost(host)||details.resourceType==='mainFrame'){
      if(isMediaHost(host)&&details.resourceType!=='media' && details.statusCode<400)return;
      log({kind:'http',host,status:'HTTP '+details.statusCode});
    }
  });
  ses.webRequest.onErrorOccurred({urls:['https://*/*']},details=>{
    const host=safeHost(details.url);
    if(isMediaHost(host)||details.resourceType==='mainFrame')log({kind:'http',host,status:String(details.error).replace(/[^A-Z0-9_:]/gi,'').slice(0,100)});
  });
  win=new BrowserWindow({width:1320,height:840,minWidth:900,minHeight:580,title:'NoctifyTok',backgroundColor:'#101219',autoHideMenuBar:true,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});
  win.removeMenu();
  win.webContents.on('will-navigate',e=>e.preventDefault());
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-attach-webview',e=>e.preventDefault());
  view=new WebContentsView({webPreferences:{session:ses,sandbox:true,nodeIntegration:false,contextIsolation:true,webSecurity:true,spellcheck:false}});
  view.setBackgroundColor('#111217');
  webGuards(view.webContents);
  win.contentView.addChildView(view);layout();
  win.on('resize',layout);
  win.on('closed',()=>{if(view&&!view.webContents.isDestroyed())view.webContents.close();view=null;win=null;});
  const wc=view.webContents;
  wc.on('did-start-loading',()=>updateStatus({state:'loading'}));
  wc.on('did-stop-loading',()=>{if(status.state!=='error')updateStatus({state:'ready'});showPage();});
  wc.on('did-navigate',showPage);wc.on('did-navigate-in-page',showPage);
  wc.on('did-fail-load',(_e,code,_description,url,isMainFrame)=>{
    if(!isMainFrame||code===-3)return;
    updateStatus({state:'error',page:safeHost(url)||'www.tiktok.com',error:'Ошибка загрузки ('+code+'). Попробуй другую DNS-настройку.'});
    log({kind:'page',host:safeHost(url),status:'LOAD '+code});
  });
  wc.on('render-process-gone',()=>updateStatus({state:'error',error:'Процесс страницы завершился. Нажми обновить.'}));
  wireIPC();
  await win.loadFile(path.join(__dirname,'index.html'));
  await configureNetwork();await setLocale(wc);
  if(process.argv.includes('--smoke')) {
    if(!win||!view||!ses)throw new Error('Missing app component');
    const actual=await ses.resolveProxy('https://www.tiktok.com/');
    if(actual!=='DIRECT')throw new Error('Main site is not direct');
    if(cfg.smartCdn && quicAtLaunch && (!relay||!status.proxy.includes('CDN')))throw new Error('CDN relay failed smoke check');
    console.log('NOCTIFY_SMOKE_OK');app.exit(0);return;
  }
  loadHome();
}
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',e=>{
  if(quitting)return;
  if(relay){e.preventDefault();quitting=true;relay.close().finally(()=>app.quit());}
});
app.whenReady().then(start).catch(err=>{
  if(process.argv.includes('--smoke')){console.error(err.message);app.exit(1);return;}
  dialog.showErrorBox('NoctifyTok','Не удалось запустить клиент. '+err.message);app.exit(1);
});
