import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const read=n=>readFileSync(new URL('../extension/'+n,import.meta.url),'utf8');const tick=()=>new Promise(r=>setImmediate(r));
function event(){const fs=new Set();return {addListener:f=>fs.add(f),emit(...v){for(const f of fs)f(...v)},fs};}
function fixture(){const listeners=event(),changes=event(),data={helperMode:true},writes=[],sent=[],timers=new Map();let n=0,tid=0,hook=null,sendHook=null;const tabs=[{id:1,windowId:10,active:true,status:'complete',url:'https://cor3.gg/',doc:'11'.repeat(16)},{id:2,windowId:10,active:false,status:'complete',url:'https://example.com/',doc:'22'.repeat(16)}];const api={runtime:{id:'test',onMessage:listeners,getURL:p=>'moz-extension://test/'+p},storage:{onChanged:changes,local:{async get(keys){if(typeof keys==='string')keys=[keys];return Object.fromEntries(keys.filter(k=>k in data).map(k=>[k,data[k]]));},async set(v){writes.push({...v});if(hook)await hook(v);Object.assign(data,v);changes.emit(Object.fromEntries(Object.entries(v).map(([k,newValue])=>[k,{newValue}])),'local');}}},windows:{get:async id=>({id,type:'normal'}),onRemoved:event()},tabs:{query:async q=>tabs.filter(t=>t.windowId===q.windowId&&(q.active===undefined||t.active===q.active)).map(t=>({...t})),onActivated:event(),onUpdated:event(),onRemoved:event(),onDetached:event(),onCreated:event(),onAttached:event(),async sendMessage(id,m,options){sent.push({id,m,options});if(sendHook)return sendHook(id,m,options);if(m.type==='solverPageProbe'){const t=tabs.find(x=>x.id===id);listeners.emit({type:'solverPageObservation',nonce:m.nonce,documentId:t.doc,url:t.url},{id:'test',tab:{...t},frameId:0,url:t.url},()=>{});}else if(m.action==='cor3SolverDocumentProbe')return {documentId:m.expectedContentDocumentId,url:'https://svc-corie.cor3.gg/games/simple-hack'};}}};const c={URL,setTimeout,clearTimeout};vm.runInNewContext(read('solver-profile.js'),c);const profile=c.Cor3SolverProfileFactory.create({api});vm.runInNewContext(read('solver-page-scope.js'),c);const scope=c.Cor3SolverPageScopeFactory.create({api,profile,nonce:()=>(++n).toString(16).padStart(32,'0'),setTimer:f=>(timers.set(++tid,f),tid),clearTimer:id=>timers.delete(id)});const sender={id:'test',url:api.runtime.getURL('popup.html')};const call=(m,s=sender)=>new Promise(resolve=>{let handled=false;for(const f of listeners.fs)if(f(m,s,resolve)===true)handled=true;if(!handled)resolve();});return {scope,profile,api,c,data,writes,sent,tabs,timers,call,sender,hook:f=>hook=f,sendHook:f=>sendHook=f,open:()=>call({type:'solverPageResolve',windowId:10})};}
test('unique game succeeds without identity; unrelated ordinary tab does not block',async()=>{const f=fixture();const r=await f.open();assert.equal(r.ok,true);assert.equal(r.scope.tabId,1);assert.equal(r.scope.accountId,undefined);assert.equal(r.values.helperMode,false);for(const k of f.c.Cor3SolverProfileFactory.keys)assert.equal(r.values[k],true);assert.ok(f.sent.filter(x=>x.m.type==='solverPageProbe').every(x=>x.id===1));});
test('completion only notifies that exact tab and does not publish a scope until its document proves admission',async()=>{
 const f=fixture();f.tabs[0].status='loading';const sender={id:'test',frameId:0,tab:{...f.tabs[0]},url:f.tabs[0].url};
 const message={type:'cor3SolverAdmission',documentId:f.tabs[0].doc};
 assert.equal((await f.call(message,sender)).code,'SOLVER_PAGE_LOADING');assert.equal(f.writes.length,0);
 f.tabs[0].status='complete';f.api.tabs.onUpdated.emit(1,{status:'complete'});
 assert.deepEqual(f.sent.filter(x=>x.m.type==='cor3SolverPageReady').map(x=>x.id),[1]);assert.equal(f.scope.snapshot(),null);
 assert.equal((await f.call(message,{...sender,tab:{...f.tabs[0]}})).allowed,true);
 assert.equal(f.scope.snapshot().tabId,1);f.scope.close();
});
test('missing, loading, ambiguous and pending-navigation game pages cannot initialize preferences',async()=>{for(const mode of ['none','loading','ambiguous','pending']){const f=fixture();if(mode==='none')f.tabs[0].url='https://example.com/';if(mode==='loading')f.tabs[0].status='loading';if(mode==='ambiguous')f.tabs[1].url='https://cor3.gg/';if(mode==='pending')f.tabs[0].pendingUrl='https://example.com/';assert.equal((await f.open()).ok,false);assert.equal(f.writes.length,0);}});
test('profile migration once preserves subsequent user false and pause on reopen',async()=>{const f=fixture(),r=await f.open();const v={autoDecryptEnabled:false,helperMode:true};assert.equal((await f.call({type:'solverProfileSet',expectedScope:r.scope,values:v})).ok,true);const n=f.writes.length;f.scope.revoke();const again=await f.open();assert.equal(again.values.autoDecryptEnabled,false);assert.equal(again.values.helperMode,true);assert.equal(f.writes.length,n);});
test('stale UI expected scope cannot initialize replacement document or write prefs',async()=>{const f=fixture(),r=await f.open();f.tabs[0].doc='33'.repeat(16);f.api.tabs.onUpdated.emit(1,{status:'loading'});const n=f.writes.length;assert.equal((await f.call({type:'solverPageResolve',windowId:10,expectedScope:r.scope})).code,'SOLVER_SCOPE_STALE');assert.equal((await f.call({type:'solverProfileSet',expectedScope:r.scope,values:{helperMode:false}})).ok,false);assert.equal(f.writes.length,n);assert.equal(f.scope.snapshot(),null);});
test('navigation and removal revoke exact prior scope',async()=>{for(const kind of ['navigation','removed']){const f=fixture(),r=await f.open();if(kind==='activation'){f.tabs[0].active=false;f.tabs[1].active=true;f.api.tabs.onActivated.emit({windowId:10,tabId:2});}if(kind==='navigation')f.api.tabs.onUpdated.emit(1,{url:'https://cor3.gg/new'});if(kind==='removed')f.api.tabs.onRemoved.emit(1);assert.equal(f.scope.snapshot(),null);assert.ok(f.sent.some(x=>x.m.type==='cor3SolverScopeRevoked'&&x.m.scope.epoch===r.scope.epoch));}});
test('top content actual document and sender tab are mandatory; iframe requires exact child proof',async()=>{const f=fixture();const top={id:'test',frameId:0,tab:{...f.tabs[0]},url:f.tabs[0].url};assert.equal((await f.call({type:'cor3SolverAdmission',documentId:f.tabs[0].doc},top)).allowed,true);assert.equal((await f.call({type:'cor3SolverAdmission',documentId:'ff'.repeat(16)},top)).allowed,false);const frame={...top,frameId:3,url:'https://svc-corie.cor3.gg/games/simple-hack'};assert.equal((await f.call({type:'cor3SolverAdmission',documentId:'aa'.repeat(16)},frame)).allowed,true);frame.url='https://evil.example/games/simple-hack';assert.equal((await f.call({type:'cor3SolverAdmission',documentId:'aa'.repeat(16)},frame)).allowed,false);});
test('content cannot mutate preferences or spoof popup; arbitrary fields rejected',async()=>{const f=fixture(),r=await f.open(),n=f.writes.length;assert.equal((await f.call({type:'solverProfileSet',expectedScope:r.scope,values:{autoDecryptEnabled:false}},{id:'test',frameId:0,tab:f.tabs[0],url:f.tabs[0].url})).ok,false);assert.equal((await f.call({type:'solverProfileSet',expectedScope:r.scope,values:{dailyEnabled:true}})).ok,false);assert.equal(f.writes.length,n);});
test('failed migration never publishes scope; pending completed values converge marker only',async()=>{const f=fixture();let failed=false;f.hook(v=>{if('helperMode'in v&&!failed){failed=true;Object.assign(f.data,v);throw Error('private');}});assert.equal((await f.open()).ok,false);assert.equal(f.scope.snapshot(),null);const n=f.writes.length;const r=await f.open();assert.equal(r.ok,true);assert.equal(f.writes.slice(n).filter(v=>'helperMode'in v||Object.keys(v).some(k=>k.endsWith('autoDecryptEnabled'))).length,0);});
test('pending migration with later user pause refuses without rewriting',async()=>{const f=fixture();f.hook(v=>{if('helperMode'in v)throw Error('private');});assert.equal((await f.open()).ok,false);const n=f.writes.length;assert.equal((await f.open()).code,'SOLVER_MIGRATION_REVIEW_REQUIRED');assert.equal(f.writes.length,n);});
test('unsettled storage blocks concurrent initialization instead of replay',async()=>{const f=fixture();let release,entered;const wait=new Promise(r=>release=r),seen=new Promise(r=>entered=r);f.hook(async()=>{entered();await wait;});const first=f.open();await seen;const n=f.writes.length;const second=f.open();await tick();assert.equal(f.writes.length,n);release();const rs=await Promise.all([first,second]);assert.ok(rs.every(r=>r.ok));});
test('no receiver and timeout fail without publishing scope or settings',async()=>{const f=fixture();f.sendHook(()=>Promise.reject(Error('secret')));assert.equal((await f.open()).code,'SOLVER_RECEIVER_UNAVAILABLE');f.sendHook(()=>undefined);const p=f.open();await tick();for(const t of f.timers.values())t();assert.equal((await p).code,'SOLVER_PROBE_TIMEOUT');assert.equal(f.writes.length,0);});
test('completed profile with global pause stays paused when only three preferences are saved',async()=>{const f=fixture(),r=await f.open();f.data.helperMode=true;f.data['center:known:fullBindingPresent']=true;const n=f.writes.length;const result=await f.call({type:'solverProfileSet',expectedScope:r.scope,values:{autoDecryptEnabled:true,autoIceWallEnabled:false,autoSimpleDecryptEnabled:true}});assert.equal(result.ok,true);assert.equal(result.values.helperMode,true);assert.equal(f.writes.slice(n).some(v=>'helperMode'in v),false);});
test('identity-independent isolated page source answers exact background challenge and revokes navigation',async()=>{let listener;const events={},sent=[];const c={URL,Uint8Array,location:{href:'https://cor3.gg/'},crypto:{getRandomValues:a=>(a.fill(8),a)},chrome:{runtime:{id:'test',onMessage:{addListener:f=>listener=f},sendMessage:async m=>{sent.push(m)}}},addEventListener:(e,f)=>events[e]=f};c.window={};c.window.top=c.window;c.top=c.window;vm.runInNewContext(read('solver-page-document.js'),c);const before=c.Cor3SolverPageDocument.snapshot();assert.ok(before.documentId);await listener({type:'solverPageProbe',nonce:'ab'.repeat(16)},{id:'wrong'});await listener({type:'solverPageProbe',nonce:'ab'.repeat(16)},{id:'test',tab:{id:1}});assert.equal(sent.length,0);await listener({type:'solverPageProbe',nonce:'ab'.repeat(16)},{id:'test'});assert.equal(sent[0].documentId,before.documentId);assert.equal(sent[0].account,undefined);events.pagehide();assert.equal(c.Cor3SolverPageDocument.snapshot(),null);assert.equal(sent.at(-1).type,'solverPageRevoked');});
test('background status reads the current page without initializing or writing preferences',async()=>{
  const f=fixture(), tab=f.tabs[0];
  const sender={id:'test',frameId:0,tab:{...tab},url:tab.url};
  const message={type:'cor3SolverStatus',documentId:tab.doc};
  assert.equal((await f.call(message,sender)).ok,false);
  assert.equal(f.writes.length,0);
  await f.open();
  const writes=f.writes.length;
  assert.equal((await f.call(message,sender)).values.autoDecryptEnabled,true);
  for(const bad of [{...sender,frameId:1},{...sender,tab:{...tab,windowId:20}},{...sender,tab:{...tab,id:2}}]){
    assert.equal((await f.call(message,bad)).ok,false);
  }
  assert.equal((await f.call({...message,documentId:'ff'.repeat(16)},sender)).ok,false);
  assert.equal(f.writes.length,writes);
});

