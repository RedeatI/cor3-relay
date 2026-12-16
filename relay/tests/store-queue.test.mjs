import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../extension/center-store.js',import.meta.url),'utf8');
const flush=async()=>{for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));};
function fixture(){
 let b={id:7,tabId:7,accountId:'FREEL_FF000009-0009',documentId:'doc-a'},hold=null,fail=false,receive;
 const data={},writes=[];
 const raw={
  get:async keys=>Object.fromEntries((Array.isArray(keys)?keys:[keys]).filter(k=>Object.hasOwn(data,k)).map(k=>[k,data[k]])),
  set:async patch=>{writes.push(patch);if(hold)await hold;if(fail){fail=false;throw Error('synthetic failure');}Object.assign(data,patch);},
  remove:async keys=>{for(const k of keys)delete data[k];}
 };
 const binding={
  snapshot:()=>b,isCurrent:x=>x===b,resolve:async()=>b,
  matchesTopFrame:(sender,doc,expected)=>sender?.id==='fixture'&&sender.tab?.id===expected.tabId&&sender.frameId===0&&doc===expected.documentId,
  guard:async(_id,fn,expected)=>{if(b!==expected)throw Error('stale');const result=await fn();if(b!==expected)throw Error('stale');return result;}
 };
 const runtime={id:'fixture',getURL:p=>'ext:///'+p,onMessage:{addListener(fn){receive=fn;}}};
 const c=vm.createContext({chrome:{runtime,storage:{local:raw,onChanged:{addListener(){},removeListener(){}}}},Cor3CenterBinding:binding,URL});
 vm.runInContext(source,c);
 return {
  store:c.Cor3CenterStore,data,writes,key:k=>'center:FREEL_FF000009-0009:'+k,
  hold(){let release;hold=new Promise(r=>release=r);return ()=>{hold=null;release();};},
  fail:()=>fail=true,
  reload:()=>{b={...b,documentId:'doc-reloaded'};},
  revoke:()=>b={id:9,tabId:9,accountId:'FREEL_FF00000A-000A',documentId:'doc-b'},
  rewardSaleIntent(value,documentId=b.documentId){
   return new Promise(resolve=>receive({type:'cor3-center-store',op:'rewardSaleIntent',documentId,value},
    {id:'fixture',tab:{id:b.tabId,url:'https://cor3.gg/'},url:'https://cor3.gg/',frameId:0},resolve));
  },
  reconcileStashSort(value,documentId=b.documentId){
   return new Promise(resolve=>receive({type:'cor3-center-store',op:'reconcileStashSort',documentId,value},
    {id:'fixture',tab:{id:b.tabId,url:'https://cor3.gg/'},url:'https://cor3.gg/',frameId:0},resolve));
  },
  reconcile(documentId=b.documentId){
   return new Promise(resolve=>receive({type:'cor3-center-store',op:'reconcileJobs',documentId},
    {id:'fixture',tab:{id:b.tabId,url:'https://cor3.gg/'},url:'https://cor3.gg/',frameId:0},resolve));
  },
  marketJobRun(value,documentId=b.documentId){
   return new Promise(resolve=>receive({type:'cor3-center-store',op:'marketJobRun',documentId,value},
    {id:'fixture',tab:{id:b.tabId,url:'https://cor3.gg/'},url:'https://cor3.gg/',frameId:0},resolve));
  },
  recordMarketJobs(value,documentId=b.documentId){
   return new Promise(resolve=>receive({type:'cor3-center-store',op:'recordMarketJobs',documentId,value},
    {id:'fixture',tab:{id:b.tabId,url:'https://cor3.gg/'},url:'https://cor3.gg/',frameId:0},resolve));
  },
  pruneMarkets(cutoffs){
   return new Promise(resolve=>receive({type:'cor3-center-store',op:'marketJobRun',expectedBinding:b,value:{action:'prune',cutoffs}},
    {id:'fixture',url:'ext:///popup.html'},resolve));
  }
 };
}

test('actual store serializes overlapping writes and reads see the final values',async()=>{const f=fixture(),release=f.hold();const first=f.store.set({autoDailyHackEnabled:true}),second=f.store.set({panelOpen:true});await flush();assert.equal(f.writes.length,1);release();await Promise.all([first,second]);const result=await f.store.get(['autoDailyHackEnabled','panelOpen']);assert.equal(result.autoDailyHackEnabled,true);assert.equal(result.panelOpen,true);});

