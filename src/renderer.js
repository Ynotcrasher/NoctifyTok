'use strict';
const api=window.noctify;
const el=id=>document.getElementById(id);
let entries=0;
function text(id,value){el(id).textContent=value??'';}
function status(data){
  text('network',data.network);text('proxy',data.proxy);text('page',data.page);
  el('state-dot').className='dot '+data.state;
  const labels={ready:'Готово',starting:'Настройка сети…',loading:'Загрузка страницы…',error:'Ошибка загрузки'};
  text('bottom-state',labels[data.state]||data.state);
  el('error').hidden=!data.error;text('error',data.error);
}
function addLog(item){
  if(entries===0)el('logs').replaceChildren();
  const line=document.createElement('div');line.className='log-row';
  const meta=document.createElement('div');meta.className='log-meta';
  meta.textContent=(item.at||'').slice(11,19)+' · '+(item.host||item.kind||'');
  const value=document.createElement('div');
  value.className=/FAIL|ERR|HTTP [45]|LOAD -/.test(item.status||'')?'log-bad':'log-good';
  value.textContent=[item.status,item.ip,item.ms!=null?item.ms+' ms':null,item.candidates!=null?item.candidates+' IP':null].filter(Boolean).join(' · ');
  line.append(meta,value);el('logs').append(line);entries++;
  if(entries>150){el('logs').firstElementChild.remove();entries--;}
  el('logs').scrollTop=el('logs').scrollHeight;
}
function clearLogs(){
  entries=0;const empty=document.createElement('span');empty.className='empty';empty.textContent='Ожидание запросов…';el('logs').replaceChildren(empty);
}
function options(id,values){const select=el(id);select.replaceChildren();for(const [v,label] of values){const o=document.createElement('option');o.value=v;o.textContent=label;select.append(o);}}
function fill(data){
  const c=data.cfg;
  options('profile',data.profiles.map(p=>[p.id,p.name]));
  options('language',data.languages.map(l=>[l,l]));
  for(const name of ['profile','language','dns'])el(name).value=c[name];
  for(const name of ['smartCdn','disableQuic'])el(name).checked=c[name];
  el('restart').hidden=c.disableQuic===data.quicAtLaunch;
}
for(const command of ['home','back','forward','reload'])el(command).addEventListener('click',()=>api.navigate(command));
function renderPresentation(data){
  document.body.classList.toggle('app-mode',data.mode==='app');
  document.body.classList.toggle('web-mode',data.mode==='web');
  document.body.classList.toggle('collapsed',!data.panel);
  document.body.classList.toggle('fullscreen',data.fullscreen);
  el('panel').setAttribute('aria-expanded',String(data.panel));
  el('mode').setAttribute('aria-pressed',String(data.mode==='app'));
  el('mode').title=data.mode==='app'?'Веб-интерфейс · F10':'Режим приложения · F10';
  el('fullscreen').setAttribute('aria-pressed',String(data.fullscreen));
}
for(const [id,action] of [['panel','settings'],['close-panel','settings'],['mode','mode'],['fullscreen','fullscreen']]){
  el(id).addEventListener('click',async()=>renderPresentation(await api.presentation(action)));
}
api.onPresentation(renderPresentation);
el('settings').addEventListener('submit',async e=>{
  e.preventDefault();el('apply').disabled=true;text('feedback','Применяем…');
  try{
    const cfg={profile:el('profile').value,language:el('language').value,dns:el('dns').value,smartCdn:el('smartCdn').checked,disableQuic:el('disableQuic').checked};
    const result=await api.save(cfg);
    if(!result.ok){text('feedback',result.error);return;}
    fill(result.snapshot);status(result.snapshot.status);text('feedback',result.restart?'Для изменения QUIC требуется перезапуск.':'Профиль применён.');
  }catch{text('feedback','Ошибка применения профиля.');}finally{el('apply').disabled=false;}
});
el('restart').onclick=()=>api.restart();
el('clear').onclick=()=>api.clearLog();
el('export').onclick=async()=>{try{const result=await api.exportLog();if(result.saved)text('feedback','Журнал сохранён.');}catch{text('feedback','Не удалось сохранить журнал.');}};
el('reset-session').onclick=()=>api.resetSession();
api.onStatus(status);api.onLog(addLog);api.onResetLog(clearLogs);
api.snapshot().then(data=>{text('version',data.version);fill(data);status(data.status);renderPresentation(data.presentation);clearLogs();data.logs.forEach(addLog);});
