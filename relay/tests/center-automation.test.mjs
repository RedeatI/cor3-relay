import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const source=n=>readFileSync(new URL('../extension/'+n,import.meta.url),'utf8');
const flush=()=>new Promise(r=>setImmediate(r));
test('the legacy toolbar handler requires its current proof before invoking a retained command',async()=>{
 const background=source('background.js');
 const marker='  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {';
 const body=background.slice(background.indexOf(marker),background.lastIndexOf('\n})();'));
 const calls=[];
 let receive,verified=true;
 const expected={tabId:4,windowId:1,accountId:'FREEL_FF000009-0009',documentId:'fixture',url:'https://cor3.gg/',epoch:2};
 const runtime={id:'fixture',getURL:path=>'chrome-extension://fixture/'+path,onMessage:{addListener:fn=>receive=fn}};
 const same=given=>given?.epoch===expected.epoch;
 vm.runInNewContext(body,{
  chrome:{runtime},Cor3CenterBinding:{isCurrent:same,async guard(tab,run,binding){
   assert.equal(tab,expected.tabId);
   assert.equal(binding,expected);
   if(!verified)throw Error('Proof unavailable');
   return run();
  }},
  Cor3FullScheduleAutoFinishAll:async()=>{calls.push('toolbar command');return {success:true};},
 });
 const toolbar={id:runtime.id,url:runtime.getURL('popup.html')};
 const invoke=(request,sender=toolbar)=>new Promise(resolve=>{
  let called=false;
  if(!receive(request,sender,value=>{called=true;resolve(value);})&&!called)resolve(undefined);
 });
 const action='scheduleAutoFinishAll';
 assert.equal((await invoke({action})).error,'CENTER_BINDING_CHANGED');
 assert.equal((await invoke({action,centerExpectedBinding:expected},{...toolbar,documentLifecycle:'cached'})).error,'CENTER_PRIVILEGED_UI_REQUIRED');
 assert.equal((await invoke({action,centerExpectedBinding:expected},{...toolbar,tab:{windowId:2}})).error,'CENTER_BINDING_CHANGED');
 assert.equal((await invoke({action,centerExpectedBinding:{...expected,epoch:1}})).error,'CENTER_BINDING_CHANGED');
 verified=false;
 assert.equal((await invoke({action,centerExpectedBinding:expected})).error,'CENTER_COMMAND_UNCONFIRMED');
 assert.equal(calls.length,0);
 verified=true;
 assert.equal((await invoke({action,centerExpectedBinding:expected})).success,true);
 assert.equal(calls.length,1);
});
function fixture({old=undefined,fail=false,bound=false}={}){
 const data={helperMode:old,autoFinishAllJobsEnabled:true,cor3FullCandidateStartupVersion:'full-test-v1'},changes=[],messages=[],calls=[],hooks=[],boundHooks=[],alarms=[];
 let binding={tabId:4,accountId:'fixture-account',documentId:'fixture-doc',url:'https://cor3.gg/',epoch:1,windowId:1},probeHook,framePaused=true; if(!bound)binding=null;
 const same=x=>!!binding&&!!x&&['tabId','accountId','documentId','url','epoch','windowId'].every(k=>binding[k]===x[k]);
 const b={snapshot:()=>binding,isCurrent:same,resolve:async()=>binding&&({...binding,id:binding.tabId}),async guard(tab,fn,x=binding){if(!same(x)||tab!==binding.tabId)throw Error('REVOKED');const r=await fn();if(!same(x))throw Error('REVOKED');return r},onRevoke:f=>hooks.push(f),onBound:f=>boundHooks.push(f)};
 const api={storage:{local:{async get(k){if(k===null)return {...data};if(typeof k==='string')return {[k]:data[k]};return Object.fromEntries(k.map(x=>[x,data[x]]))},async set(v){if(fail)throw Error('DENIED');Object.assign(data,v);for(const f of changes)f(Object.fromEntries(Object.entries(v).map(([k,value])=>[k,{newValue:value}])),'local')}},sync:{get(){throw Error('SYNC_FORBIDDEN')},set(){throw Error('SYNC_FORBIDDEN')}},onChanged:{addListener:f=>changes.push(f)}},runtime:{id:'fixture-extension',getURL:p=>'moz-extension://fixture/'+p,onMessage:{addListener:f=>messages.push(f)}},alarms:{async clear(n){alarms.push(['clear',n]);return true},async create(n,o){alarms.push(['create',n]);}},tabs:{query:async()=>[{id:99},{id:4}],async sendMessage(id,m,opt){calls.push({id,m,opt});if(m.action==='cor3MasterProbe'){if(probeHook)return probeHook();return {ready:true,allowed:!framePaused}}if(m.action==='cor3MasterApply'){framePaused=m.paused;return {ok:true,state:{ready:true,allowed:!m.paused},errors:[]}};return {ok:true}}},scripting:{executeScript:async({target})=>[{frameId:0,documentId:'browser-doc-'+target.tabId,result:{relevant:true,ready:true,contentDocumentId:'ab'.repeat(16)}}]}};
 let startupNonce=0;const context=vm.createContext({chrome:api,Cor3CenterBinding:b,crypto:{getRandomValues:a=>a.fill(++startupNonce)},setTimeout,clearTimeout,console});for(const f of ['automation-master-core.js','automation-startup-policy.js','automation-controller.js'])vm.runInContext(source(f),context,{filename:f});
 const request=(r,s={id:api.runtime.id,url:api.runtime.getURL('popup.html')})=>new Promise(resolve=>{let handled=false;for(const fn of messages){const value=fn(r,s,v=>{handled=true;resolve(v)});if(value===true)handled=true;}if(!handled)resolve(undefined)});
 const revoke=()=>{const old=binding;binding=null;for(const h of hooks)h(old)};
 return {api,context,data,calls,alarms,b,request,revoke,bind:(epoch=1)=>{binding={tabId:4,windowId:1,accountId:'fixture-account',documentId:'fixture-doc-'+epoch,url:'https://cor3.gg/',epoch};for(const h of boundHooks)h(binding)},probe:f=>probeHook=f,clearBinding:()=>{binding=null},replaceBinding:()=>{binding={...binding,accountId:'next-account',documentId:'next-document',epoch:binding.epoch+1}}};
}
function clientFixture(){
 const events=new Map(),listeners=[],messages=[],storageListeners=[];let allowed=false,n=0;const win={top:null,location:{origin:'https://cor3.gg',pathname:'/'},addEventListener(k,f){if(!events.has(k))events.set(k,[]);events.get(k).push(f)},postMessage(data){queueMicrotask(()=>{for(const f of events.get('message')||[])f({source:win,origin:'https://cor3.gg',data})})}};win.top=win;
 const api={runtime:{id:'fixture-extension',onMessage:{addListener:f=>listeners.push(f)},async sendMessage(m){messages.push(m);return {bound:allowed&&m.documentId==='content-real-doc',snapshot:allowed?{tabId:4,windowId:1,accountId:'fixture-account',documentId:'content-real-doc',url:'https://cor3.gg/',epoch:1}:null}}},storage:{local:{async get(keys){const values={cor3CenterStartupVersion:'center-defaults-v2',cor3CenterRuntimeEpoch:'aa'.repeat(16),helperMode:false};return typeof keys==='string'?{[keys]:values[keys]}:Object.fromEntries(keys.map(k=>[k,values[k]]))}},onChanged:{addListener:f=>storageListeners.push(f)}}};
 const ctx=vm.createContext({window:win,location:win.location,chrome:api,crypto:{getRandomValues(a){a.fill(++n);return a}},Cor3CenterIdentity:{snapshot:()=>({documentId:'content-real-doc',accountId:'fixture',url:'https://cor3.gg/'})},setTimeout,clearTimeout,console,queueMicrotask});
 for(const file of ['automation-master-core.js','automation-startup-policy.js','automation-main.js','automation-client.js'])vm.runInContext(source(file),ctx,{filename:file});
 const apply=(paused,sender={id:'fixture-extension'},expected=ctx.Cor3Automation.contentDocumentId)=>new Promise(resolve=>{for(const f of listeners)f({action:'cor3MasterApply',paused,expectedContentDocumentId:expected},sender,resolve)});
 return {ctx,win,events,messages,storageListeners,apply,allow:()=>allowed=true,deny:()=>allowed=false};
}