test('a verified complete market read atomically reopens held offers still available on that market', async () => {
 const f=fixture(),at=Date.now(),reset=new Date(at+60000).toISOString();
 const available=Array.from({length:6},(_,i)=>'open-'+i);
 const held=[...available,'already-taken','terminal','another-market'];
 f.data[f.key('autoJobsUnconfirmedIds')]=held;
 f.data[f.key('autoMarketJobsSeenV1')]={dark:{reset,ids:held,at:at-60000},home:{reset,ids:['another-market'],at}};
 f.data[f.key('autoJobsCompletedResults')]=[{jobId:'terminal',status:'done'}];
 const market={jobs:[...available,'already-taken','terminal'].map(id=>({id})),recentJobs:[{id:'already-taken',status:'TAKEN'}],nextJobsResetAt:reset,relayJobsReadId:at};
 const receipt={key:'darkMarketData',market,jobsReadId:at,hasRecentJobs:true};
 assert.equal((await f.recordMarketJobs(receipt,'other-document')).ok,false);
 const result=await f.recordMarketJobs(receipt);
 assert.equal(result.value.reopened,6);
 assert.equal(f.writes.length,1);
 assert.equal(f.data[f.key('marketReadProofs')].dark.jobsReadId,f.data[f.key('darkMarketData')].relayJobsReadId);
 assert.deepEqual(Array.from(f.data[f.key('autoJobsUnconfirmedIds')]),['already-taken','terminal','another-market']);
 assert.deepEqual(Array.from(f.data[f.key('autoMarketJobsSeenV1')].dark.ids),['already-taken','terminal','another-market']);
 assert.equal(f.data[f.key('autoJobsCompletedResults')].length,1);
 assert.equal((await f.recordMarketJobs(receipt)).value.saved,false);
});

test('a partial recent list, recent interruption or active dispatch cannot reopen a held offer', async () => {
 for(const mode of ['partial','recent-hold','active-dispatch','in-progress']){
  const f=fixture(),at=Date.now();
  f.data[f.key('autoJobsUnconfirmedIds')]=['held'];
  if(mode==='recent-hold')f.data[f.key('autoJobsUnconfirmedAt')]=at-1000;
  if(mode==='active-dispatch')f.data[f.key('autoJobsDispatch')]={documentId:'doc-old'};
  const market={jobs:[{id:'held',...(mode==='in-progress'?{status:'TAKEN'}:{})}],
   recentJobs:[],nextJobsResetAt:new Date(at+60000).toISOString(),relayJobsReadId:at};
  assert.equal((await f.recordMarketJobs({key:'marketData',market,jobsReadId:at,hasRecentJobs:mode!=='partial'})).value.reopened,0);
  assert.deepEqual(f.data[f.key('autoJobsUnconfirmedIds')],['held']);
 }
});
test('reconciling an interrupted dispatch schedules rechecking only after the hold',async()=>{
 const f=fixture();
 await f.marketJobRun({action:'reserve',ticket:'7',jobIds:['open','completed']});
 f.data[f.key('autoJobsDispatch')].completedIds=['completed'];
 f.reload();
 const response=await f.reconcile();
 assert.equal(response.value.cleared,true);
 assert.equal(response.value.recheckAt,f.data[f.key('autoJobsUnconfirmedAt')]+60000);
 assert.deepEqual(Array.from(f.data[f.key('autoJobsUnconfirmedIds')]),['open']);
 assert.equal((await f.reconcile()).value.cleared,false);
});

