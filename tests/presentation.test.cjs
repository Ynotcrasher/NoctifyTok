'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {contentBounds,keyboardAction,normalizePresentation,readPresentation,savePresentation}=require('../src/presentation.cjs');
test('native mode fills all space except rail and optional settings',()=>{
  assert.deepEqual(contentBounds(1280,720,{mode:'app',panel:false}),{x:64,y:0,width:1216,height:720});
  assert.deepEqual(contentBounds(1280,720,{mode:'app',panel:true}),{x:364,y:0,width:916,height:720});
});
test('web mode preserves technical header and footer',()=>{
  assert.deepEqual(contentBounds(1280,720,{mode:'web',panel:true}),{x:300,y:70,width:980,height:622});
});
test('fullscreen always uses the entire window, regardless of panel and mode',()=>{
  for(const mode of ['app','web'])for(const panel of [true,false]){
    assert.deepEqual(contentBounds(1920,1080,{mode,panel,fullscreen:true}),{x:0,y:0,width:1920,height:1080});
  }
});
test('keyboard commands handle fullscreen and do not steal normal Escape',()=>{
  const key=(key,extra={})=>({key,type:'keyDown',...extra});
  assert.equal(keyboardAction(key('F11'),false),'fullscreen');
  assert.equal(keyboardAction(key('F11'),true),'fullscreen');
  assert.equal(keyboardAction(key('Escape'),true),'exit-fullscreen');
  assert.equal(keyboardAction(key('Escape'),false),null);
  assert.equal(keyboardAction(key('F10'),false),'mode');
  assert.equal(keyboardAction(key('F10'),true),null);
  assert.equal(keyboardAction(key(',',{control:true}),false),'settings');
  assert.equal(keyboardAction(key('F11',{isAutoRepeat:true}),false),null);
});
test('presentation preferences persist independently, without fullscreen state',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'noctify-ui-')),file=path.join(tmp,'ui.json');
  try{
    assert.deepEqual(readPresentation(file),{mode:'app',panel:false});
    savePresentation(file,{mode:'web',panel:true,fullscreen:true});
    assert.deepEqual(readPresentation(file),{mode:'web',panel:true});
    assert.deepEqual(normalizePresentation({mode:'invalid',panel:'true'}),{mode:'app',panel:false});
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