async function settled(f,predicate=()=>f.context.Cor3Automation.allowed()){for(let i=0;i<30&&!predicate();i++)await flush();assert.ok(predicate())}
test('missing desired pause defaults false; existing true/false and unknown provenance true survive',async()=>{for(const old of [undefined,true,false]){const f=fixture({old});await f.context.Cor3Automation.ready;assert.equal(f.data.helperMode,old===undefined?false:old);assert.equal(f.context.Cor3Automation.allowed(),false);assert.equal(await f.context.Cor3Automation.begin(),null);assert.equal(f.data.cor3CenterPauseChoice,undefined);assert.ok(!f.alarms.some(x=>x[0]==='create'))}});
test('failed storage remains blocked with no automatic action',async()=>{const f=fixture({fail:true});await f.context.Cor3Automation.ready;f.bind();await flush();assert.equal(f.context.Cor3Automation.allowed(),false)});
test('unique trusted binding automatically resumes missing/false prefs without rewriting them',async()=>{for(const old of [undefined,false]){const f=fixture({old});await f.context.Cor3Automation.ready;f.bind();await settled(f);const t=await f.context.Cor3Automation.begin();assert.ok(t);assert.equal(f.data.helperMode,false);assert.equal(f.data.cor3CenterPauseChoice,undefined);assert.ok(f.calls.every(x=>x.id===4));f.revoke();assert.equal(f.context.Cor3Automation.valid(t),false);assert.equal(f.data.helperMode,false);f.bind(2);await settled(f);assert.equal(f.context.Cor3Automation.valid(t),false)}});
test('desired pause true remains stopped through automatic binding and rebind',async()=>{const f=fixture({old:true});await f.context.Cor3Automation.ready;f.bind();await flush();assert.equal(f.context.Cor3Automation.allowed(),false);f.revoke();f.bind(2);await flush();assert.equal(f.data.helperMode,true);assert.equal(await f.context.Cor3Automation.begin(),null)});
test('explicit user pause wins queued automatic resume and records only explicit provenance',async()=>{const f=fixture();await f.context.Cor3Automation.ready;f.bind();const p=f.request({action:'cor3SetHelperMode',paused:true,centerExpectedBinding:structuredClone(f.b.snapshot())});const r=await p;assert.equal(r.ok,true);await flush();assert.equal(f.data.helperMode,true);assert.equal(f.context.Cor3Automation.allowed(),false);assert.equal(f.data.cor3CenterPauseChoice.source,'explicit-master-command');assert.equal(f.data.cor3CenterPauseChoice.value,true)});
test('late probe after revoke never dispatches old game command',async()=>{const f=fixture();await f.context.Cor3Automation.ready;f.bind();await settled(f);const t=await f.context.Cor3Automation.begin();let release;f.probe(()=>new Promise(r=>release=r));const p=f.context.Cor3Automation.send(t,4,{action:'testWrite'});await flush();f.revoke();release({ready:true,allowed:true});await assert.rejects(p);assert.ok(!f.calls.some(x=>x.m.action==='testWrite'));assert.equal(f.data.helperMode,false)});
test('new background lifetime retains desired false but starts without inherited run token',async()=>{const f=fixture();await f.context.Cor3Automation.ready;f.bind();await settled(f);const t=await f.context.Cor3Automation.begin();f.revoke();vm.runInContext(source('automation-startup-policy.js'),f.context);vm.runInContext(source('automation-controller.js'),f.context);await f.context.Cor3Automation.ready;assert.equal(f.data.helperMode,false);assert.equal(f.context.Cor3Automation.valid(t),false);assert.equal(await f.context.Cor3Automation.begin(),null)});
test('content sender and stale window/epoch UI cannot resume new binding',async()=>{const f=fixture();await f.context.Cor3Automation.ready;f.bind();await settled(f);const old=structuredClone(f.b.snapshot());f.revoke();f.bind(2);await settled(f);for(const paused of [true,false])assert.equal((await f.request({action:'cor3SetHelperMode',paused,centerExpectedBinding:old})).error,'CENTER_BINDING_CHANGED');const r=await f.request({action:'cor3SetHelperMode',paused:false},{id:'fixture-extension',url:'https://cor3.gg/',tab:{id:4}});assert.equal(r.error,'CENTER_PRIVILEGED_UI_REQUIRED')});
test('Gecko actual content nonce succeeds without invented platform documentId',async()=>{const f=fixture();await f.context.Cor3Automation.ready;f.api.scripting.executeScript=async()=>[{frameId:0,result:{relevant:true,ready:true,contentDocumentId:'ab'.repeat(16)}}];f.bind();await settled(f);assert.ok(f.calls.filter(x=>x.m.action==='cor3MasterApply').every(x=>x.m.expectedContentDocumentId==='ab'.repeat(16)&&!('documentId' in x.opt)))});
test('changed content nonce during automatic handshake remains blocked',async()=>{const f=fixture();await f.context.Cor3Automation.ready;let n=0;f.api.scripting.executeScript=async()=>[{frameId:0,result:{relevant:true,ready:true,contentDocumentId:(++n===1?'ab':'cd').repeat(16)}}];f.bind();for(let i=0;i<10;i++)await flush();assert.equal(f.context.Cor3Automation.allowed(),false);assert.equal(f.data.helperMode,false)});
test('core allows new generation after pause without reviving old tokens or requiring reload',()=>{const ctx=vm.createContext({});vm.runInContext(source('automation-master-core.js'),ctx);const g=ctx.Cor3MasterCore.createGate(true);let stops=0;g.onStop(()=>stops++);g.apply(true);g.apply(false);const old=g.token();g.apply(true);g.apply(false);assert.equal(g.allowed(),true);assert.equal(g.valid(old),false);assert.equal(g.snapshot().reloadRequired,false);assert.equal(stops,2)});
test('actual MAIN/client reopens only fresh generation with binding, no artificial reload',async()=>{const f=clientFixture();await f.ctx.Cor3Automation.ready;assert.equal(f.ctx.Cor3Automation.allowed(),false);const started=[];f.ctx.Cor3Automation.onReady(t=>started.push(t));f.allow();await f.apply(false);assert.equal(f.ctx.Cor3Automation.allowed(),true);assert.equal(started.length,1);const old=started[0];await f.apply(true);assert.equal(f.ctx.Cor3Automation.validRun(old),false);await f.apply(false);assert.equal(f.ctx.Cor3Automation.allowed(),true);assert.equal(started.length,2);assert.equal(f.ctx.Cor3Automation.validRun(old),false);assert.equal(f.ctx.Cor3Automation.snapshot().reloadRequired,false)});
test('actual client rejects stale content document and foreign sender',async()=>{const f=clientFixture();await f.ctx.Cor3Automation.ready;f.allow();assert.equal((await f.apply(false,{id:'other-extension'})).ok,false);assert.equal((await f.apply(false,{id:'fixture-extension'},'ff'.repeat(16))).error,'CONTENT_DOCUMENT_MISMATCH');assert.equal(f.ctx.Cor3Automation.allowed(),false)});