test('interrupted jobs request only a fresh market read and respect scope and switches',async()=>{
 const content=readFileSync(new URL('../extension/content.js',import.meta.url),'utf8');
 const start=content.indexOf('  function recheckInterruptedMarketJobs(');
 const handler=content.slice(start,content.indexOf('  // src/content/auto-update-markets.js',start));
 for(const mode of ['enabled','refresh-off','jobs-off','no-holds','scope-change']){
  const document={accountId:'FREEL_FF000009-0009',documentId:'doc-a'},timers=new Map(),reads=[],queued=[];
  let active=document,nextTimer=0;
  const context=vm.createContext({
   Date:{now:()=>10000},Cor3Automation:{validRun:token=>token==='live'},networkScope:()=>active,
   sameRecoveryScope:(a,b)=>a?.accountId===b?.accountId&&a?.documentId===b?.documentId,
   interruptedMarketTimer:null,clearTimeout:id=>timers.delete(id),
   setTimeout:(callback,delay)=>{timers.set(++nextTimer,{callback,delay});return nextTimer;},
   Cor3CenterStore:{get:async keys=>{
    reads.push(keys);
    return {autoJobsUnconfirmedIds:mode==='no-holds'?[]:['held'],autoUpdateMarkets:mode!=='refresh-off',autoRunMarketJobsEnabled:mode!=='jobs-off'};
   }},
   queueMarketRefresh:(message,owner)=>queued.push({type:message.type,skipLots:message.skipLots,owner}),
   runtimeLog:{log(){assert.fail('unexpected recovery error');}}
  });
  vm.runInContext(handler,context);
  context.recheckInterruptedMarketJobs('live',document,70000);
  context.recheckInterruptedMarketJobs('live',document,70000);
  assert.equal(timers.size,1);
  const timer=[...timers.values()][0];
  assert.equal(timer.delay,60000);
  if(mode==='scope-change')active={...document,documentId:'different'};
  await timer.callback();
  assert.equal(reads.length,mode==='scope-change'?0:1);
  assert.deepEqual(queued,mode==='enabled'?[{type:'COR3_REFRESH_ALL_MARKETS_SEQ',skipLots:true,owner:'auto-update-markets'}]:[]);
 }
});
test('atomic nested settings patches preserve fields from concurrent popup/background updates',async()=>{const f=fixture();await f.store.set({autoDrone:{enabled:true,priority:['a']}});await Promise.all([f.store.update('autoDrone',{paused:true}),f.store.update('autoDrone',{repairEnabled:true})]);const cfg=(await f.store.get('autoDrone')).autoDrone;assert.equal(cfg.enabled,true);assert.equal(cfg.paused,true);assert.equal(cfg.repairEnabled,true);assert.equal(cfg.priority[0],'a');});
test('failed writes do not poison the queue, and reserved keys remain rejected',async()=>{const f=fixture();f.fail();await assert.rejects(f.store.set({panelOpen:true}));await f.store.set({autoDailyHackEnabled:false});assert.equal((await f.store.get('autoDailyHackEnabled')).autoDailyHackEnabled,false);for(const key of ['helperMode','center:other:key'])await assert.rejects(f.store.update(key,{enabled:true}));});
test('queued old-document mutations cannot spill into the next account',async()=>{const f=fixture(),release=f.hold();const first=f.store.set({panelOpen:true}),second=f.store.set({autoDailyHackEnabled:false});await flush();f.revoke();release();await assert.rejects(first);await assert.rejects(second);assert.equal(f.writes.length,1);assert.ok(!Object.keys(f.data).some(k=>k.includes('22222222')));});
test('a lost read reply expires the shared flight and allows a fresh read without replaying writes',async()=>{
 const calls=[],timers=new Map();let serial=0;
 const c=vm.createContext({setTimeout:(fn,ms)=>{assert.equal(ms,10000);timers.set(++serial,fn);return serial;},clearTimeout:id=>timers.delete(id),chrome:{runtime:{sendMessage:m=>new Promise(resolve=>calls.push({m,resolve}))},storage:{local:{},onChanged:{addListener(){}}}}});
 vm.runInContext(source,c);const store=c.Cor3CenterStore;
 const a=assert.rejects(store.get(['one','two']),/CENTER_STORE_TIMEOUT/),b=assert.rejects(store.get(['two','one']),/CENTER_STORE_TIMEOUT/);
 assert.equal(calls.length,1);timers.values().next().value();await Promise.all([a,b]);
 const retry=store.get(['one','two']);assert.equal(calls.length,2);calls[1].resolve({ok:true,value:{one:'latest'}});
 assert.equal((await retry).one,'latest');calls[0].resolve({ok:true,value:{one:'stale'}});await flush();assert.equal(timers.size,0);
 const write=store.set({one:true});assert.equal(timers.size,0);assert.equal(calls.filter(x=>x.m.op==='set').length,1);calls[2].resolve({ok:true,value:{}});await write;
});

