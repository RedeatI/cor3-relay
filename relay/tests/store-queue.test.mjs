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
 for(const file of ['preference-transfer.js','activity-history.js','run-log.js'])vm.runInContext(readFileSync(new URL('../extension/'+file,import.meta.url),'utf8'),c);
 vm.runInContext(source,c);
 return {
  transfer:c.Cor3PreferenceTransfer,definitions:c.Cor3OwnedDefinitions,
  importPreferences(value,url='ext:///popup.html',expectedBinding=b){
   return new Promise(resolve=>receive({type:'cor3-center-store',op:'importPreferences',value,expectedBinding},{id:'fixture',url,frameId:0},resolve));
  },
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
 for(const evidence of f.data[f.key('autoJobsReceiptHoldsV1')])evidence.at=now-61000;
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

test('a completed alternate route preserves the locked intermediate only',async()=>{
 const f=fixture(),until=new Date(Date.now()+1200000).toISOString();
 await f.marketJobRun({action:'reserve',ticket:'71',jobIds:['job']});
 const row={jobId:'job',status:'done',routeLocks:[{lockServerId:'blocked',lockExpiresAt:until}]};
 await f.store.set({autoJobsTracker:[row]});
 await f.marketJobRun({action:'results',ticket:'71',jobs:[row]});
 await f.marketJobRun({action:'finish',ticket:'71'});
 const locks=f.data[f.key('autoJobsLockedJobs')];
 assert.equal(locks.length,1);assert.equal(locks[0].jobId,undefined);assert.equal(locks[0].serverOnly,true);
 const next=await f.marketJobRun({action:'reserve',ticket:'72',jobIds:['same','other'],
  serverJobs:[{jobId:'same',serverId:'blocked'},{jobId:'other',serverId:'elsewhere'}]});
 assert.deepEqual(Array.from(next.value.jobIds),['other']);
});
test('an expired pre-take lock records later acceptance and protects the deposit across reloads',async()=>{
 const f=fixture(),until=new Date(Date.now()-10).toISOString();
 await f.store.set({autoJobsLockedJobs:[{jobId:'job',taken:false,lockExpiresAt:until}]});
 const ids=async ticket=>Array.from((await f.marketJobRun({action:'reserve',ticket,jobIds:['job']})).value.jobIds);
 assert.deepEqual(await ids('73'),['job']);
 await f.store.set({autoJobsTracker:[{jobId:'job',status:'skipped',marketKey:'home',takeConfirmed:true}]});
 await f.marketJobRun({action:'finish',ticket:'73'});
 f.reload();await f.reconcile();
 assert.deepEqual(await ids('74'),[]);
 assert.equal(f.data[f.key('autoJobsLockedJobs')][0].taken,true);
 const fresh=await f.marketJobRun({action:'reserve',ticket:'75',jobIds:['job'],takenIds:['job']});
 assert.deepEqual(Array.from(fresh.value.jobIds),['job']);
});
test('real lock expiry survives a second lock, market reset, page replacement and unrelated admissions',async()=>{
 for(const scenario of ['second','reset','replacement','before-take']){
  const f=fixture(),now=Date.now(),until=new Date(now+1200000).toISOString(),reset=new Date(now+(scenario==='reset'?30000:7200000)).toISOString();
  await f.store.set({marketData:{nextJobsResetAt:reset,jobs:[],recentJobs:[]}});
  if(scenario==='second')await f.store.set({autoJobsCooldownsV1:[{id:'locked',market:'home',until:now-1,reset,taken:true}]});
  await f.marketJobRun({action:'reserve',ticket:'51',takenIds:['locked'],jobIds:['locked']});
  await f.store.set({autoJobsTracker:[{jobId:'locked',marketKey:'home',status:'skipped',lockServerId:'node-A',
   lockExpiresAt:until,...(scenario==='before-take'?{lockBeforeTake:true}:{takeConfirmed:true})}]});
  if(scenario==='replacement'){f.reload();await f.reconcile();}else await f.marketJobRun({action:'finish',ticket:'51'});
  assert.equal(f.data[f.key('autoJobsLockedJobs')]?.[0]?.lockExpiresAt,until,scenario);
  const delays=f.data[f.key('autoJobsCooldownsV1')]??[];
  assert.equal(delays.length,['second','reset'].includes(scenario)?0:1,scenario);
  if(scenario==='before-take')assert.equal(delays[0].taken,false);
  const next=await f.marketJobRun({action:'reserve',ticket:'52',jobIds:['locked','sibling','other','ready'],takenIds:['locked','ready'],
   serverJobs:[{jobId:'sibling',serverId:'node-A'},{jobId:'ready',serverId:'node-A'},{jobId:'other',serverId:'node-B'}],claimOnlyIds:['ready']});
  assert.deepEqual(Array.from(next.value.jobIds),['other','ready'],scenario);
 }
});
test('only admitted, explicitly deferred jobs are scheduled and the next completed run consumes the recheck',async()=>{
 const f=fixture(),now=Date.now(),reset=new Date(now+7200000).toISOString(),lock=new Date(now+60000).toISOString();
 const rows=['game','wait','absent','failed','claimed','expired','wrong-market','foreign','stopped'].map(jobId=>({
  jobId,marketKey:jobId==='wrong-market'?'unknown':'home',status:jobId==='failed'?'failed':'skipped',
  alreadyTaken:jobId==='game',canComplete:jobId==='claimed',
  ...(jobId==='wait'?{maintenanceEndsAt:lock}:{lockExpiresAt:jobId==='expired'?reset:lock})
 }));
 await f.store.set({marketData:{nextJobsResetAt:reset,jobs:[],recentJobs:[]}});
 await f.marketJobRun({action:'reserve',ticket:'51',jobIds:rows.map(x=>x.jobId).filter(id=>id!=='foreign')});
 await f.store.set({autoJobsTracker:rows});
 await f.marketJobRun({action:'finish',ticket:'51',unknownId:'stopped'});
 const key=f.key('autoJobsCooldownsV1');
 assert.deepEqual(Array.from(f.data[key],row=>[row.id,row.taken,row.reset,row.until]),[['game',true,reset,now+60000],['wait',false,reset,now+60000]]);
 // An old toolbar selection still treats this as open. Neither an early
 // retry nor a later attempt to take it again may spend a second deposit.
 for(const takenIds of [[],['game']])assert.equal((await f.marketJobRun({action:'reserve',ticket:'52',jobIds:['game'],takenIds})).value.jobIds.length,0);
 f.data[key][0].until=now-1;
 // Advancing only the retry allowance cannot override the game's own lock.
 assert.equal((await f.marketJobRun({action:'reserve',ticket:'52',jobIds:['game'],takenIds:['game']})).value.jobIds.length,0);
 f.data[f.key('autoJobsLockedJobs')].find(row=>row.jobId==='game').lockExpiresAt=new Date(now-1).toISOString();
 assert.equal((await f.marketJobRun({action:'reserve',ticket:'52',jobIds:['game']})).value.jobIds.length,0);
 assert.deepEqual(Array.from((await f.marketJobRun({action:'reserve',ticket:'52',jobIds:['game'],takenIds:['game']})).value.jobIds),['game']);
 await f.store.set({autoJobsTracker:[rows[0]]});
 await f.marketJobRun({action:'finish',ticket:'52'});
 assert.deepEqual(Array.from(f.data[key],row=>row.id),['wait']);
});

test('seven-day summaries seed only dated job results, count a run once, and never cross accounts',async()=>{
 const f=fixture(),now=Date.now(),day=86400000;
 const history=[{jobId:'past',completedAt:now-day,status:'done',error:'omit private detail'},
  {jobId:'expired',completedAt:now-7*day,status:'failed'}, {jobId:'no-time',status:'failed'}];
 const key=f.key('activityHistoryV1');
 await f.store.set({autoJobsCompletedResults:history});
 await Promise.all(['TERMINAL_GUESS_SUBMITTED','TERMINAL_NAVIGATION_RECOVERED','TERMINAL_MATCHED'].map(code=>
  f.store.set({decryptSolverStatus:{code,message:'omit private detail',timestamp:now}})));
 f.reload();
 await f.marketJobRun({action:'reserve',ticket:'55',jobIds:['a','b','c']});
 await f.store.set({autoJobsTracker:[{jobId:'a',status:'done'},{jobId:'a',status:'done'},
  {jobId:'b',status:'skipped',error:'JOB_POWER_INSUFFICIENT: 19/24'},
  {jobId:'c',status:'running'},{jobId:'other',status:'failed'}]});
 await f.marketJobRun({action:'finish',ticket:'55',unknownId:'c'});
 await f.marketJobRun({action:'finish',ticket:'55',unknownId:'c'});
 const rows=JSON.parse(JSON.stringify(f.data[key]));
 assert.equal(rows.length,2);
 assert.deepEqual(rows[1].counts,{done:1});
 assert.deepEqual(rows[0].counts,{done:1,skipped:1,unconfirmed:1,power:1,submitted:1,repositioned:1,feedback:1});
 assert.doesNotMatch(JSON.stringify(rows),/omit|other|jobId|past|19\/24/);
 await assert.rejects(f.store.set({activityHistoryV1:[]}),/CENTER_STORE_KEYS/);
 await assert.rejects(f.store.update('activityHistoryV1',{}),/CENTER_STORE_KEYS/);
 f.revoke();
 await f.store.set({iceWallSolverStatus:{code:'ICE_ERROR',message:'test',timestamp:now}});
 assert.deepEqual(JSON.parse(JSON.stringify((await f.store.get('activityHistoryV1')).activityHistoryV1[0].counts)),{iceErrors:1});
 assert.equal(f.data[key].length,2);
});
test('activity totals roll at Shanghai midnight, reject future rows and strip arbitrary keys',()=>{
 const c=vm.createContext({});
 vm.runInContext(readFileSync(new URL('../extension/activity-history.js',import.meta.url),'utf8'),c);
 const service=c.Cor3ActivityHistory,boundary=Date.UTC(2026,11,26,16),now=boundary+100;
 const entries=Array.from({length:10},(_,i)=>({jobId:'entry'+i,status:'done',completedAt:now-86400000*i}));
 let days=service.update(undefined,entries,{},now);
 assert.equal(days.length,7);assert.equal(days[0].day,boundary);
 days[1].counts.rogue='secret';days[0].lastAt=now+1;
 days=service.clean(days,now);
 assert.equal(days.length,6);assert.doesNotMatch(JSON.stringify(days),/secret|rogue/);
 assert.equal(service.event('decryptSolverStatus',{code:'__proto__'}),null);
});

test('the last interrupted job survives reload and replacement by a different batch until an exact receipt',async()=>{
 const f=fixture(),now=Date.now(),reset=new Date(now+3600000).toISOString();
 await f.marketJobRun({action:'reserve',ticket:'29',jobIds:['owed']});
 await f.store.set({autoJobsTracker:[{jobId:'owed',status:'running',marketKey:'dark',executionStartedAt:now}]});
 const result=await f.marketJobRun({action:'finish',ticket:'29',unknownId:'owed',recoverPending:true});
 f.reload();
 assert.equal((await f.reconcile()).value.recheckAt,result.value.recheckAt);
 f.data[f.key('autoJobsUnconfirmedAt')]=now-65000;
 f.data[f.key('autoJobsReceiptHoldsV1')][0].at=now-65000;
 await f.store.set({autoJobsTracker:[{jobId:'newer',status:'done'}]});
 let id=now;
 const read=async(key,jobs,recentJobs)=>{
  const jobsReadId=id++;
  return (await f.recordMarketJobs({key,market:{jobs,recentJobs,nextJobsResetAt:reset,relayJobsReadId:jobsReadId},jobsReadId,hasRecentJobs:true})).value;
 };
 const complete={id:'owed',status:'COMPLETED'};
 assert.equal((await read('darkMarketData',[{id:'owed'}],[])).reopened,0);
 await read('marketData',[],[complete]);
 await read('darkMarketData',[],[complete,{id:'owed',status:'FAILED'}]);
 await read('darkMarketData',[{id:'owed',status:'FAILED'}],[complete]);
 await read('darkMarketData',[{id:'owed'}],[complete]);
 assert.deepEqual(Array.from(f.data[f.key('autoJobsUnconfirmedIds')]),['owed']);
 assert.equal(f.data[f.key('autoJobsCompletedResults')],undefined);
 await read('darkMarketData',[],[complete]);
 assert.equal(f.data[f.key('autoJobsUnconfirmedIds')].length,0);
 assert.equal(f.data[f.key('autoJobsReceiptHoldsV1')].length,0);
 assert.equal(f.data[f.key('autoJobsCompletedResults')][0].status,'done');
 assert.equal(f.data[f.key('autoJobsTracker')][0].jobId,'newer');
 assert.equal(f.data[f.key('autoJobsTracker')].length,1);
});

test('interrupted market recovery retries bounded reads, targets only the missing market and stops on proof',async()=>{
 for(const completed of [true,false]){
  const active={accountId:'FREEL_FF000009-0009',documentId:'doc-a'},queue=[],timers=new Map();
  let next=0,reads=0;
  const data={autoJobsUnconfirmedIds:['held'],autoUpdateMarkets:true,autoRunMarketJobsEnabled:true,
   autoJobsReceiptHoldsV1:[{id:'held',market:'dark',at:10000}],marketReadProofs:{}};
  const context=vm.createContext({
   Date:{now:()=>70000},Cor3Automation:{validRun:()=>true},networkScope:()=>active,sameRecoveryScope:(a,b)=>a===b,
   interruptedMarketTimer:null,clearTimeout:id=>timers.delete(id),
   setTimeout:(fn,delay)=>{timers.set(++next,{fn,delay});return next;},
   Cor3CenterStore:{get:async()=>{if(++reads===1)throw Error('missing read');return data;}},
   queueMarketRefresh:(message,owner,done)=>{queue.push(message);done();return 'queued';},runtimeLog:{log(){}}
  });
  const src=readFileSync(new URL('../extension/content.js',import.meta.url),'utf8'),start=src.indexOf('  function recheckInterruptedMarketJobs(');
  vm.runInContext(src.slice(start,src.indexOf('  // src/content/auto-update-markets.js',start)),context);
  context.recheckInterruptedMarketJobs('run',active,70000);
  for(const delay of [0,60000,120000]){
   assert.equal(timers.size,1);
   const [id,timer]=[...timers.entries()][0];timers.delete(id);assert.equal(timer.delay,delay);
   if(delay===120000)data.marketReadProofs.dark={status:'ok',at:completed?71000:undefined,documentId:active.documentId,complete:true};
   await timer.fn();
  }
  assert.equal(timers.size,0);
  assert.equal(queue.length,completed?1:2);
  for(const item of queue){
   assert.equal(item.type,'COR3_REFRESH_ALL_MARKETS_SEQ');assert.equal(item.skipLots,true);
   assert.deepEqual(Array.from(item.order),['dark']);
  }
 }
});

test('lost tracker evidence never reopens a previously interrupted offer, a separate claim clears its receipt',async()=>{
 const f=fixture(),at=Date.now(),reset=new Date(at+65000).toISOString();
 f.data[f.key('autoJobsUnconfirmedAt')]=at-72000;
 f.data[f.key('autoJobsUnconfirmedIds')]=['lost','known','untouched'];
 f.data[f.key('autoJobsReceiptHoldsV1')]=[
  {id:'known',market:'home',at:at-70000,started:true},
  {id:'untouched',market:'home',at:at-70000,started:false}
 ];
 f.data[f.key('autoJobsTracker')]=[{jobId:'other',status:'done'}];
 const market={relayJobsReadId:at,nextJobsResetAt:reset,jobs:['lost','known','untouched'].map(id=>({id})),recentJobs:[]};
 assert.equal((await f.recordMarketJobs({key:'marketData',market,jobsReadId:at,hasRecentJobs:true})).value.reopened,1);
 assert.deepEqual(Array.from(f.data[f.key('autoJobsUnconfirmedIds')]),['lost','known']);
 assert.equal((await f.marketJobRun({action:'reserve',ticket:'40',jobIds:['known'],claimOnlyIds:['known']})).value.reserved,true);
 assert.equal((await f.marketJobRun({action:'results',ticket:'40',jobs:[{jobId:'known',status:'done'}]})).value.saved,true);
 assert.equal(f.data[f.key('autoJobsReceiptHoldsV1')].length,0);
 assert.deepEqual(Array.from(f.data[f.key('autoJobsUnconfirmedIds')]),['lost']);
});

test('a full list during a sibling batch must be checked after the batch releases the queue',async()=>{
 const f=fixture(),at=Date.now(),reset=new Date(at+60000).toISOString();
 f.data[f.key('autoJobsUnconfirmedIds')]=['old'];
 f.data[f.key('autoJobsUnconfirmedAt')]=at-71000;
 f.data[f.key('autoJobsReceiptHoldsV1')]=[{id:'old',started:true,market:'home',at:at-71000}];
 await f.marketJobRun({action:'reserve',ticket:'110',jobIds:['next']});
 const read=id=>f.recordMarketJobs({key:'marketData',market:{jobs:[],recentJobs:[{id:'old',status:'COMPLETED'}],
  nextJobsResetAt:reset,relayJobsReadId:id},jobsReadId:id,hasRecentJobs:true});
 await read(at);
 assert.ok(f.data[f.key('marketReadProofs')].home.holdsDeferred);
 assert.ok((await f.marketJobRun({action:'finish',ticket:'110'})).value.recheckAt>at);
 assert.ok((await f.reconcile()).value.recheckAt>at);
 await read(at+1);
 assert.equal(f.data[f.key('autoJobsUnconfirmedIds')].length,0);
 assert.equal(f.data[f.key('autoJobsCompletedResults')][0].status,'done');
});
test('a lost claim receipt cannot repeat the claim and reload preserves other deferred rows',async()=>{
 const f=fixture(),at=Date.now(),reset=new Date(at+180000).toISOString(),lock=new Date(at+60000).toISOString();
 await f.store.set({marketData:{nextJobsResetAt:reset,jobs:[],recentJobs:[]}});
 await f.marketJobRun({action:'reserve',ticket:'71',jobIds:['cool','unknown','still-running']});
 await f.store.set({autoJobsTracker:[
  {jobId:'cool',status:'skipped',alreadyTaken:true,marketKey:'home',lockExpiresAt:lock},
  {jobId:'unknown',status:'unconfirmed',receiptPending:'complete',marketKey:'home'},
  {jobId:'still-running',status:'running',marketKey:'home'}
 ]});
 f.reload();
 assert.ok((await f.reconcile()).value.recheckAt>at);
 assert.equal(f.data[f.key('autoJobsCooldownsV1')][0].id,'cool');
 const next=await f.marketJobRun({action:'reserve',ticket:'72',jobIds:['cool','unknown','still-running','new'],claimOnlyIds:['unknown']});
 assert.deepEqual(Array.from(next.value.jobIds),['new']);
});
test('an interrupted take protects only the matching id even when a subsequent offer succeeds',async()=>{
 const f=fixture();
 await f.marketJobRun({action:'reserve',ticket:'55',jobIds:['no-ack','ok']});
 await f.store.set({autoJobsTracker:[{jobId:'no-ack',status:'unconfirmed',receiptPending:'take'},{jobId:'ok',status:'done'}]});
 const result=await f.marketJobRun({action:'finish',ticket:'55',recoverPending:true});
 assert.ok(result.value.recheckAt>0);
 assert.deepEqual(Array.from(f.data[f.key('autoJobsUnconfirmedIds')]),['no-ack']);
 assert.equal((await f.marketJobRun({action:'reserve',ticket:'56',jobIds:['no-ack']})).value.jobIds.length,0);
});

test('settings export filters execution state and imports once under the same confirmed account',async()=>{
 const f=fixture(),transfer=f.transfer;
 const pinned={missionId:'preserve-this',activeMissionId:'active',repairEnabled:false,repairDurabilityThreshold:50,repairTarget:91};
 await f.store.set({autoDrone:pinned,autoSendMerc:{enabled:true,mercenaryId:'merc-1'},stashData:{sensitive:'inventory'},autoJobsRunning:true});
 const copy=transfer.serialize(await f.store.get(transfer.keys),'2.5.3');
 assert.doesNotMatch(JSON.stringify(copy),/missionId|inventory|merc-1|active|autoJobsRunning|FREEL_/);
 const settings={autoDrone:{repairTarget:80},autoSendMerc:{enabled:false},autoDailyHackEnabled:false};
 const staged={settings,previous:copy.settings};
 const count=f.writes.length;
 assert.equal((await f.importPreferences(staged,'https://cor3.gg/')).ok,false);
 assert.equal((await f.importPreferences({...staged,settings:{...settings,autoDrone:{repairTarget:45}}})).ok,false);
 assert.equal(f.writes.length,count);
 assert.equal((await f.importPreferences(staged)).value.saved,true);
 assert.equal(f.writes.length,count+1);
 assert.deepEqual(JSON.parse(JSON.stringify(f.data[f.key('autoDrone')])),{...pinned,repairTarget:80});
 assert.equal(f.data[f.key('autoSendMerc')].mercenaryId,'merc-1');
 assert.equal(f.data[f.key('dailyHackNextCheckAt')],null);
 assert.equal(f.data[f.key('autoJobsRunning')],true);
 assert.equal((await f.importPreferences({...staged,settings:{autoDrone:{repairTarget:86}}})).ok,false);
 assert.equal(f.writes.length,count+1);
});
test('portable settings reject unexpected fields, duplicate options, unsafe numbers and incompatible files',()=>{
 const {transfer}=fixture();
 const decode=settings=>transfer.parse(JSON.stringify({format:'cor3-relay-preferences-v1',version:'2.5.3',exportedAt:1,settings}));
 for (const value of [{}, {autoDrone:{enabled:'1'}},{autoDrone:{missionId:'x'}},{autoFinishAllJobTypes:['Data Download','Data Download']},
  {relayPanelOrder:['stock']},{autoSendMerc:{riskWeight:100}},{autoSendMerc:{minCredits:NaN}},
  {expeditionRewardSalePriceLimits:{enabled:false}},{expeditionRewardKeepRules:[{name:'a',quantity:0}]},
  {autoJobsReceiptHoldsV1:[]},{autoRunMarketJobsEnabled:true,helperMode:false},{autoDrone:{enabled:true,constructor:123}},
  JSON.parse('{"__proto__":{"autoSellForExpeditionRewards":true}}')])assert.throws(()=>decode(value));
 const typed=decode({autoDrone:{enabled:false},autoFinishAllJobTypes:['File Decryption'],relayPanelOrder:['market','loadout','expedition','inventory']});
 assert.equal(typed.autoDrone.enabled,false);
 assert.throws(()=>transfer.parse('{}'));
 const imported=transfer.parse(JSON.stringify({format:'cor3-helper-v2-settings',version:'2.2.8',exportedAt:1234,
  settings:{mercMinCredits:24600,mercMaxPrice:10300,droneDecisionPolicy:'risk',droneRepairTarget:97,autoDroneEnabled:true,droneAutoSendEnabled:false,
   autoStashRenewEnabled:false,helperMode:false,autoDecryptEnabled:true,mercLocationId:'ignore'}}));
 assert.equal(imported.autoSendMerc.minCredits,24600);
 assert.equal(imported.autoDrone.enabled,false);
 assert.equal(imported.autoDrone.riskWeight,-1);
 assert.equal(imported.autoDrone.repairTarget,97);
 assert.doesNotMatch(JSON.stringify(imported),/ignore|autoDecryptEnabled|helperMode/);
});
test('owned item export merges both inventory areas, strips private data and signed image queries',()=>{
 const {definitions}=fixture();
 const items=definitions({items:[{name:'B',id:'owner',itemConfigId:'config',tier:'EPIC',imageUrl:'https://cdn.cor3.gg/sample.png?token=ab#part'},
  {name:'A',canCraft:true,id:'other',imageUrl:'javascript:alert(1)'},null,{id:'unknown'}],
  sortingTable:{items:[{name:'A',canCraft:false},{itemConfigId:'config',description:'board',sellPrice:0}]}});
 assert.equal(items.length,3);assert.equal(items[2].sellPrice,0);assert.equal(items[2].description,'board');
 assert.equal(items[2].imageUrl,'https://cdn.cor3.gg/sample.png');
 assert.doesNotMatch(JSON.stringify(items),/owner|token|javascript|unknown|other/);
});

test('an optional job search needs a current dispatch, complete market and exact target, once per market cycle',async()=>{
 const f=fixture(),at=Date.now(),row={id:'contract',server:{id:'planet'}};
 const market={jobs:[row],recentJobs:[],nextJobsResetAt:new Date(at+60000).toISOString(),relayJobsReadId:at};
 const receipt={key:'marketData',market,jobsReadId:at,hasRecentJobs:true};
 const request={action:'reserveResourceSearch',ticket:'7',jobId:row.id,marketKey:'home',serverId:'planet'};
 const attempt=async overrides=>(await f.marketJobRun({...request,...overrides})).value?.reserved;
 await f.marketJobRun({action:'reserve',ticket:'7',jobIds:['contract']});
 assert.equal(await attempt(),false);
 await f.recordMarketJobs(receipt);
 assert.equal(await attempt(),false);
 f.data[f.key('autoJobServerRecoveryEnabled')]=true;
 for(const wrong of [{ticket:'8'},{jobId:'other'},{serverId:'other'},{marketKey:'dark'}])assert.equal(await attempt(wrong),false);
 const proof=f.data[f.key('marketReadProofs')].home;
 proof.complete=false;assert.equal(await attempt(),false);proof.complete=true;
 assert.deepEqual(await Promise.all([attempt(),attempt()]),[true,false]);
 f.reload();
 await f.reconcile();
 assert.equal(await attempt(),false);
 assert.equal(f.data[f.key('jobResourceSearchesV1')].length,1);
});