test('real account binding enables account gate but does not start independent page solvers',async()=>{
 const ev=()=>{const fs=new Set();return {addListener:f=>fs.add(f),removeListener:f=>fs.delete(f),listeners:fs,emit(...a){for(const f of fs)f(...a)}}};
 const data={},change=ev(),bgMessages=ev(),contentMessages=ev(),account='FREEL_FF000008-0008',identityDoc='11'.repeat(16);let content,n=0;
 const tab={id:4,windowId:10,url:'https://cor3.gg/',status:'complete'};
 const dispatch=(event,m,sender)=>new Promise(resolve=>{let handled=false,done=false;for(const f of event.listeners){if(f(m,sender,v=>{done=true;resolve(v)})===true)handled=true;}if(!handled&&!done)resolve(undefined)});
 const sender={id:'fixture',tab:{id:4,windowId:10},frameId:0,url:tab.url};
 const storage={local:{async get(keys){if(keys===null)return {...data};const list=typeof keys==='string'?[keys]:Array.isArray(keys)?keys:Object.keys(keys);return Object.fromEntries(list.filter(k=>Object.hasOwn(data,k)).map(k=>[k,data[k]]))},async set(v){Object.assign(data,v);change.emit(Object.fromEntries(Object.entries(v).map(([k,value])=>[k,{newValue:value}])),'local')},async remove(keys){for(const k of keys)delete data[k]}},onChanged:change};
 const api={runtime:{id:'fixture',getURL:p=>'moz-extension://fixture/'+p,onMessage:bgMessages},storage,windows:{get:async id=>({id,type:'normal'}),onRemoved:ev()},tabs:{onUpdated:ev(),onRemoved:ev(),onCreated:ev(),onAttached:ev(),onDetached:ev(),get:async()=>({...tab}),query:async q=>q.windowId===undefined||q.windowId===10?[{...tab}]:[],async sendMessage(id,m){assert.equal(id,4);if(m.type==='cor3-center-probe'){bgMessages.emit({type:'cor3-center-observation',nonce:m.nonce,account,documentId:identityDoc,url:tab.url},sender,()=>{});return;}return dispatch(contentMessages,m,{id:'fixture'})}},alarms:{async clear(){return true},async create(){}},scripting:{async executeScript({func}){return [{frameId:0,result:vm.runInContext('('+func.toString()+')()',content)}]}}};
 const crypto={getRandomValues:a=>a.fill(++n)};const bg=vm.createContext({chrome:api,URL,crypto,setTimeout,clearTimeout,console});for(const f of ['center-migration.js','center-binding.js','center-store.js','automation-master-core.js','automation-startup-policy.js','automation-controller.js'])vm.runInContext(source(f),bg,{filename:f});await bg.Cor3Automation.ready;
 const windowEvents=ev();const w={top:null,location:{origin:'https://cor3.gg',hostname:'cor3.gg',pathname:'/'},addEventListener(type,f){if(type==='message')windowEvents.addListener(f)},postMessage(m){queueMicrotask(()=>windowEvents.emit({source:w,origin:'https://cor3.gg',data:m}))}};w.top=w;
 const capi={runtime:{id:'fixture',getURL:api.runtime.getURL,onMessage:contentMessages,sendMessage:m=>dispatch(bgMessages,m,sender)},storage};
 content=vm.createContext({window:w,location:w.location,chrome:capi,URL,crypto,setTimeout,clearTimeout,queueMicrotask,console,Cor3CenterIdentity:{snapshot:()=>({accountId:account,documentId:identityDoc,url:tab.url})}});
 for(const f of ['center-store.js','automation-master-core.js','automation-startup-policy.js','automation-main.js','automation-client.js'])vm.runInContext(source(f),content,{filename:f});await content.Cor3Automation.ready;assert.equal(content.Cor3Automation.allowed(),false);
 const started=[];const mailReads=[],droneReads=[];Object.assign(content,{checkAutoDrone:rewardOnly=>droneReads.push(rewardOnly),stashRental:{schedule(){},reset(){}},scheduleBonusMail:v=>assert.notEqual(v,true),expeditionMailbox:{requestMail:()=>mailReads.push('mail')},network:()=>({snapshot:()=>({active:null,queued:[]})}),cor3AutomationAllowed:()=>content.Cor3Automation.allowed(),lifecycleScheduler:content.Cor3ObservableScheduler,solverPreferenceRevision:{decrypt:0,ice:0,simple:0},stopDecryptSolver(){},stopIceWallSolver(){},stopSimpleDecryptSolver(){},injectDecryptSolver:()=>started.push('decrypt'),injectIceWallSolver:()=>started.push('ice'),injectSimpleDecryptSolver:()=>started.push('simple'),setAutoUpdateMarkets(){},_initAutoUpdateMarketsTimer(){},autoStartDailyHackOnLoad:()=>started.push('daily')});
 const body=source('content.js');const a=body.indexOf('  // CENTER_CURRENT_GENERATION_START'),b=body.indexOf('  // END_CENTER_CURRENT_GENERATION_START');vm.runInContext(body.slice(a,b),content);
 const response=await dispatch(bgMessages,{type:'cor3-center-auto-bind',windowId:10},{id:'fixture',url:api.runtime.getURL('popup.html')});assert.equal(response.ok,true);
 for(let i=0;i<50&&(!content.Cor3Automation.allowed()||!started.length);i++)await flush();assert.deepEqual(started,['daily']);assert.deepEqual(mailReads,['mail']);assert.deepEqual(droneReads,[true]);assert.equal(data.helperMode,false);assert.equal(content.Cor3Automation.allowed(),true);assert.equal(bg.Cor3Automation.allowed(),true);
 const old=await bg.Cor3Automation.begin();const oldBoot=data.cor3CenterRuntimeEpoch;const restarted=vm.createContext({crypto});vm.runInContext(source('automation-startup-policy.js'),restarted);await restarted.Cor3CandidateStartup.initializeBackground(api);await flush();assert.notEqual(data.cor3CenterRuntimeEpoch,oldBoot);assert.equal(content.Cor3Automation.allowed(),false);assert.equal(w.__cor3MasterGate.allowed(),false);bg.Cor3CenterBinding.revoke();await flush();assert.equal(bg.Cor3Automation.valid(old),false);assert.equal(data.helperMode,false);bg.Cor3CenterBinding.close();
});
test('account Daily onReady callback remains generation fenced; no page solver is started',async()=>{const f=clientFixture();await f.ctx.Cor3Automation.ready;const callbacks=[],started=[];Object.assign(f.ctx,{checkAutoDrone(){},stashRental:{schedule(){},reset(){}},scheduleBonusMail:v=>assert.notEqual(v,true),expeditionMailbox:{requestMail(){}},cor3AutomationAllowed:()=>f.ctx.Cor3Automation.allowed(),lifecycleScheduler:f.ctx.Cor3ObservableScheduler,solverPreferenceRevision:{decrypt:0,ice:0,simple:0},stopDecryptSolver(){},stopIceWallSolver(){},stopSimpleDecryptSolver(){},network:()=>({snapshot:()=>({active:null,queued:[]})}),Cor3CenterStore:{get:(_keys,cb)=>callbacks.push(cb),reconcileJobs:async()=>({cleared:false})},injectDecryptSolver:()=>started.push('decrypt'),injectIceWallSolver:()=>started.push('ice'),injectSimpleDecryptSolver:()=>started.push('simple'),setAutoUpdateMarkets(){},_initAutoUpdateMarketsTimer(){},autoStartDailyHackOnLoad:()=>started.push('daily')});const body=source('content.js'),a=body.indexOf('  // CENTER_CURRENT_GENERATION_START'),b=body.indexOf('  // END_CENTER_CURRENT_GENERATION_START');vm.runInContext(body.slice(a,b),f.ctx);f.allow();await f.apply(false);assert.equal(callbacks.length,1);await f.apply(true);await f.apply(false);assert.equal(callbacks.length,2);callbacks[0]({autoDecryptEnabled:true,autoIceWallEnabled:true,autoSimpleDecryptEnabled:true,autoDailyHackEnabled:true});assert.equal(started.length,0);callbacks[1]({autoDecryptEnabled:true,autoIceWallEnabled:false,autoSimpleDecryptEnabled:true,autoDailyHackEnabled:true});assert.deepEqual(started,['daily']);await f.apply(false);assert.equal(callbacks.length,2);assert.ok(!started.includes('decrypt'))});
test('late MAIN resume ACK cannot reopen after new pause',async()=>{const f=clientFixture();await f.ctx.Cor3Automation.ready;f.allow();const post=f.win.postMessage;let late;f.win.postMessage=data=>{if(data.type==='COR3_MASTER_ACK'&&data.state.allowed){late=()=>post(data);return;}post(data)};const old=f.apply(false);await flush();assert.equal(typeof late,'function');await f.apply(true);late();assert.equal((await old).ok,false);assert.equal(f.ctx.Cor3Automation.allowed(),false);assert.equal(f.win.__cor3MasterGate.allowed(),false)});
test('wrong-tab send, revoked alarm and extra expected-binding fields remain rejected',async()=>{const f=fixture();await f.context.Cor3Automation.ready;f.bind();await settled(f);const token=await f.context.Cor3Automation.begin();await assert.rejects(()=>f.context.Cor3Automation.send(token,99,{action:'testWrite'}));const r=await f.request({action:'cor3SetHelperMode',paused:false,centerExpectedBinding:{...f.b.snapshot(),extra:true}});assert.equal(r.error,'CENTER_BINDING_CHANGED');f.revoke();assert.equal(await f.context.Cor3Automation.alarm(token,'autoFinishAllJobs',{}),false);assert.ok(!f.alarms.some(x=>x[0]==='create'))});

