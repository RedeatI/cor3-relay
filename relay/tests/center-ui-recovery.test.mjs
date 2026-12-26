import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import{readFileSync}from'node:fs';
const source=readFileSync(new URL('../extension/center-ui.js',import.meta.url),'utf8');
async function flush(){for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));}
function fixture(codes=[],overrides={}){
 let at=10000,n=0,windowId=10,current={windowId:10,tabId:4,accountId:'FREEL_FF000009-0009',documentId:'11'.repeat(16),url:'https://cor3.gg/',epoch:1},responses=[...codes];const calls=[],timers=new Map(),events={},status={textContent:''};
 const c={Date:class extends Date{static now(){return at;}},setTimeout:(fn,ms)=>{timers.set(++n,{fn,at:at+ms});return n;},clearTimeout:id=>timers.delete(id),addEventListener:(e,fn)=>events[e]=fn,document:{getElementById:()=>status},chrome:{windows:{getCurrent:async()=>({id:windowId,type:'normal'})},runtime:{getURL:p=>'ext://fixture/'+p,async sendMessage(m){calls.push(m);if(m.type==='cor3-center-auto-bind'){const code=responses.length>1?responses.shift():responses[0];return code?{ok:false,code}:{ok:true,tab:{...current}};}if(m.type==='centerResolve')return {ok:true,tab:{...current}};return {ok:true,value:{}};}}}};
 Object.assign(c,overrides);
 vm.runInNewContext(source,c);
 async function next(){await flush();const [id,t]=[...timers.entries()].sort((a,b)=>a[1].at-b[1].at)[0]||[];if(!t)return false;timers.delete(id);at=t.at;t.fn();await flush();return true;}
 return {ui:c.Cor3CenterUi,api:c.chrome,calls,timers,events,status,next,setCodes:xs=>responses=[...xs],advance:ms=>at+=ms,window:id=>windowId=id,replace:()=>current={...current,documentId:'22'.repeat(16),epoch:2}};
}
test('temporarily missing selector recovers in the same popup and all startup readers share one initialization',async()=>{
 const f=fixture(['CENTER_IDENTITY_SELECTOR_MISSING',null]);const pending=Promise.all([f.ui.binding(),f.ui.binding()]);await f.next();assert.ok(await f.ui.ready);const [a,b]=await pending;assert.equal(a.documentId,b.documentId);assert.equal(f.calls.filter(x=>x.type==='cor3-center-auto-bind').length,2);assert.ok(f.calls.every(x=>x.type==='cor3-center-auto-bind'||x.type==='centerResolve'));assert.equal(f.timers.size,0);
});
test('a transient account placeholder permits a new proof in the same popup window',async()=>{
 const f=fixture(['CENTER_IDENTITY_FORMAT',null]);
 await f.next();
 assert.equal((await f.ui.ready).tabId,4);
 assert.deepEqual(f.calls.map(call=>call.windowId),[10,10]);
});
test('startup retries an unavailable bridge and never sends the pending action before proof',async()=>{
 const f=fixture(),original=f.api.runtime.sendMessage,attempts=[];
 f.api.runtime.sendMessage=m=>{
  if(m.type==='cor3-center-auto-bind'){
   attempts.push(m.windowId);
   if(attempts.length===1)throw Error('private browser error');
   if(attempts.length===2)return Promise.reject(Error('worker restarted'));
  }
  return original(m);
 };
 const action=f.ui.master(false);
 await f.next();assert.ok(!f.calls.some(m=>m.action));
 await f.next();await action;
 assert.deepEqual(attempts,[10,10,10]);
 assert.equal(f.calls.filter(m=>m.action).length,1);
 assert.equal(f.timers.size,0);
});
test('a startup proof deadline can recover and the late proof cannot replace its binding',async()=>{
 const f=fixture(),original=f.api.runtime.sendMessage;let late;
 f.api.runtime.sendMessage=m=>m.type==='cor3-center-auto-bind'&&!late?new Promise(resolve=>late=resolve):original(m);
 await f.next();await f.next();
 assert.equal((await f.ui.ready).tabId,4);
 late({ok:true,tab:{windowId:10,tabId:5,accountId:'FREEL_FF000010-0010'}});
 await flush();
 assert.equal((await f.ui.binding()).tabId,4);
});
test('identity ambiguity, migration uncertainty and other-window binding are never retried or overwritten',async()=>{
 for(const code of ['CENTER_IDENTITY_SELECTOR_MULTIPLE','CENTER_MIGRATION_REVIEW_REQUIRED','CENTER_OTHER_WINDOW_BOUND','CENTER_SAVED_ACCOUNT_MISMATCH']){const f=fixture([code]);assert.equal(await f.ui.ready,null);await assert.rejects(f.ui.binding());assert.equal(f.calls.length,1);assert.equal(f.timers.size,0);}
});
test('bounded startup retries stop and a later verified read can recover after the cooldown',async()=>{
 const f=fixture(['CENTER_IDENTITY_SELECTOR_MISSING']);for(let i=0;i<3;i++)await f.next();assert.equal(await f.ui.ready,null);assert.equal(f.calls.length,4);assert.equal(f.timers.size,0);f.setCodes([]);await assert.rejects(f.ui.binding(),/SELECTOR_MISSING/);assert.equal(f.calls.length,4);f.advance(2001);assert.equal((await f.ui.binding()).accountId,'FREEL_FF000009-0009');assert.equal(f.calls.filter(x=>x.type==='cor3-center-auto-bind').length,5);
});
test('a retry cannot switch to the current window after the original owner window changes',async()=>{
 const f=fixture(['CENTER_IDENTITY_SELECTOR_MISSING',null]);await flush();f.window(20);await f.next();assert.equal(await f.ui.ready,null);assert.equal(f.calls.length,1);assert.equal(f.calls[0].windowId,10);
});
test('closing the popup cancels pending retry and later commands cannot issue game or storage operations',async()=>{
 const f=fixture(['CENTER_IDENTITY_SELECTOR_MISSING']);await flush();assert.equal(f.timers.size,1);f.events.pagehide();assert.equal(await f.ui.ready,null);await assert.rejects(f.ui.master(false),/CENTER_UI_CLOSED/);assert.equal(f.calls.length,1);assert.equal(f.timers.size,0);
});
test('after recovery pins a binding, a replacement document permanently rejects the old popup',async()=>{
 const f=fixture(['CENTER_IDENTITY_SELECTOR_MISSING',null]);await f.next();await f.ui.ready;f.replace();await assert.rejects(f.ui.binding(),/CENTER_UI_REOPEN_REQUIRED/);const count=f.calls.length;await assert.rejects(f.ui.binding(),/CENTER_UI_REOPEN_REQUIRED/);assert.equal(f.calls.length,count);
});