test('a unique background game initializes and admits only its exact document without identity',async()=>{
 const f=fixture();f.tabs[0].active=false;f.tabs[1].active=true;const r=await f.open();assert.equal(r.ok,true);assert.equal(r.scope.tabId,1);const sender={id:'test',frameId:0,tab:{...f.tabs[0]},url:f.tabs[0].url};assert.equal((await f.call({type:'cor3SolverAdmission',documentId:f.tabs[0].doc},sender)).allowed,true);assert.ok(f.sent.filter(x=>x.m.type==='solverPageProbe').every(x=>x.id===1));assert.equal(r.scope.accountId,undefined);f.scope.close();
});
test('switching to an ordinary tab preserves current scope and read-only status without rewriting prefs',async()=>{
 const f=fixture(),r=await f.open(),n=f.writes.length;f.tabs[0].active=false;f.tabs[1].active=true;f.api.tabs.onActivated.emit({windowId:10,tabId:2});await tick();assert.ok(f.scope.isCurrent(r.scope));assert.equal((await f.scope.resolve()).documentId,r.scope.documentId);const status=await f.call({type:'cor3SolverStatus',documentId:f.tabs[0].doc},{id:'test',frameId:0,tab:{...f.tabs[0]},url:f.tabs[0].url});assert.equal(status.ok,true);assert.equal(f.writes.length,n);f.scope.close();
});
test('adding a second game even inactive revokes the old scope rather than selecting another account',async()=>{
 const f=fixture();await f.open();const n=f.writes.length;f.tabs.push({...f.tabs[0],id:3,active:false,doc:'33'.repeat(16)});f.api.tabs.onCreated.emit(f.tabs[2]);await tick();assert.equal(f.scope.snapshot(),null);assert.equal((await f.open()).code,'SOLVER_PAGE_AMBIGUOUS');assert.equal(f.writes.length,n);f.scope.close();
});
test('a game in another window cannot steal the existing scope',async()=>{
 const f=fixture(),r=await f.open();f.tabs.push({...f.tabs[0],id:3,windowId:20,doc:'33'.repeat(16)});assert.equal((await f.call({type:'solverPageResolve',windowId:20})).code,'SOLVER_OTHER_WINDOW_ACTIVE');assert.ok(f.scope.isCurrent(r.scope));f.scope.close();
});