test('a confirmed new page clears a legacy market batch flag without deleting results or preferences',async()=>{
 const f=fixture();
 f.data[f.key('autoJobsRunning')]=true;
 f.data[f.key('autoJobsQueue')]=['pending-job'];
 f.data[f.key('autoJobsTracker')]=['previous-result'];
 f.data[f.key('autoMarketJobsSeenV1')]={home:{reset:'already-covered'}};
 f.data[f.key('autoRunMarketJobsEnabled')]=true;
 const result=await f.reconcile();
 assert.equal(result.ok,true);
 assert.equal(result.value.cleared,true);
 assert.equal(f.data[f.key('autoJobsRunning')],false);
 assert.deepEqual(Array.from(f.data[f.key('autoJobsQueue')]),[]);
 assert.deepEqual(f.data[f.key('autoJobsTracker')],['previous-result']);
 assert.equal(f.data[f.key('autoMarketJobsSeenV1')].home.reset,'already-covered');
 assert.equal(f.data[f.key('autoRunMarketJobsEnabled')],true);
 assert.equal((await f.reconcile()).value.cleared,false);
 assert.equal(f.writes.length,1);
});

test('market flag reconciliation cannot discard a current-page admission or write from a revoked document',async()=>{
 const f=fixture(),release=f.hold();
 const reserve=f.store.set({autoJobsRunning:true,autoJobsQueue:['new-job']});
 const reconcile=f.reconcile();
 await flush();
 assert.equal(f.writes.length,1);
 release();
 await reserve;
 assert.equal((await reconcile).value.cleared,false);
 assert.equal(f.data[f.key('autoJobsRunDocumentId')],'doc-a');
 f.reload();
 assert.equal((await f.reconcile('doc-a')).ok,false);
 assert.equal(f.data[f.key('autoJobsRunning')],true);
 assert.equal((await f.reconcile()).value.cleared,true);
 assert.equal(f.data[f.key('autoJobsRunning')],false);
});

test('reload holds unresolved dispatched jobs before another batch can reserve them',async()=>{
 const f=fixture();
 await f.marketJobRun({action:'reserve',ticket:'1',jobIds:['paid','failed','unread']});
 await f.marketJobRun({action:'results',ticket:'1',jobs:[{jobId:'paid',status:'done'},{jobId:'failed',status:'failed'}]});
 assert.equal((await f.reconcile()).value.cleared,false);
 f.reload();
 assert.equal((await f.marketJobRun({action:'finish',ticket:'1'},'doc-a')).ok,false);
 assert.equal((await f.marketJobRun({action:'reserve',ticket:'1',jobIds:['unread']})).value.reserved,false);
 assert.equal((await f.reconcile()).value.cleared,true);
 assert.deepEqual(Array.from(f.data[f.key('autoJobsUnconfirmedIds')]),['failed','unread']);
 const next=await f.marketJobRun({action:'reserve',ticket:'2',jobIds:['failed','unread','new'],claimOnlyIds:['unread']});
 assert.deepEqual(Array.from(next.value.jobIds),['unread','new']);
 assert.equal(f.data[f.key('autoJobsDispatch')].documentId,'doc-reloaded');
});

test('market rollover and matching replies preserve active work and never overwrite a success',async()=>{
 const f=fixture();
 await f.store.set({autoJobsCompletedResults:[
  {jobId:'expired',marketKey:'home',status:'done',completedAt:10},
  {jobId:'fresh',marketKey:'home',status:'done',completedAt:90}
 ]});
 await f.marketJobRun({action:'reserve',ticket:'7',jobIds:['active','unconfirmed']});
 await f.store.set({autoJobsTracker:[{jobId:'active',marketKey:'home',status:'running'}]});
 const save=f.marketJobRun({action:'results',ticket:'7',jobs:[{jobId:'active',marketKey:'home',status:'done',completedAt:40}]});
 const prune=f.pruneMarkets({home:50});
 const stale=f.marketJobRun({action:'results',ticket:'6',jobs:[{jobId:'active',status:'failed'}]});
 const [saved,pruned,rejected]=await Promise.all([save,prune,stale]);
 assert.equal(saved.value.saved,true);
 assert.equal(pruned.ok,true);
 assert.equal(rejected.value.saved,false);
 assert.deepEqual(Array.from(f.data[f.key('autoJobsCompletedResults')],row=>[row.jobId,row.status]),
  [['fresh','done'],['active','done']]);
 assert.equal(f.data[f.key('autoJobsTracker')][0].jobId,'active');
 await f.marketJobRun({action:'finish',ticket:'7',unknownId:'unconfirmed'});
 assert.deepEqual(Array.from(f.data[f.key('autoJobsUnconfirmedIds')]),['unconfirmed']);
});