test('closing during an awaited binding proof prevents its late result from issuing a master command',async()=>{
 const f=fixture();await f.ui.ready;let release;const wait=new Promise(r=>release=r),original=f.api.runtime.sendMessage;f.api.runtime.sendMessage=async m=>{if(m.type==='centerResolve')await wait;return original(m);};const rejected=assert.rejects(f.ui.master(false),/CENTER_UI_CLOSED/);await flush();assert.equal(f.timers.size,1);f.events.pagehide();await rejected;assert.equal(f.timers.size,0);release();await flush();assert.ok(!f.calls.some(m=>m.action));
});
test('a missing reply does not permanently revoke a still-current pinned popup',async()=>{
 const f=fixture();await f.ui.ready;const original=f.api.runtime.sendMessage;
 f.api.runtime.sendMessage=m=>m.type==='centerResolve'?undefined:original(m);
 await assert.rejects(f.ui.master(false),/CENTER_RECEIVER_UNAVAILABLE/);
 assert.ok(!f.calls.some(m=>m.action));
 f.api.runtime.sendMessage=original;assert.equal((await f.ui.binding()).tabId,4);
});
test('a lost proof can time out without invalidating a still-current pinned popup',async()=>{
 const f=fixture();await f.ui.ready;const original=f.api.runtime.sendMessage;let finish;
 f.api.runtime.sendMessage=m=>m.type==='centerResolve'?new Promise(r=>finish=r):original(m);
 const failed=assert.rejects(f.ui.binding(),/CENTER_PROBE_TIMEOUT/);await f.next();await failed;
 f.api.runtime.sendMessage=original;assert.equal((await f.ui.binding()).tabId,4);
 finish({ok:false});await flush();assert.equal((await f.ui.binding()).tabId,4);
});
test('diagnostic injection is restricted to the current browser document or legacy top frame',async()=>{
 for(const browserDocumentId of ['a1b2c3d4-1111-2222-3333-444455556666',undefined]){
  const f=fixture();await f.ui.ready;
  const original=f.api.runtime.sendMessage,calls=[];
  f.api.runtime.sendMessage=async m=>m.type==='centerResolve'?{...await original(m),browserDocumentId}:original(m);
  f.api.scripting={executeScript:async settings=>{calls.push(JSON.parse(JSON.stringify(settings.target)));return [{result:'fixture'}];}};
  assert.equal((await f.ui.execute({target:{tabId:4},func:()=>null}))[0].result,'fixture');
  assert.deepEqual(calls,[browserDocumentId?{tabId:4,documentIds:[browserDocumentId]}:{tabId:4,frameIds:[0]}]);
  if(browserDocumentId){
   f.api.runtime.sendMessage=async m=>m.type==='centerResolve'?{...await original(m),browserDocumentId:'replacement-document'}:original(m);
   await assert.rejects(f.ui.execute({target:{tabId:4},func:()=>null}),/REOPEN/);
   assert.equal(calls.length,1);
  }
 }
});
test('unawaited cached-read errors are observed without turning a failed read into successful empty data',async()=>{
 const popup=readFileSync(new URL('../extension/popup.js',import.meta.url),'utf8'),start=popup.indexOf('  function observeCenterRead('),end=popup.indexOf('  // src/popup/i18n.js',start),warnings=[];const c={console:{warn:x=>warnings.push(x)}};vm.runInNewContext(popup.slice(start,end),c);const rejected=Promise.reject(Error('CENTER_IDENTITY_SELECTOR_MISSING'));assert.equal(c.observeCenterRead(rejected),rejected);await assert.rejects(rejected,/SELECTOR_MISSING/);await flush();assert.equal(warnings.length,1);assert.ok(popup.includes('observeCenterRead(loadDrone());'));assert.ok(popup.includes('observeCenterRead(loadExpeditions());'));assert.ok(popup.includes('observeCenterRead(loadLoadout());'));
});