test('background document replacement still rejects late guarded results',async()=>{
 const f=fixture();f.tabs[0].active=false;f.tabs[1].active=true;await f.open();await assert.rejects(f.scope.guard(1,async()=>{f.tabs[0].doc='44'.repeat(16);return 'late';}),/SOLVER_SCOPE_STALE/);assert.equal(await f.scope.resolve(),null);f.scope.close();
});

test('a preference edit cannot persist after the page is replaced during its preflight read',async()=>{
 const c={};vm.runInNewContext(read('solver-profile.js'),c);
 const factory=c.Cor3SolverProfileFactory,prefix=factory.prefix,version=factory.version;
 const state=Object.fromEntries(factory.keys.map(key=>[prefix+key,false]));
 Object.assign(state,{helperMode:true,[prefix+version+':preferences']:version,[prefix+version+':pause']:version});
 const api={storage:{}},writes=[];
 let current=true;
 const storage={
  async get(keys){current=false;return Object.fromEntries(keys.map(key=>[key,state[key]]));},
  async set(patch){writes.push(patch);Object.assign(state,patch);}
 };
 const profile=factory.create({api,storage});
 await assert.rejects(profile.set({helperMode:false},async()=>{
  if(!current)throw Error('SOLVER_SCOPE_STALE');
 }),/SOLVER_SCOPE_STALE/);
 assert.equal(state.helperMode,true);
 assert.deepEqual(writes,[]);
});
test('isolated page challenges require the literal nonce string even when an array stringifies identically',async()=>{
 let listen;const sent=[];
 const sandbox={URL,Uint8Array,location:{href:'https://cor3.gg/'},crypto:{getRandomValues:bytes=>bytes},chrome:{runtime:{id:'fixture',onMessage:{addListener:f=>listen=f},sendMessage:async message=>sent.push(message)}},addEventListener(){}};
 sandbox.window={};sandbox.window.top=sandbox.window;
 vm.runInNewContext(read('solver-page-document.js'),sandbox);
 const nonce='ab'.repeat(16);
 await listen({type:'solverPageProbe',nonce:[nonce]},{id:'fixture'});
 assert.equal(sent.length,0);
 await listen({type:'solverPageProbe',nonce},{id:'fixture'});
 assert.equal(sent.length,1);
});
function childAdmissionFixture() {
 const f=fixture();
 const frame={id:'test',frameId:3,tab:{...f.tabs[0]},url:'https://svc-corie.cor3.gg/games/simple-hack'};
 const message={type:'cor3SolverAdmission',documentId:'aa'.repeat(16)};
 const send=f.api.tabs.sendMessage;
 let release,hold=true;
 f.api.tabs.sendMessage=(tabId,m,options)=>{
  if(m.action!=='cor3SolverDocumentProbe'||!hold)return send(tabId,m,options);
  assert.equal(tabId,frame.tab.id);
  assert.equal(options.frameId,frame.frameId);
  return new Promise(resolve=>{release=resolve;});
 };
 return {...f,admit:()=>f.call(message,frame),release:()=>release({documentId:message.documentId,url:frame.url}),unhold:()=>hold=false};
}

test('a held child document probe expires independently and permits a later healthy check',async()=>{
 const f=childAdmissionFixture();
 const original=await f.open();
 const pending=f.admit();
 await tick();
 assert.equal(f.timers.size,1);
 [...f.timers.values()][0]();
 const denied=await pending;
 assert.equal(denied.allowed,false);
 assert.equal(denied.code,'SOLVER_PROBE_TIMEOUT');
 assert.equal(f.timers.size,0);
 f.release();await tick();
 assert.ok(f.scope.isCurrent(original.scope));
 f.unhold();
 assert.equal((await f.admit()).allowed,true);
 assert.equal(f.timers.size,0);
 f.scope.close();
});

test('navigation cancels a held child proof before its deadline',async()=>{
 const f=childAdmissionFixture();
 await f.open();
 const pending=f.admit();
 await tick();
 assert.equal(f.timers.size,1);
 f.api.tabs.onUpdated.emit(1,{status:'loading'});
 const denied=await pending;
 assert.equal(denied.allowed,false);
 assert.equal(denied.code,'SOLVER_SCOPE_STALE');
 assert.equal(f.timers.size,0);
 f.release();await tick();
 assert.equal(f.scope.snapshot(),null);
 f.scope.close();
});