test('reward sale reservations serialize and only release the exact bound document and token',async()=>{
 const f=fixture();
 const firstToken='relay-sale-11111111-1111-1111-1111-111111111111';
 const otherToken='relay-sale-22222222-2222-2222-2222-222222222222';
 const reserve=token=>({action:'reserve',messageId:'reward-one',token,itemId:'item-one',quantity:1});
 const release=token=>({action:'release',messageId:'reward-one',token});
 const key=f.key('expeditionRewardSale:reward-one');
 assert.equal((await f.rewardSaleIntent(reserve(firstToken))).value.reserved,false);
 await f.store.set({autoSellForExpeditionRewards:true});
 const [a,b]=await Promise.all([f.rewardSaleIntent(reserve(firstToken)),f.rewardSaleIntent(reserve(otherToken))]);
 assert.equal(a.value.reserved,true);
 assert.equal(b.value.reserved,false);
 assert.equal((await f.rewardSaleIntent(release(otherToken))).value.released,false);
 assert.equal(f.data[key].token,firstToken);
 assert.equal((await f.rewardSaleIntent(release(firstToken))).value.released,true);
 assert.equal(f.data[key],undefined);
 assert.equal((await f.rewardSaleIntent(reserve(otherToken))).value.reserved,true);
 f.reload();
 assert.equal((await f.rewardSaleIntent(release(otherToken),'doc-a')).ok,false);
 assert.equal((await f.rewardSaleIntent(release(otherToken))).value.released,false);
 assert.equal((await f.rewardSaleIntent(reserve(firstToken))).value.reserved,false);
 assert.equal(f.data[key].token,otherToken);
});

test('queued missions cannot follow a concurrently replaced destination or expired mission list',async()=>{
 const f=fixture();
 await f.store.set({autoDrone:{locationConfigId:'site-a',missionId:'old-a',autoClaim:false},droneData:{locations:[
  {id:'site-a',missions:[{id:'old-a'},{id:'new-a'}]},{id:'site-b',missions:[{id:'new-b'}]}
 ]}});
 const release=f.hold();
 const move=f.store.update('autoDrone',{locationConfigId:'site-b',missionId:'new-b'});
 const late=f.store.updateDroneAtLocation({missionId:'new-a',repairEnabled:true},'site-a');
 await flush();release();await move;
 assert.deepEqual({...await late},{updated:false,reason:'location-changed'});
 const removed=await f.store.updateDroneAtLocation({missionId:'old-b'},'site-b');
 assert.deepEqual({...removed},{updated:false,reason:'mission-unavailable'});
 assert.deepEqual({...await f.store.updateDroneAtLocation({missionId:null},'site-b')},{updated:true});
 assert.deepEqual({...((await f.store.get('autoDrone')).autoDrone)},{locationConfigId:'site-b',missionId:null,autoClaim:false});
});

test('a verified empty table clears a prior page sort and preserves live or newer state',async()=>{
 const f=fixture(),now=Date.now(),pageStartedAt=now-2000,proofAt=now;
 const progress=f.key('stashSortProgress'),flag=f.key('stashSorting');
 f.data[flag]=true;
 f.data[progress]={phase:'moving',startedAt:now-10000,done:3,total:148};
 assert.equal((await f.reconcileStashSort({pageStartedAt,proofAt:now-6000})).value.cleared,false);
 assert.equal(f.data[flag],true);

 f.data[progress]={phase:'moving',startedAt:now-10000,documentId:'doc-a'};
 assert.equal((await f.reconcileStashSort({pageStartedAt,proofAt})).value.cleared,false);
 f.data[progress]={phase:'moving',startedAt:now-10000,updatedAt:now-10,documentId:'old-doc'};
 assert.equal((await f.reconcileStashSort({pageStartedAt,proofAt})).value.cleared,false);

 f.data[progress]={phase:'moving',startedAt:now-10000,done:3,total:148};
 f.data[f.key('autoSellForExpeditionRewards')]=true;
 const result=await f.reconcileStashSort({pageStartedAt,proofAt});
 assert.equal(result.value.cleared,true);
 assert.equal(f.data[flag],false);
 assert.equal(f.data[progress],null);
 assert.equal(f.data[f.key('autoSellForExpeditionRewards')],true);
 assert.equal((await f.reconcileStashSort({pageStartedAt,proofAt})).value.cleared,false);
});