test('a parked toolbar rejects its old proof and only the original pin can resume',async()=>{
 const f=fixture();
 const pinned=await f.ui.binding();
 const original=f.api.runtime.sendMessage;
 let late,hold=true;
 f.api.runtime.sendMessage=m=>{
  if(hold&&m.type==='centerResolve')return new Promise(resolve=>late=resolve);
  return original(m);
 };
 const old=assert.rejects(f.ui.binding(),/CENTER_UI_CLOSED/);
 await flush();
 f.events.pagehide({persisted:true,isTrusted:true});
 await old;
 await assert.rejects(f.ui.binding(),/CENTER_UI_CLOSED/);
 hold=false;
 f.events.pageshow({persisted:true,isTrusted:true});
 assert.equal((await f.ui.binding()).documentId,pinned.documentId);
 late({ok:false});
 await flush();
 assert.equal((await f.ui.binding()).documentId,pinned.documentId);
 f.events.pagehide({persisted:true,isTrusted:true});
 f.replace();
 f.events.pageshow({persisted:true,isTrusted:true});
 await assert.rejects(f.ui.binding(),/CENTER_UI_REOPEN_REQUIRED/);
 assert.equal(f.calls.filter(m=>m.type==='cor3-center-auto-bind').length,1);
});

async function recoveryFixture(profile,proof){
 const tab={windowId:3,id:7,url:'https://cor3.gg/',active:true};
 const preview={token:'a'.repeat(32),display:'Pilot',ids:Array.from({length:10},(_,i)=>'ffffffff-ffff-7000-8000-'+String(i).padStart(12,'0'))};
 const nodes={profileRecovery:{hidden:true},profileRecoveryText:{},profileRecoveryConfirm:{}};
 const saved={cor3CenterBrowserAccount:profile,cor3DesktopProofV1:proof};
 const changes=[],tabs=[tab];
 const c={location:{href:'ext://fixture/popup.html',reload:()=>changes.push('reloaded')},
  document:{getElementById:id=>nodes[id]},Cor3UiLanguage:{setMessage:(node,id)=>node.message=id},
  navigator:{locks:{request:(_,f)=>f()}},crypto:{randomUUID:()=>preview.ids[0]},
  chrome:{runtime:{getURL:p=>'ext://fixture/'+p,sendMessage:async()=>({ok:false,code:'CENTER_IDENTITY_FORMAT'})},
   windows:{getCurrent:async()=>({id:3,type:'normal'})},tabs:{get:async()=>tab,query:async()=>tabs,sendMessage:async()=>structuredClone(preview)},
   storage:{local:{get:async()=>saved,set:async data=>changes.push(data)}}}};
 vm.runInNewContext(source,c);await flush();
 return {tab,tabs,preview,changes,saved,nodes,click:async(isTrusted=true)=>nodes.profileRecoveryConfirm.onclick({isTrusted})};
}
test('popup explicitly recovers existing settings or creates a separate local profile',async()=>{
 const accountId='FREEL_FF000008-0008',f=await recoveryFixture({version:1,accountId});
 assert.equal(f.nodes.profileRecovery.hidden,false);
 await f.click(false);assert.equal(f.changes.length,0);
 await f.click();assert.equal(f.changes[0].cor3DesktopProofV1.account,accountId);
 assert.equal(f.changes[0].cor3CenterBrowserAccount,undefined);
 assert.equal(f.changes[1],'reloaded');
 const fresh=await recoveryFixture();await fresh.click();
 assert.equal(fresh.changes[0].cor3CenterBrowserAccount.accountId,fresh.changes[0].cor3DesktopProofV1.account);
 assert.ok(!JSON.stringify(fresh.changes).includes('Pilot'));
});
test('recovery refuses a changed page, name, active tab, duplicate tab, stored proof or replacement profile',async()=>{
 for(const mutate of [f=>f.preview.token='b'.repeat(32),f=>f.preview.display='Other',f=>f.tab.active=false,
  f=>f.tabs.push({...f.tab,id:9}),f=>f.saved.cor3DesktopProofV1={},f=>f.saved.cor3CenterBrowserAccount={version:1,accountId:'FREEL_FF000008-0008'}]){
  const f=await recoveryFixture();mutate(f);await f.click();assert.equal(f.changes.length,0);
 }
 const conflict=await recoveryFixture(undefined,{ids:[]});
 assert.equal(conflict.nodes.profileRecoveryConfirm.hidden,true);
 assert.equal(conflict.nodes.profileRecoveryText.message,'binding.profileConflict');
});

test('reconnecting a stale sidebar reopens only the extension panel on one trusted click and never repeats a command',async()=>{
 const button={hidden:true},status={},location={href:'ext://fixture/popup.html?mode=sidepanel',reload(){reloads++;}};
 let reloads=0;
 const f=fixture([],{location,document:{getElementById:id=>id==='centerReopen'?button:status}});
 await f.ui.binding();
 assert.equal(button.hidden,true);
 f.replace();
 await assert.rejects(f.ui.master(false),/REOPEN/);
 assert.equal(button.hidden,false);
 const before=f.calls.length;
 button.onclick({isTrusted:false});assert.equal(reloads,0);
 f.events.pagehide({persisted:true,isTrusted:true});
 button.onclick({isTrusted:true});assert.equal(reloads,0);
 f.events.pageshow({persisted:true,isTrusted:true});
 button.onclick({isTrusted:true});button.onclick({isTrusted:true});
 assert.equal(reloads,1);
 await assert.rejects(f.ui.binding(),/REOPEN/);
 assert.equal(f.calls.length,before);
 assert.ok(!f.calls.some(m=>m.action||m.type==='centerSend'));
 assert.equal(f.calls.filter(m=>m.type==='cor3-center-auto-bind').length,1);
});
