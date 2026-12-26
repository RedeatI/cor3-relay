import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import{readFileSync}from'node:fs';const source=readFileSync(new URL('../extension/popup.js',import.meta.url),'utf8');const start=source.indexOf('  let masterReadRetry ='),end=source.indexOf('  refreshMasterAdmission();',start);const code=source.slice(start,end);
function setup({valid=true}={}){let message='后台核对超时，结果未知。';const controls=Object.fromEntries(['autoDecryptToggle','autoIceWallToggle','autoSimpleDecryptToggle'].map(id=>[id,{disabled:true,closest:()=>null}]));const c={setTimeout:()=>1,clearTimeout(){},centerPreferenceReady:false,document:{getElementById:id=>controls[id]||null},helperModeToggle:{disabled:false},Cor3SolverPopup:{current:async()=>{if(!valid)throw Error('STALE');return{values:{helperMode:false,autoDecryptEnabled:true,autoIceWallEnabled:true,autoSimpleDecryptEnabled:true}}}},Cor3CenterUi:{resolve:()=>assert.fail('no FREEL dependency')},statusLabel(){},renderMasterUnknown:(m,p)=>{if(!p)message=m},renderMaster(){}};vm.runInNewContext(code,c);return{c,controls,message:()=>message}}
test('actual popup three prefs admitted with account probe unavailable',async()=>{const f=setup();assert.equal(await f.c.refreshMasterAdmission(),true);assert.ok(Object.values(f.controls).every(x=>!x.disabled&&x.checked));assert.equal(f.c.helperModeToggle.disabled,false)});
test('stale page preserves uncertain command outcome rather than inventing no save',async()=>{const f=setup({valid:false});assert.equal(await f.c.refreshMasterAdmission(true),false);assert.equal(f.message(),'后台核对超时，结果未知。');assert.equal(f.c.helperModeToggle.disabled,true)});
const panel=source.slice(source.indexOf('  if (sidePanelBtn &&'),source.indexOf('// src/popup/timestamps.js'));
function panelFixture({available=true,hidden=false}={}){
 let click,opens=0,closes=0,complete;
 const button={hidden,disabled:true,setAttribute(){},addEventListener:(name,fn)=>{assert.equal(name,'click');click=fn;}};
 const status={hidden:true};
 vm.runInNewContext(panel,{
  sidePanelBtn:button,t:en=>en,document:{getElementById:()=>status},window:{close:()=>{closes++;}},
  Cor3CenterUi:{panelReady:Promise.resolve(available),panel:event=>{assert.equal(event.isTrusted,true);opens++;return new Promise((resolve,reject)=>{complete={resolve,reject};});}},
 });
 return {button,status,click:event=>click?.(event),opens:()=>opens,closes:()=>closes,finish:()=>complete};
}
test('toolbar waits for window readiness, then consumes only a trusted click synchronously',async()=>{
 const f=panelFixture();
 await f.click({isTrusted:true});
 assert.equal(f.opens(),0);
 await f.click({isTrusted:false});
 assert.equal(f.opens(),0);
 const open=f.click({isTrusted:true});
 assert.equal(f.opens(),1);
 assert.equal(f.button.disabled,true);
 await f.click({isTrusted:true});
 assert.equal(f.opens(),1);
 f.finish().resolve();
 await open;
 assert.equal(f.closes(),1);
});
test('failed side panel open leaves the popup available to retry with its own status',async()=>{
 const f=panelFixture();
 await Promise.resolve();
 const open=f.click({isTrusted:true});
 f.finish().reject(Error('native open failed'));
 await open;
 assert.equal(f.closes(),0);
 assert.equal(f.button.disabled,false);
 assert.equal(f.status.hidden,false);
 assert.match(readFileSync(new URL('../extension/popup.html',import.meta.url),'utf8'),/data-i18n-key="popup.sidePanelOpenFailed" hidden>The browser could not open the side panel/);
});
test('a side panel or unsupported browser does not offer the open button',async()=>{
 for(const options of [{hidden:true},{available:false}]){
  const f=panelFixture(options);
  await Promise.resolve();
  assert.equal(f.button.hidden,true);
  await f.click({isTrusted:true});
  assert.equal(f.opens(),0);
 }
});
test('side-panel layout packs sections even when the first section immediately follows the header',()=>{
 const mode=source.slice(source.indexOf('  (function detectMode()'),source.indexOf('  if (sidePanelBtn &&'));
 class Element {
  constructor(id=''){
   this.id=id;this.children=[];this.nodeType=1;this.style={};this.classList={contains:()=>false};
  }
  get nextSibling(){return this.parent?.children[this.parent.children.indexOf(this)+1];}
  remove(){if(this.parent)this.parent.children.splice(this.parent.children.indexOf(this),1);}
  appendChild(element){element.remove();element.parent=this;this.children.push(element);}
  querySelector(){return null;}
  querySelectorAll(){return [];}
  after(element){this.parent.children.splice(this.parent.children.indexOf(this)+1,0,element);element.parent=this.parent;}
 }
 const header=new Element('header'),section=new Element('pinnedTimersSection'),main=new Element('mainView');
 main.appendChild(header);
 main.appendChild(section);
 main.querySelector=selector=>selector==='.header-row'?header:null;
 const sidePanelBtn={hidden:false},classes=[];
 vm.runInNewContext(mode,{URLSearchParams,sidePanelBtn,window:{location:{search:'?mode=sidepanel'}},document:{
  body:{classList:{add:name=>classes.push(name)}},createElement:()=>new Element(),
  getElementById:id=>id===main.id?main:id===section.id?section:null,
 }});
 assert.deepEqual(classes,['mode-sidepanel']);
 assert.equal(sidePanelBtn.hidden,true);
 assert.deepEqual(main.children.map(element=>element.id),['header','popoutGrid']);
 assert.equal(main.children[1].children[0].children[0],section);
});
test('panel opens without account gate and expedition version is visible',()=>{assert.ok(!panel.includes('getCor3Tab'));assert.ok(panel.includes('Cor3CenterUi.panel(event)'));const html=readFileSync(new URL('../extension/popup.html',import.meta.url),'utf8');const manifest=JSON.parse(readFileSync(new URL('../extension/manifest.json',import.meta.url),'utf8'));assert.ok(html.includes(' '+(manifest.version_name||manifest.version)+'</p>'));assert.ok(source.includes('"popup.resumeSaved"'))});

