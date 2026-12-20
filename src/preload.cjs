'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const invoke=(name,...args)=>ipcRenderer.invoke(name,...args);
const subscribe=(name,callback)=>{const handler=(_event,data)=>callback(data);ipcRenderer.on(name,handler);return()=>ipcRenderer.removeListener(name,handler);};
contextBridge.exposeInMainWorld('noctify',Object.freeze({
  snapshot:()=>invoke('snapshot'),navigate:cmd=>invoke('navigate',cmd),panel:open=>invoke('panel',open),
  save:cfg=>invoke('save',cfg),restart:()=>invoke('restart'),clearLog:()=>invoke('clear-log'),
  exportLog:()=>invoke('export-log'),resetSession:()=>invoke('reset-session'),
  onStatus:cb=>subscribe('status',cb),onLog:cb=>subscribe('log',cb),onResetLog:cb=>subscribe('reset-log',cb)
}));