test('new background runtime epoch closes resident client and MAIN without changing desired pause',async()=>{const f=clientFixture();await f.ctx.Cor3Automation.ready;f.allow();const starts=[];f.ctx.Cor3Automation.onReady(t=>starts.push(t));await f.apply(false);const old=starts[0];assert.equal(f.ctx.Cor3Automation.allowed(),true);f.deny();for(const cb of f.storageListeners)cb({cor3CenterRuntimeEpoch:{oldValue:'aa'.repeat(16),newValue:'bb'.repeat(16)}},'local');await flush();assert.equal(f.ctx.Cor3Automation.allowed(),false);assert.equal(f.ctx.Cor3Automation.validRun(old),false);assert.equal(f.win.__cor3MasterGate.allowed(),false);f.allow();await f.apply(false);assert.equal(starts.length,2);assert.equal(f.ctx.Cor3Automation.validRun(old),false)});

test('a failed cleanup keeps the gate closed and still runs every later stop hook',()=>{
 const context=vm.createContext({});
 vm.runInContext(source('automation-master-core.js'),context);
 const gate=context.Cor3MasterCore.createGate();
 gate.apply(false);
 const token=gate.token(),hooks=[];
 gate.onStop(()=>{hooks.push('first');throw Error('fixture private exception');});
 gate.onStop(()=>hooks.push('second'));
 assert.throws(()=>gate.apply(true),/^Error: MASTER_CLEANUP_UNCONFIRMED$/);
 assert.deepEqual(hooks,['first','second']);
 assert.equal(gate.allowed(),false);
 assert.equal(gate.valid(token),false);
});

test('MAIN confirms a closed gate with one fixed cleanup issue even if multiple hooks throw',async()=>{
 const f=clientFixture();
 await f.ctx.Cor3Automation.ready;
 f.allow();
 assert.equal((await f.apply(false)).ok,true);
 let finished=0;
 f.win.__cor3MasterGate.onStop(()=>{throw Error('fixture-private-one');});
 f.win.__cor3MasterGate.onStop(()=>{throw Error('fixture-private-two');});
 f.win.__cor3MasterGate.onStop(()=>finished++);
 const stopped=await f.apply(true);
 assert.equal(stopped.ok,false);
 assert.equal(stopped.state.allowed,false);
 assert.deepEqual(Array.from(stopped.errors),['MASTER_CLEANUP_UNCONFIRMED']);
 assert.ok(finished>=1);
 assert.equal(f.win.__cor3MasterGate.allowed(),false);
 assert.equal(f.ctx.Cor3Automation.allowed(),false);
});