test('watchdog finish rechecks only unstarted offers after a full later receipt, without replaying the accepted job',async()=>{
 const f=fixture(), now=Date.now(),reset=new Date(now+3600000).toISOString();
 const ids=['done','busy','open','retry','claimed'];
 await f.marketJobRun({action:'reserve',ticket:'23',jobIds:ids});
 await f.store.set({autoJobsTracker:ids.map((jobId,i)=>({jobId,status:['done','running','pending','pending','pending'][i],
   ...(i===3?{executionStartedAt:now-1000}:{}),alreadyTaken:i===4})),autoMarketJobsSeenV1:{home:{ids,reset,at:now}}});
 const result=await f.marketJobRun({action:'finish',ticket:'23',unknownId:'busy',recoverPending:true});
 assert.ok(result.value.recheckAt>=now+60000);
 assert.deepEqual(Array.from(f.data[f.key('autoJobsUnconfirmedIds')]),['busy','open']);
 assert.equal(f.data[f.key('autoJobsTracker')][2].status,'not-started');
 f.reload();
 const restored=await f.reconcile();
 assert.equal(restored.value.cleared,false);
 assert.equal(restored.value.recheckAt,result.value.recheckAt);
 const receipt=at=>({key:'marketData',market:{jobs:[{id:'open'}],recentJobs:[{id:'busy',status:'TAKEN'}],nextJobsResetAt:reset,relayJobsReadId:at},jobsReadId:at,hasRecentJobs:true});
 assert.equal((await f.recordMarketJobs(receipt(now))).value.reopened,0);
 f.data[f.key('autoJobsUnconfirmedAt')]=now-61000;
 assert.equal((await f.recordMarketJobs(receipt(now+1))).value.reopened,1);
 assert.deepEqual(Array.from(f.data[f.key('autoJobsUnconfirmedIds')]),['busy']);
 assert.equal((await f.reconcile()).value.recheckAt,undefined);
 assert.deepEqual(Array.from(f.data[f.key('autoMarketJobsSeenV1')].home.ids),['done','busy','retry','claimed']);
});
test('manual cancellation and foreign finish never requeue the tail',async()=>{
 const f=fixture();
 await f.marketJobRun({action:'reserve',ticket:'23',jobIds:['open']});
 await f.store.set({autoJobsTracker:[{jobId:'open',status:'pending'}]});
 assert.equal((await f.marketJobRun({action:'finish',ticket:'24',recoverPending:true})).value.finished,false);
 const result=await f.marketJobRun({action:'finish',ticket:'23'});
 assert.equal(result.value.recheckAt,undefined);
 assert.equal(f.data[f.key('autoJobsUnconfirmedIds')],undefined);
});


test('a confirmed delivery retires only the matching held job in the serialized results write',async()=>{
 const f=fixture(),key=f.key('autoJobsUnconfirmedIds');
 f.data[key]=['claim','other'];
 await f.marketJobRun({action:'reserve',ticket:'25',jobIds:['claim'],claimOnlyIds:['claim']});
 await f.marketJobRun({action:'results',ticket:'26',jobs:[{jobId:'claim',status:'done'}]});
 assert.deepEqual(Array.from(f.data[key]),['claim','other']);
 await f.marketJobRun({action:'results',ticket:'25',jobs:[{jobId:'claim',status:'failed'}]});
 assert.deepEqual(Array.from(f.data[key]),['claim','other']);
 await f.marketJobRun({action:'results',ticket:'25',jobs:[{jobId:'claim',status:'done'},{jobId:'other',status:'done'}]});
 assert.deepEqual(Array.from(f.data[key]),['other']);
});
test('reload re-arms a legacy interrupted tail and resolves only matching terminal receipts',async()=>{
 const f=fixture(),at=Date.now(),reset=new Date(at+60000).toISOString();
 f.data[f.key('autoJobsTracker')]=[{jobId:'a',status:'running'},{jobId:'b',status:'pending'},{jobId:'c',status:'pending'}];
 f.data[f.key('autoJobsUnconfirmedIds')]=['a','b','c'];
 f.data[f.key('autoJobsUnconfirmedAt')]=at-65000;
 f.reload();
 assert.ok((await f.reconcile()).value.recheckAt>=at);
 const market={relayJobsReadId:at,jobs:[{id:'b'}],recentJobs:[{id:'a',status:'COMPLETED'},{id:'c',status:'TAKEN'}],nextJobsResetAt:reset};
 assert.equal((await f.recordMarketJobs({key:'marketData',market,jobsReadId:at,hasRecentJobs:true})).value.reopened,1);
 assert.deepEqual(Array.from(f.data[f.key('autoJobsTracker')],row=>row.status),['done','not-started','pending']);
 assert.deepEqual(Array.from(f.data[f.key('autoJobsUnconfirmedIds')]),['c']);
});