test('account preferences recover after a delayed read without reviving a closed or changed popup',async()=>{
 const sourceSlice=source.slice(source.indexOf('  var centerFullPreferenceReady'),source.indexOf('  var helperModeToggle ='));
 assert.match(sourceSlice,/readAccountPreferences/);
 for(const mode of ['later','replaced','close','incomplete','pending-close','ambiguous','outage']){
  const timers=new Map(),events={};let attempt=0,reads=0,rendered=0,release;
  const c={window:{addEventListener:(key,fn)=>events[key]=fn},
    setTimeout(fn,delay){timers.set(delay,fn);return delay;},clearTimeout:id=>timers.delete(id),
    Cor3CenterUi:{ready:Promise.resolve(null),binding:async()=>{
     attempt++;
     if(mode==='replaced')throw Error('CENTER_UI_REOPEN_REQUIRED');
     if(mode==='ambiguous')throw Error('CENTER_ACCOUNT_AMBIGUOUS');
     if(mode==='outage'||(attempt===1&&mode!=='incomplete'&&mode!=='pending-close'))throw Error('CENTER_ACCOUNT_NOT_READY');
    }},
    Cor3CenterStore:{get:async()=>{
     reads++;
     if(mode==='pending-close')await new Promise(resolve=>release=resolve);
     if(mode==='incomplete'&&reads===1)return {autoDailyHackEnabled:true};
     return {autoUpdateMarkets:false,autoDailyHackEnabled:true};
    }},state:{isHelper:false},renderMaster(){rendered++;},
    updateAutoUpdateMarketsStatus(){},updateDailyHackStatusLabel(){},
    autoUpdateMarketsToggle:{indeterminate:true},autoDailyHackToggle:{indeterminate:true,disabled:true}};
  vm.runInNewContext(sourceSlice,c);
  const flush=async()=>{for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));};
  await flush();
  if(mode==='close'||mode==='pending-close'){events.pagehide();release?.();await flush();}
  assert.equal(rendered,0);
  for(let i=0;i<4&&timers.size;i++){
   const [delay,fn]=[...timers][0];timers.delete(delay);assert.equal(delay,2500*2**i);fn();await flush();
  }
  assert.equal(timers.size,0);
  const ok=['later','incomplete'].includes(mode);
  assert.equal(c.autoDailyHackToggle.disabled,!ok,mode);
  assert.equal(c.centerFullPreferenceReady,ok);
  assert.equal(rendered,ok?1:0);
  if(ok){assert.equal(c.autoUpdateMarketsToggle.checked,false);assert.equal(c.autoDailyHackToggle.checked,true);}
  else assert.equal(c.autoUpdateMarketsToggle.indeterminate,true);
  if(mode==='outage')assert.equal(attempt,4);
  if(['ambiguous','replaced'].includes(mode))assert.equal(attempt,1);
 }
});
