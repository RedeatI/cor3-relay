import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const source = name => readFileSync(new URL('../extension/' + name, import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
const accountId = 'FREEL_FF000009-0009';

function pageReader(){
 const text=source('inpage-controls.js');
 const context=vm.createContext({});
 vm.runInContext(text.slice(text.indexOf(' const samePageScope='),text.indexOf('\n if(window.top'))+'\nglobalThis.readerFactory=createViewReader;',context);
 let visible=true, scope={accountId,documentId:'first'};
 const calls=[],applied=[],errors=[];
 const reader=context.readerFactory({
  scope:()=>scope,visible:()=>visible,apply:view=>applied.push(view),failed:error=>errors.push(error),
  request:expected=>new Promise(resolve=>calls.push({expected,resolve})),
 });
 return {reader,calls,applied,errors,show:state=>visible=state,change:()=>scope={accountId,documentId:'second'}};
}

test('a rapid close and reopen renders the in-flight read without waiting for another poll',async()=>{
 const f=pageReader(),first=f.reader.read();await flush();
 f.show(false);await f.reader.read();f.show(true);
 assert.equal(f.reader.read(),first);assert.equal(f.calls.length,1);
 f.calls[0].resolve({scope:f.calls[0].expected});await first;
 assert.equal(f.applied.length,1);assert.equal(f.errors.length,0);
});

test('a read cannot render after closing, changing documents or superseding it after an action',async()=>{
 const f=pageReader(),hidden=f.reader.read();await flush();f.show(false);
 f.calls[0].resolve({scope:f.calls[0].expected});await hidden;assert.equal(f.applied.length,0);
 f.show(true);const before=f.reader.read();await flush();f.change();const after=f.reader.read();await flush();
 f.calls[1].resolve({scope:f.calls[1].expected});await before;assert.equal(f.applied.length,0);
 f.reader.invalidate();const newest=f.reader.read();await flush();
 f.calls[2].resolve({scope:f.calls[2].expected});await after;assert.equal(f.applied.length,0);
 f.calls[3].resolve({scope:f.calls[3].expected});await newest;
 assert.equal(f.applied[0].scope.documentId,'second');assert.equal(f.errors.length,0);
});

function controlsPoll(){
 const sourceText=source('inpage-controls.js');
 const code=(beg,end)=>sourceText.slice(sourceText.indexOf(beg),sourceText.indexOf(end,sourceText.indexOf(beg)));
 const scope={accountId,documentId:'first'};
 const timers=new Map(),reads=[],applied=[],updates=[];
 let now=0,next=0;
 const context=vm.createContext({
  document:{visibilityState:'visible'},panel:{hidden:false},disposed:false,historyParked:false,busy:false,
  stale:false,current:{scope},timer:null,
  currentScope:()=>scope,
  client:()=>({read:expected=>new Promise(resolve=>reads.push({resolve,expected}))}),
  applyView:view=>{applied.push(view);context.current=view;context.stale=false;},
  showReadError:error=>{updates.push(error.code);context.stale=true;},
  verifyVisibleScope(){},renderSolverStatus(){},renderAutoRead(){},
  presetDeleteArmed:false,invalidatePresetPreview(){},syncPresetControls(){},
  setTimeout(callback,delay){timers.set(++next,{callback,at:now+delay});return next;},
  clearTimeout:id=>timers.delete(id)
 });
 vm.runInContext(code(' const samePageScope=',' function rememberSections(')
  +code(' const canReadPanel=',' async function act(')
  +code(' function schedule(){',' const unsubscribeJobs=')
  +code(' function refreshVisiblePanel(',' function startStatusTimer('),context);
 return {
  reads,applied,updates,timers,read:()=>context.read(),schedule:()=>context.schedule(),
  visibility(state){context.document.visibilityState=state;context.refreshVisiblePanel({isTrusted:true});},
  async tick(milliseconds){
   now+=milliseconds;
   const due=[...timers].filter(([,record])=>record.at<=now);
   for(const [id,record]of due){timers.delete(id);void record.callback();}
   await flush();
  },
  settle(index,label){const read=reads[index];read.resolve({scope:read.expected,label});}
 };
}

test('a hidden C3 panel stops cache polling but keeps an explicit read available',async()=>{
 const f=controlsPoll();f.schedule();assert.equal(f.timers.size,1);
 f.visibility('hidden');assert.equal(f.timers.size,0);
 for(let i=0;i<12;i++)await f.tick(5000);
 assert.equal(f.reads.length,0);
 const manual=f.read();await flush();assert.equal(f.reads.length,1);
 f.settle(0,'manual');await manual;
 f.schedule();assert.equal(f.timers.size,0);
 assert.equal(f.applied[0].label,'manual');
 f.visibility('visible');await flush();
 assert.equal(f.reads.length,2);
 assert.deepEqual(f.updates,['PAGE_RECHECKING']);
 f.settle(1,'visible');await flush();
 assert.equal(f.applied[1].label,'visible');
 assert.equal(f.timers.size,1);
});

test('a cache reply from before tab hiding is discarded after the foreground read starts',async()=>{
 const f=controlsPoll(),old=f.read();
 await flush();
 f.visibility('hidden');
 f.visibility('visible');
 await flush();
 assert.equal(f.reads.length,2);
 f.settle(0,'old');await old;
 assert.equal(f.applied.length,0);
 f.settle(1,'fresh');await flush();
 assert.equal(f.applied[0].label,'fresh');
});

function popupStatus(language){
 const calls=[],events={},timers=new Map();let change,nextTimer=0;
 const binding={accountId,documentId:'popup',epoch:1,tabId:2,windowId:7,url:'https://cor3.gg/'};
 let current=binding;
 const details={open:false,addEventListener:(name,fn)=>events[name]=fn};
 const output={textContent:''};
 const doc={getElementById:id=>id==='runtimeStatus'?details:output,visibilityState:'visible',
  addEventListener:(name,fn)=>events[name]=fn,removeEventListener:(name,fn)=>{if(events[name]===fn)delete events[name];}};
 const context={document:doc,Cor3UiLanguage:language,Cor3CenterUi:{binding:async()=>current},
  addEventListener:(name,fn)=>events[name]=fn,setTimeout:fn=>(timers.set(++nextTimer,fn),nextTimer),clearTimeout:id=>timers.delete(id),Cor3CenterStore:{
  get:()=>new Promise(resolve=>calls.push(resolve)),onChanged:{addListener:fn=>change=fn,removeListener:fn=>{if(change===fn)change=null;}},
 }};
 vm.runInNewContext(source('runtime-status-ui.js'),context);
 return {calls,binding,output,timers,show(state){details.open=state;events.toggle();},change:()=>change?.({automationRunLogs:{}}),replace:patch=>{current={...binding,...patch};},
  advance(){for(const [id,callback] of [...timers]){timers.delete(id);callback();}},
  hidePage:(persisted=false)=>events.pagehide({persisted}),restore:()=>events.pageshow?.({persisted:true}),
  visible(state){doc.visibilityState=state;events.visibilitychange?.();}};
}

test('the toolbar status collapses bursts into a trailing read and discards the reply from a closed view',async()=>{
 const f=popupStatus();f.show(true);await flush();assert.equal(f.calls.length,1);
 for(let i=0;i<10;i++)f.change();assert.equal(f.timers.size,1);f.advance();await flush();assert.equal(f.calls.length,1);
 f.show(false);f.show(true);
 f.calls[0]({networkRuntimeStatus:{...f.binding,active:'old',queued:[],lease:null}});await flush();
 assert.equal(f.output.textContent,'');assert.equal(f.calls.length,2);
 f.calls[1]({networkRuntimeStatus:{...f.binding,active:'current',lease:{owner:'actual'}},automationRunLogs:{...f.binding,entries:null}});await flush();
 assert.match(f.output.textContent,/执行：current/);assert.match(f.output.textContent,/排队：未读取/);
 assert.equal(f.calls.length,2);
});

test('toolbar status batches bursts between reads and cancels a refresh when the popup closes',async()=>{
 const f=popupStatus();f.show(true);await flush();
 const cached={networkRuntimeStatus:{...f.binding,active:'idle-data',queued:[],lease:null}};
 f.calls[0](cached);await flush();
 for(let i=0;i<10;i++)f.change();
 assert.equal(f.timers.size,1);assert.equal(f.calls.length,1);
 f.advance();await flush();assert.equal(f.calls.length,2);
 f.change();f.hidePage();assert.equal(f.timers.size,0);
 f.calls[1]({networkRuntimeStatus:{...f.binding,active:'closed'}});await flush();
 f.change();f.advance();await flush();
 assert.equal(f.calls.length,2);assert.match(f.output.textContent,/idle-data/);
});

test('popup timestamp labels share one account-scoped cache read and one trailing update',async()=>{
 const popup=source('popup.js');
 const elements=new Map(),calls=[];
 const ctx=vm.createContext({document:{getElementById:id=>{const element={textContent:''};elements.set(id,element);return element;}},
  Cor3CenterStore:{get:keys=>new Promise(resolve=>calls.push({keys,resolve}))},formatTimeAgo:at=>`updated ${at}`});
 vm.runInContext(popup.slice(popup.indexOf('  function renderLastUpdated('),popup.indexOf('  function formatTimeRemaining('))
  +popup.slice(popup.indexOf('  var dailyLastUpdated ='),popup.indexOf('  onLangChange(() => refreshAllTimestamps());'))+'\nglobalThis.refresh=refreshAllTimestamps;',ctx);
 const first=ctx.refresh();void ctx.refresh();await flush();
 assert.equal(calls.length,1);assert.equal(calls[0].keys.length,10);
 for(let i=0;i<6;i++)void ctx.refresh();
 calls[0].resolve({dailyOpsUpdatedAt:1});await flush();
 assert.equal(calls.length,2);calls[1].resolve({dailyOpsUpdatedAt:2,marketDataUpdatedAt:3});await first;
 assert.equal(elements.get('dailyLastUpdated').textContent,'updated 2');
 assert.equal(elements.get('coreMarketLastUpdated').textContent,'updated 3');
 assert.equal(elements.get('usolMarketLastUpdated').textContent,'');
});
test('the toolbar clears old status on collapse and never renders changed binding results',async()=>{
 const f=popupStatus();
 await flush();
 f.show(true);await flush();
 const state={...f.binding,active:'initial-fetch',queued:[],lease:null};
 f.calls[0]({networkRuntimeStatus:state});await flush();
 assert.match(f.output.textContent,/initial-fetch/);
 f.show(false);
 assert.equal(f.output.textContent,'');
 f.show(true);await flush();
 assert.equal(f.output.textContent,'');
 f.replace({tabId:9,epoch:2});
 f.calls[1]({networkRuntimeStatus:state});await flush();
 assert.equal(f.output.textContent,'当前页面许可或账号未确认');
});
test('an invalid cached operation and queue cannot read as idle',async()=>{
 const f=popupStatus();
 f.show(true);await flush();
 f.calls[0]({networkRuntimeStatus:{...f.binding,active:'',queued:[null],lease:{owner:42}}});await flush();
 assert.equal(f.output.textContent,'执行：未读取\n排队：未读取\n端点：未读取\nDaily 下次：未读取');
});

test('the drone expedition section contains its own controls without the retired construction view',()=>{
 const text=source('inpage-controls.js');
 const i=text.indexOf('id="droneSection"');
 const part=text.slice(i,text.indexOf('class="ops-background"',i));
 assert.ok(i>=0);
 assert.match(part, /id="droneEnabled"/);
 assert.match(part, /id="saveDrone"/);
 assert.doesNotMatch(text,/wingsSection|wingsData|wingsGuide|wingsMaterials|renderWings/);
 assert.doesNotMatch(source('content-early.js'),/COR3_WINGS_SNAPSHOT/);
 assert.doesNotMatch(source('content.js'),/COR3_WINGS_SNAPSHOT/);
});


test('hidden or cached toolbar status defers reads and discards older samples on restoration', async () => {
 const f=popupStatus();
 f.visible('hidden');f.show(true);f.change();f.advance();await flush();
 assert.equal(f.calls.length,0);
 f.visible('visible');await flush();
 assert.equal(f.calls.length,1);
 f.hidePage(true);
 f.change();f.advance();await flush();
 assert.equal(f.calls.length,1);
 f.restore();await flush();
 assert.equal(f.calls.length,1);
 f.calls[0]({networkRuntimeStatus:{...f.binding,active:'old',queued:[],lease:null}});await flush();
 assert.equal(f.output.textContent,'');
 assert.equal(f.calls.length,2);
 f.calls[1]({networkRuntimeStatus:{...f.binding,active:'current',queued:[],lease:null,updatedAt:45678}});await flush();
 assert.match(f.output.textContent,/最近读数：/);
 assert.match(f.output.textContent,/执行：current/);
});

test('toolbar diagnostics update the existing scoped status in another language without reading again',async()=>{
 let locale='en',changed=null;
 const language={
  message(id,values){return locale+' '+id+(values?' '+Object.values(values).join(' '):'');},
  onChanged(fn){changed=fn;return()=>{changed=null;};}
 };
 const f=popupStatus(language);
 f.show(true);await flush();
 f.calls[0]({
  networkRuntimeStatus:{...f.binding,active:'expedition.loot',queued:['queue.wait'],lease:{owner:'lease.raw',expired:true},blocked:'queue.raw'},
  automationRunLogs:{...f.binding,entries:[{at:1760000000000,code:'event.raw',message:'保留原文 $& json {"status":"READY"}'}]}
 });
 await flush();
 assert.match(f.output.textContent,/en runtime\.active expedition\.loot/);
 assert.match(f.output.textContent,/event\.raw 保留原文 \$& json \{"status":"READY"\}/);
 locale='zh';changed();
 assert.equal(f.calls.length,1);
 assert.match(f.output.textContent,/zh runtime\.endpointExpired lease\.raw/);
 assert.match(f.output.textContent,/event\.raw 保留原文 \$& json \{"status":"READY"\}/);
 f.hidePage();assert.equal(changed,null);
});

test('a failed settings read can still paint the current document’s verified execution',()=>{
 const text=source('inpage-controls.js');
 const scope={accountId,documentId:'current'},batch={phase:'blocked',executorActive:true,processed:1,total:14};
 const queue={active:'auto-jobs',queued:[],blocked:null};
 const painted=[];
 const context=vm.createContext({
  current:{scope,jobs:{reportedRunning:true}},samePageScope:(a,b)=>a?.accountId===b?.accountId&&a?.documentId===b?.documentId,
  Cor3JobBatchFactory:{executorStatus:(q,s)=>q.documentId===s.documentId&&q.active==='auto-jobs'?'active':'unverified'},
  showQueue:value=>painted.push(value.active),
  renderJobs:value=>painted.push([value.executor,value.batch.executorActive]),
  c3Copy:(_key,fallback)=>fallback,el:()=>({}),shell:{},setLocalized(){},
 });
 vm.runInContext(text.slice(text.indexOf(' function showLiveJobsDuringRead('),text.indexOf(' const canReadPanel=')),context);
 assert.equal(context.showLiveJobsDuringRead({scope:{...scope,documentId:'old'},queue,batch}),false);
 assert.deepEqual(painted,[]);
 assert.equal(context.showLiveJobsDuringRead({scope,queue,batch,allowed:true}),true);
 assert.deepEqual(JSON.parse(JSON.stringify(painted)),['auto-jobs',['active',true]]);
});

test('a visible native inventory explains the reward check without treating it as account proof',()=>{
 const text=source('inpage-controls.js');
 let stash=null;
 const context=vm.createContext({
  document:{querySelector:selector=>{assert.equal(selector,'[data-component-name="StashPage"]');return stash;}},
  c3Copy:key=>key
 });
 const from=text.indexOf(' function identityUnavailableLabel(');
 const until=text.indexOf(' function renderSolverStatus(',from);
 vm.runInContext(text.slice(from,until)+';globalThis.labels=identityLabels;',context);
 const fallback='c3.copy.the-game-is-not-displaying-the-account-yet';
 const inventory='c3.copy.inventory-awaits-reward-check';
 assert.equal(context.labels.CENTER_IDENTITY_SELECTOR_MISSING,fallback);
 stash={getClientRects:()=>[{}],checkVisibility:()=>false};
 assert.equal(context.labels.CENTER_IDENTITY_HIDDEN,fallback);
 stash.checkVisibility=()=>true;
 assert.equal(context.labels.CENTER_IDENTITY_SELECTOR_MISSING,inventory);
 assert.equal(context.labels.CENTER_IDENTITY_HIDDEN,inventory);
 assert.notEqual(context.labels.CENTER_ACCOUNT_NOT_READY,inventory);
});

test('C3 clears old expedition routes and notices only when the original account document cannot be verified',()=>{
 const text=source('inpage-controls.js'),fields=new Map();
 const el=id=>{
  if(!fields.has(id))fields.set(id,{value:'',textContent:'',hidden:false,dataset:{},items:[],replaceChildren(){}});
  return fields.get(id);
 };
 const scope={accountId,documentId:'first'};
 let local=scope;
 const context=vm.createContext({
   el,stale:false,current:{scope},client:()=>null,dirtyMerc:true,dirtyDrone:true,dirtyRewardKeep:false,
  Cor3CenterIdentity:{snapshot:()=>local},errors:{},identityLabels:{},
  savedExpeditionDrafts:{merc:{mercGoal:'default'},drone:{droneMission:'last-mission'}},
  c3Copy:(_key,fallback)=>fallback,setText:(node,label)=>{node.textContent=label;},
  setCopy:(node,_key,fallback)=>{node.textContent=fallback;},
  setLocalized:(node,render)=>{node.textContent=render();},
  samePageScope:(a,b)=>!!a&&!!b&&a.accountId===b.accountId&&a.documentId===b.documentId,
  options:(node,items)=>{node.items=items;},shell:{},
  marketRows:new Map(),resultsKey:null,marketScope:null,shadow:{querySelectorAll:()=>[]},
  typeSelection:{hardware:new Map(),software:new Map()},filterKeys:{},
  syncJobTypes(){},enabled(){},invalidatePresetPreview(){},resetPresets(){},showQueue(){},
  renderEquipment(){},renderSystemUsage(){},queueText(){},jobStatusText(){}
 });
 vm.runInContext(text.slice(text.indexOf(' const jobClockFormats'),text.indexOf(' function renderResultTitle('))+
  text.slice(text.indexOf(' function savedExpeditionStatus('),text.indexOf('\n }',text.indexOf(' function savedExpeditionStatus('))+3)+
  text.slice(text.indexOf(' function renderStorageSummary('),text.indexOf(' function tDaily('))+
  text.slice(text.indexOf(' function showReadError('),text.indexOf(' const canReadPanel=')),context);
 for(const id of ['droneLocation','droneMission']){
  el(id).value='last-route';
  el(id).items=[{name:'Previous route'}];
 }
 el('expeditionMailNotice').textContent='Previous reward notice';
 el('jobCurrentTime').textContent='Old job clock';
 context.showReadError({code:'PAGE_RECHECKING'});
 assert.equal(el('jobTiming').hidden,true);
 assert.equal(el('jobCurrentTime').textContent,'');
 assert.equal(el('droneMission').value,'last-route');
 assert.equal(el('expeditionMailNotice').textContent,'Previous reward notice');
 assert.equal(context.savedExpeditionDrafts.drone.droneMission,'last-mission');
 local={...scope,documentId:'second'};
 context.showReadError({code:'PAGE_CHANGED'});
 assert.equal(el('expeditionMailNotice').textContent,'');
 assert.equal(el('expeditionMailNotice').hidden,true);
 for(const id of ['droneLocation','droneMission']){
  assert.equal(el(id).value,'');
  assert.equal(el(id).items.length,0);
 }
 assert.equal(context.savedExpeditionDrafts.merc,null);
 assert.equal(context.savedExpeditionDrafts.drone,null);
});

test('C3 repaints stale and unavailable displays in the new language without starting a read',()=>{
 const sourceText=source('inpage-controls.js'),scope={accountId,documentId:'first'};
 const from=sourceText.indexOf(' const unsubscribeLanguage=');
 const until=sourceText.indexOf(' shell.onOpen(',from);
 const paints=[],optionWrites=[],input={value:'local choice'};
 let languageChanged,language='en',lastText='';
 const context=vm.createContext({
  Cor3UiLanguage:{onChanged(fn){languageChanged=fn;}},
  options(node,rows,placeholder){optionWrites.push({node,rows,placeholder});},
  el:id=>id==='droneMission'?input:{},
  c3Copy:()=>language+' unread',expeditionGoals:()=>[],
  canReadPanel:()=>true,verifyVisibleScope(){},currentScope:()=>scope,
  renderSolverStatus:()=>paints.push('solver'),sampleStatus:()=>assert.fail('panel is open'),
  current:{scope,jobs:{}},stale:true,presetPreview:null,suggestionResult:null,
  renderResultTitle:()=>paints.push('batch title'),renderJobResults:()=>paints.push('batch results'),
  renderMercChoices:()=>paints.push('mercenary choices'),renderDroneDestinations:()=>paints.push('drone choices'),
  renderAccountDetails(view,readPreviews){assert.equal(readPreviews,undefined);paints.push('cached account');},
  renderSystemUsage:()=>paints.push('unavailable'),enabled:()=>paints.push('controls'),
  renderAutoRead:()=>paints.push('automatic read status'),
  render:()=>assert.fail('must preserve the stale state'),read:()=>assert.fail('language must not read'),
  localizedText:new Map([[{},()=>language+' notice']]),writeText(_node,value){lastText=value;},
 });
 vm.runInContext(sourceText.slice(from,until),context);
 language='fr';
 languageChanged();
 assert.ok(paints.includes('cached account'));
 assert.ok(paints.includes('automatic read status'));
 assert.equal(input.value,'local choice');
 assert.equal(context.stale,true);
 assert.equal(lastText,'fr notice');
 context.current=null;
 language='ja';
 languageChanged();
 assert.ok(paints.includes('unavailable'));
 assert.ok(optionWrites.some(row=>row.node===input&&row.placeholder==='ja unread'));
 assert.equal(lastText,'ja notice');
});

test('toolbar status timestamps follow game locale and Shanghai time and avoid invalid-date text',async()=>{
 let tag='de-DE',repaint;
 const language={locale:()=>({formatTag:tag}),onChanged:fn=>{repaint=fn;},
  message:(id,values)=>values?.time||id};
 const f=popupStatus(language),stamp=Date.UTC(2026,0,6,2,22,51);
 f.show(true);await flush();
 f.calls[0]({networkRuntimeStatus:{...f.binding,updatedAt:stamp},dailyHackNextCheckAt:9e15,
  automationRunLogs:{...f.binding,entries:[
   {at:stamp,code:'event',message:'saved'}, {at:9e15,code:'invalid',message:'ignore'}
  ]}});
 await flush();
 const options={timeZone:'Asia/Shanghai',hour12:false};
 assert.ok(f.output.textContent.includes(new Date(stamp).toLocaleString(tag,options)));
 assert.ok(f.output.textContent.includes(new Date(stamp).toLocaleTimeString(tag,options)+' event saved'));
 assert.doesNotMatch(f.output.textContent,/Invalid Date|invalid ignore/);
 tag='ja-JP';repaint();
 assert.ok(f.output.textContent.includes(new Date(stamp).toLocaleString(tag,options)));
 assert.equal(f.calls.length,1);
});
