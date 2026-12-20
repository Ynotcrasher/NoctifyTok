'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, session, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { DEFAULTS, PROFILES, LANGUAGES, readConfig, writeConfig, normalize, chromiumDns } = require('./config.cjs');
const { isMediaHost, createCdnRelay } = require('./network.cjs');
const {readPresentation,savePresentation,contentBounds,keyboardAction}=require('./presentation.cjs');

const HOME='https://www.tiktok.com/';
const SMOKE=process.argv.includes('--smoke');
function trace(message){if(SMOKE)console.log('[smoke] '+message);}
async function step(name, work, ms=12000){
  trace('begin '+name);
  let timer;
  try {
    const value=await Promise.race([Promise.resolve().then(work),new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(new Error(name+' timed out after '+ms+' ms')),ms);
    })]);
    trace('ok '+name);
    return value;
  } finally {clearTimeout(timer);}
}
trace('main entered');
const configFile=path.join(app.getPath('userData'),'network-profile.json');
let cfg=readConfig(configFile);
const quicAtLaunch=cfg.disableQuic;
if(quicAtLaunch) app.commandLine.appendSwitch('disable-quic');
if(SMOKE) app.disableHardwareAcceleration();
let win, view, ses, relay, busy=false, quitting=false, htmlFullscreen=false;
const presentationFile=path.join(app.getPath('userData'),'presentation.json');
let presentation=SMOKE?{mode:'app',panel:false}:readPresentation(presentationFile);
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
function presentationState(){
  return {...presentation,fullscreen:Boolean(win&&!win.isDestroyed()&&(win.isFullScreen()||htmlFullscreen))};
}
function layout(){
  if(!win || !view || win.isDestroyed())return;
  const [width,height]=win.getContentSize();
  view.setBounds(contentBounds(width,height,presentationState()));
}
function syncPresentation(){layout();send('presentation',presentationState());}
function setPresentation(patch){
  presentation={...presentation,...patch};
  if(!SMOKE){
    try{savePresentation(presentationFile,presentation);}catch{log({kind:'ui',status:'Не удалось сохранить вид окна'});}
  }
  syncPresentation();
  return presentationState();
}
function handlePresentationAction(action){
  if(!win||win.isDestroyed())return presentationState();
  const state=presentationState();
  if(action==='fullscreen' || (action==='exit-fullscreen'&&state.fullscreen)){
    if(htmlFullscreen){
      // Exit site-requested fullscreen without suppressing the web application's own API.
      view.webContents.executeJavaScript('document.fullscreenElement ? document.exitFullscreen() : Promise.resolve()').catch(()=>{});
      htmlFullscreen=false;
    }
    win.setFullScreen(action==='fullscreen'?!state.fullscreen:false);
    syncPresentation();
    if(view&&!view.webContents.isDestroyed())view.webContents.focus();
  } else if(action==='settings'&&!state.fullscreen){
    setPresentation({panel:!presentation.panel});
    if(presentation.panel)win.webContents.focus();
    else view.webContents.focus();
  } else if(action==='mode'&&!state.fullscreen){
    setPresentation({mode:presentation.mode==='web'?'app':'web'});
  }
  return presentationState();
}
function wireKeyboard(wc){
  wc.on('before-input-event',(event,input)=>{
    const action=keyboardAction(input,presentationState().fullscreen);
    if(action){event.preventDefault();handlePresentationAction(action);}
  });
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
    await step('locale override',()=>wc.debugger.sendCommand('Emulation.setLocaleOverride',{locale:lang.replace('-','_')}));
    await step('timezone override',()=>wc.debugger.sendCommand('Emulation.setTimezoneOverride',{timezoneId:PROFILES[cfg.profile].timezone||''}));
  }catch(err) {
    log({kind:'profile',status:'Часовой пояс / locale не применились'});
    if(wc.debugger.isAttached())wc.debugger.detach();
    if(SMOKE)throw err;
  }
}
async function configureNetwork() {
  updateStatus({state:'starting',network:'Настройка DNS…',error:''});
  app.configureHostResolver(chromiumDns(cfg));
  await step('direct proxy',()=>ses.setProxy({mode:'direct'}));
  await step('close connections',()=>ses.closeAllConnections());
  if(relay){await relay.close();relay=null;}
  await step('clear DNS cache',()=>ses.clearHostResolverCache());
  if(cfg.smartCdn && quicAtLaunch) {
    try {
      relay=await createCdnRelay({mode:cfg.dns,log});
      await step('install PAC',()=>ses.setProxy({mode:'pac_script',pacScript:relay.pacUrl}));
      const route=await step('resolve CDN PAC',()=>ses.resolveProxy('https://v16.tiktokcdn.com/example.mp4'));
      const mainRoute=await step('resolve main PAC',()=>ses.resolveProxy(HOME));
      if(!route.includes('127.0.0.1:'+relay.port) || mainRoute!=='DIRECT') throw new Error('PAC verification failed');
      updateStatus({proxy:'Локальный CDN-ретранслятор',network:'DNS + CDN'});
      log({kind:'network',status:'Локальная маршрутизация CDN проверена'});
    }catch(err){
      trace('PAC failed: '+err.message);
      await step('direct proxy',()=>ses.setProxy({mode:'direct'}));
      if(relay){await relay.close();relay=null;}
      updateStatus({proxy:'Прямое соединение',network:'DNS',error:'CDN-режим не запустился; оставлен прямой доступ.'});
      log({kind:'network',status:'PAC недоступен, прямой режим'});
    }
  } else {
    updateStatus({proxy:'Прямое соединение',network:cfg.dns==='system'?'Системный DNS':'DNS-over-HTTPS'});
    if(cfg.smartCdn && !quicAtLaunch)updateStatus({error:'Для CDN-режима нужен выключенный QUIC. Перезапусти приложение.'});
  }
  await step('clear DNS cache',()=>ses.clearHostResolverCache());
  updateStatus({state:'ready'});
}
function snapshot(){return {cfg,status,presentation:presentationState(),logs:logs.slice(),quicAtLaunch,profiles:Object.entries(PROFILES).map(([id,p])=>({id,...p})),languages:LANGUAGES,version:app.getVersion()};}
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
  handle('presentation',action=>handlePresentationAction(action));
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
    await ses.clearStorageData();await ses.clearCache();await step('close connections',()=>ses.closeAllConnections());loadHome();
    log({kind:'network',status:'Сессия очищена'});return {ok:true};
  });
}
async function start(){
  trace('app ready');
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
  win=new BrowserWindow({show:!SMOKE,width:1320,height:840,minWidth:900,minHeight:580,title:'NoctifyTok',backgroundColor:'#101219',autoHideMenuBar:true,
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
  win.on('enter-full-screen',syncPresentation);
  win.on('leave-full-screen',syncPresentation);
  wireKeyboard(win.webContents);
  wireKeyboard(view.webContents);
  win.on('closed',()=>{if(view&&!view.webContents.isDestroyed())view.webContents.close();view=null;win=null;});
  const wc=view.webContents;
  wc.on('enter-html-full-screen',()=>{htmlFullscreen=true;syncPresentation();});
  wc.on('leave-html-full-screen',()=>{htmlFullscreen=false;syncPresentation();});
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
  await step('shell load',()=>win.loadFile(path.join(__dirname,'index.html')));
  // A new WebContentsView does not necessarily have a renderer target.
  // Initialize one locally before sending CDP Emulation commands.
  await step('initialize view',()=>wc.loadURL('about:blank'));
  await configureNetwork();await setLocale(wc);
  if(SMOKE) {
    if(!win||!view||!ses)throw new Error('Missing app component');
    const actual=await step('check main route',()=>ses.resolveProxy('https://www.tiktok.com/'));
    if(actual!=='DIRECT')throw new Error('Main site is not direct');
    if(cfg.smartCdn && quicAtLaunch && (!relay||!status.proxy.includes('CDN')))throw new Error('CDN relay failed smoke check');
    const ui=await step('renderer IPC',()=>win.webContents.executeJavaScript('window.noctify.snapshot().then(s => ({version:s.version, state:s.status.state, profile:s.cfg.profile}))'));
    if(ui.version!==app.getVersion()||ui.state!=='ready'||ui.profile!==cfg.profile)throw new Error('Shell IPC snapshot mismatch');
    const before=view.getBounds();
    if(before.x!==64||before.y!==0)throw new Error('App mode bounds mismatch');
    await step('test settings panel',()=>win.webContents.executeJavaScript("window.noctify.presentation('settings')"));
    if(view.getBounds().x!==364)throw new Error('Settings panel bounds mismatch');
    await step('test web mode',()=>win.webContents.executeJavaScript("window.noctify.presentation('mode')"));
    if(view.getBounds().x!==300||view.getBounds().y!==70)throw new Error('Web mode bounds mismatch');
    await step('restore app mode',()=>win.webContents.executeJavaScript("(async()=>{await window.noctify.presentation('mode');await window.noctify.presentation('settings')})()"));
    if(view.getBounds().x!==64||view.getBounds().y!==0)throw new Error('Restore app mode bounds mismatch');
    // Native window transitions require a visible desktop; the Windows package
    // is exercised here, while headless runs cover bounds in unit tests.
    if(process.platform==='win32')await step('test fullscreen toggle',async()=>{
      win.show();
      win.focus();
      await win.webContents.executeJavaScript("document.getElementById('fullscreen').click()");
      // On some platforms the native transition completes asynchronously.
      for(let attempt=0;attempt<30&&!win.isFullScreen();attempt++)await new Promise(r=>setTimeout(r,50));
      if(!win.isFullScreen())throw new Error('Native fullscreen did not activate');
      const [width,height]=win.getContentSize();
      const bounds=view.getBounds();
      if(bounds.x!==0||bounds.y!==0||bounds.width!==width||bounds.height!==height)throw new Error('Fullscreen bounds mismatch');
      wc.focus();
      wc.sendInputEvent({type:'keyDown',keyCode:'Escape'});
      for(let attempt=0;attempt<30&&win.isFullScreen();attempt++)await new Promise(r=>setTimeout(r,50));
      if(win.isFullScreen())throw new Error('Escape did not exit fullscreen');
      if(view.getBounds().x!==64||view.getBounds().y!==0)throw new Error('Fullscreen restore bounds mismatch');
    });
    const timezone=await step('verify view timezone',()=>wc.executeJavaScript('Intl.DateTimeFormat().resolvedOptions().timeZone'));
    if(PROFILES[cfg.profile].timezone && timezone!==PROFILES[cfg.profile].timezone)throw new Error('Timezone mismatch: '+timezone);
    if(relay){await step('close relay',()=>relay.close());relay=null;}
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
  if(SMOKE){console.error('[smoke] '+(err.stack||err.message));app.exit(1);return;}
  dialog.showErrorBox('NoctifyTok','Не удалось запустить клиент. '+err.message);app.exit(1);
});
