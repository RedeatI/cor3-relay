import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import{readFileSync}from'node:fs';
const src=n=>readFileSync(new URL('../extension/'+n,import.meta.url),'utf8');
function fixture(){
 let scope={accountId:'FREEL_FF000009-0009',documentId:'doc'},permitted=true,minigame=false,current=null,q={...scope,active:null,queued:[]},claimFailure=false,onRead=null,beginFailure=null,at=10000;
 const data={},calls=[],timers=new Map();let seq=0,reads=0;const c=vm.createContext({setTimeout,clearTimeout});vm.runInContext(src('job-batch.js'),c);vm.runInContext(src('auto-market-jobs.js'),c);
 const check=async expected=>{if(!permitted||expected.accountId!==scope.accountId||expected.documentId!==scope.documentId)throw Error('PAGE_CHANGED');return {...scope};};
 const make=()=>c.Cor3AutoMarketFactory.create({scope:()=>scope,check,allowed:()=>permitted,busy:()=>minigame,read:async()=>{++reads;if(onRead){const fn=onRead;onRead=null;fn();}return structuredClone(data);},claim:async patch=>{if(claimFailure)throw Error('CENTER_STORE_UNAVAILABLE');Object.assign(data.autoMarketJobsSeenV1||=( {}),structuredClone(patch));},begin:async(s,fresh)=>{if(beginFailure)throw Object.assign(Error(beginFailure),{code:beginFailure});calls.push({scope:structuredClone(s),fresh:structuredClone(fresh)});current={phase:'queued'};return {id:'1'};},batch:()=>current,queue:()=>q,now:()=>at,setTimer:(fn,delay)=>{const n=++seq;timers.set(n,{fn,at:at+delay});return n;},clearTimer:id=>timers.delete(id)});
 let runner=make();runner.start();
 function pool(key='home',ids=['job-1'],reset='reset-1'){const m=c.Cor3JobBatchFactory.markets[key];data[m.key]={jobs:ids.map(id=>({id,name:'File Decryption'})),recentJobs:[],nextJobsResetAt:reset};data[m.at]=at;data.marketReadProofs||={};data.marketReadProofs[key]={status:'ok',at,documentId:scope.documentId};}
 async function fireDue(){const due=[...timers].find(([,t])=>t.at<=at);if(!due)return;timers.delete(due[0]);due[1].fn();await new Promise(resolve=>setImmediate(resolve));}
 return {data,c,calls,timers,pool,run:()=>runner.tick(),pulse:()=>runner.catchUp(),wake:delay=>runner.wake(delay),fireDue,reads:()=>reads,state:()=>runner.status(),queue:x=>q=x,batch:x=>current=x,busy:x=>minigame=x,deny:()=>permitted=false,change:()=>scope={...scope,documentId:'other'},readHook:fn=>onRead=fn,claimFail:()=>claimFailure=true,beginFail:x=>beginFailure=x,reload:()=>{runner.stop();runner=make();runner.start();current=null;},now:x=>at=x,scope:()=>scope};
}
for(const key of ['home','dark','soyuz','usol'])test(key+' alone triggers the default-on round without other market caches',async()=>{const f=fixture();f.pool(key);await f.run();assert.equal(f.calls.length,1);assert.deepEqual(Array.from(f.calls[0].fresh.markets),[key]);assert.equal(f.state().phase,'submitted');});
test('four fresh replies coalesce into one admission; identical pools survive reload without replay',async()=>{const f=fixture();for(const [i,k]of ['home','dark','soyuz','usol'].entries())f.pool(k,['job-'+i]);await f.run();assert.equal(f.calls.length,1);assert.equal(f.calls[0].fresh.markets.length,4);f.reload();await f.run();assert.equal(f.calls.length,1);assert.equal(f.state().phase,'idle');});
test('a new reset or newly added task triggers once; removals do not',async()=>{const f=fixture();f.pool('home',['one','two']);await f.run();f.batch(null);f.pool('home',['one']);await f.run();assert.equal(f.calls.length,1);f.pool('home',['one','three']);await f.run();assert.equal(f.calls.length,2);f.batch(null);f.pool('home',['one','three'],'reset-2');await f.run();assert.equal(f.calls.length,3);});
test('failed reads, other documents, options-only timestamps and future times cannot launch',async()=>{for(const mode of ['partial','old','options','future']){const f=fixture();f.pool();if(mode==='partial')f.data.marketReadProofs.home.status='partial';if(mode==='old')f.data.marketReadProofs.home.documentId='old';if(mode==='options')f.data.marketDataUpdatedAt+=3000;if(mode==='future'){f.data.marketDataUpdatedAt+=10000;f.data.marketReadProofs.home.at+=10000;}await f.run();assert.equal(f.calls.length,0,mode);assert.equal(f.data.autoMarketJobsSeenV1,undefined);}});
test('explicit off and legacy continuous loop retain preferences and cannot admit another round',async()=>{for(const key of ['autoRunMarketJobsEnabled','autoFinishAllJobsEnabled']){const f=fixture();f.pool();f.data[key]=key==='autoFinishAllJobsEnabled';await f.run();assert.equal(f.calls.length,0);assert.equal(f.data[key],key==='autoFinishAllJobsEnabled');}});
test('a timed minigame postpones claiming and resumes; an ongoing expedition itself does not block',async()=>{const f=fixture();f.pool();f.busy(true);await f.run();assert.equal(f.calls.length,0);assert.equal(f.data.autoMarketJobsSeenV1,undefined);assert.equal(f.state().phase,'waiting');f.busy(false);f.data.expeditionsData=[{status:'IN_PROGRESS'}];await f.run();assert.equal(f.calls.length,1);});
test('an active round or expired endpoint waits without interruption',async()=>{for(const mode of ['active','lease']){const f=fixture();f.pool();if(mode==='active')f.batch({phase:'running'});else f.queue({...f.scope(),blocked:'lease-expired',active:'auto-send'});await f.run();assert.equal(f.calls.length,0);assert.equal(f.data.autoMarketJobsSeenV1,undefined);}});
test('a previously unconfirmed outcome pauses future automation for review',async()=>{const f=fixture();f.pool();f.batch({phase:'unconfirmed'});await f.run();assert.equal(f.calls.length,0);assert.equal(f.state().phase,'review');});
test('later verified market data can recover a manual read failure with no dispatch',async()=>{
 const f=fixture();
 f.pool();
 f.batch({phase:'blocked',source:'manual',code:'PAGE_JOB_REFRESH_UNCONFIRMED',noDispatch:true,finishedAt:12000});
 await f.run();
 assert.equal(f.calls.length,0);
 f.now(13000);
 f.pool();
 await f.run();
 assert.equal(f.calls.length,1);
});
test('watchdog recovery releases a later independent pool only after the endpoint exits',async()=>{
 const f=fixture();
 f.pool('home',['unconfirmed']);
 await f.run();
 f.data.autoJobsUnconfirmedIds=['unconfirmed'];
 f.pool('home',['unconfirmed','new']);
 f.batch({phase:'unconfirmed',recoveryStopped:true});
 f.queue({...f.scope(),active:'auto-jobs',blocked:'lease-expired',queued:[]});
 await f.run();
 assert.equal(f.calls.length,1);
 f.queue({...f.scope(),active:null,queued:[]});
 await f.run();
 assert.equal(f.calls.length,2);
 assert.deepEqual(Array.from(f.calls[1].fresh.jobIds),['new']);
});
test('terminal failures and skipped tasks are not automatically retried from the same refreshed pool',async()=>{const f=fixture();f.pool('home',['failed','skipped','done','new']);f.data.autoJobsTracker=[{jobId:'failed',status:'failed'},{jobId:'skipped',status:'skipped'}];f.data.autoJobsCompletedResults=[{jobId:'done',status:'done'}];await f.run();assert.deepEqual(Array.from(f.calls[0].fresh.jobIds),['new']);});
test('empty or all-disabled pools are claimed once without an empty job start',async()=>{const f=fixture();f.pool();f.data.autoFinishAllJobTypes=[];await f.run();assert.equal(f.calls.length,0);assert.equal(f.state().phase,'empty');await f.run();assert.equal(f.state().phase,'idle');});
test('six verified reopened offers dispatch once when a completed manual batch and unrelated operation clear', async()=>{
 const f=fixture(),ids=Array.from({length:6},(_,i)=>'open-'+i);
 f.pool('dark',ids);
 f.batch({phase:'complete',source:'manual',total:0});
 f.queue({...f.scope(),active:'other-operation',queued:[]});
 f.data.autoJobsUnconfirmedIds=ids;
 f.data.autoMarketJobsSeenV1={dark:{reset:'reset-1',ids,at:9000}};
 await f.run();
 assert.equal(f.state().owner,'other-operation');
 assert.equal(f.calls.length,0);
 f.queue({...f.scope(),active:null,queued:[]});
 await f.run();
 assert.equal(f.calls.length,0);
 // A later complete market write removed the confirmed-open hold and coverage.
 f.data.autoJobsUnconfirmedIds=[];
 f.data.autoMarketJobsSeenV1.dark={reset:'reset-1',ids:[],at:9000};
 f.now(11000);f.pool('dark',ids);
 await f.run();
 assert.equal(f.calls.length,1);
 assert.deepEqual(f.calls[0].fresh.jobIds,ids);
 f.batch({phase:'complete',source:'auto-market'});
 await f.run();
 assert.equal(f.calls.length,1);
});
test('scope change during a read prevents even the claim write',async()=>{const f=fixture();f.pool();f.readHook(()=>f.change());await f.run();assert.equal(f.calls.length,0);assert.equal(f.data.autoMarketJobsSeenV1,undefined);});
test('claim write failure prevents admission',async()=>{const f=fixture();f.pool();f.claimFail();await f.run();assert.equal(f.calls.length,0);assert.equal(f.state().phase,'review');});
test('unknown admission keeps the durable claim and cannot replay after reload',async()=>{const f=fixture();f.pool();f.beginFail('PAGE_ACTION_TIMEOUT');await f.run();assert.ok(f.data.autoMarketJobsSeenV1.home);assert.equal(f.state().phase,'review');f.beginFail(null);f.reload();await f.run();assert.equal(f.calls.length,0);});
test('explicit pre-admission contention restores the previous claim and can retry safely',async()=>{const f=fixture();f.pool();f.beginFail('PAGE_JOB_BATCH_RUNNING');await f.run();assert.equal(f.data.autoMarketJobsSeenV1.home,null);f.beginFail(null);await f.run();assert.equal(f.calls.length,1);});
test('market coverage waits for an actual queue before and after the cache read',async()=>{
 for(const when of ['before','during']){
  const f=fixture();f.pool();
  if(when==='before')f.queue(null);else f.readHook(()=>f.queue(null));
  await f.run();
  assert.equal(f.data.autoMarketJobsSeenV1,undefined);
  assert.equal(f.calls.length,0);
  assert.equal(f.state().code,'PAGE_QUEUE_UNREAD');
  assert.equal(f.timers.size,1);
  f.queue({...f.scope(),active:null,queued:[]});await f.run();
  assert.equal(f.calls.length,1);
 }
});
test('a queue lost during pre-admission rolls back only a confirmed refusal',async()=>{
 const f=fixture();f.pool();f.beginFail('PAGE_QUEUE_UNREAD');await f.run();
 assert.equal(f.data.autoMarketJobsSeenV1.home,null);
 assert.equal(f.calls.length,0);
 assert.equal(f.state().code,'PAGE_QUEUE_UNREAD');
 f.beginFail(null);await f.run();
 assert.equal(f.calls.length,1);
});
test('timed activity detection covers all three solvers and visible game frames, not expeditions',()=>{const body=src('content.js'),code=body.slice(body.indexOf('  function timedWindows()'),body.indexOf('  let networkCoordinator'));let selector;const c=vm.createContext({document:{querySelectorAll:s=>{selector=s;return [{getClientRects:()=>[{}],matches:()=>false}];}},getComputedStyle:()=>({visibility:'visible',display:'block'})});vm.runInContext(src('page-lifetime.js'),c);vm.runInContext(code,c);assert.equal(c.timedActivityRunning(),true);for(const x of ['IceWallBreakApplication','ConfigHackApplication','SimpleDecryptApplication','iframe[src*="/games/"]'])assert.ok(selector.includes(x));assert.ok(!selector.includes('Expedition'));});


test('a verified jobs receipt survives a later options cache timestamp and admits exactly one round when the queue drains', async () => {
 const f=fixture();
 f.pool('home');
 const proof=f.data.marketReadProofs.home;
 proof.jobsReadId=41;
 f.data.marketData.relayJobsReadId=41;
 f.now(proof.at+120000);
 f.data.marketDataUpdatedAt=proof.at+90000;
 f.queue({...f.scope(),active:'manual-market',queued:[]});
 await f.run();
 assert.equal(f.calls.length,0);
 f.queue({...f.scope(),active:null,queued:[]});
 await f.run();
 assert.equal(f.calls.length,1);
 assert.equal(f.calls[0].fresh.after,proof.at);
 f.batch({phase:'complete'});
 await f.run();
 assert.equal(f.calls.length,1);
});

test('a jobs receipt must match the current list, and an expired market pool is never claimed', async () => {
 const f=fixture();
 f.pool('home');
 f.data.marketReadProofs.home.jobsReadId=41;
 f.data.marketData.relayJobsReadId=42;
 await f.run();
 assert.equal(f.calls.length,0);
 assert.equal(f.data.autoMarketJobsSeenV1,undefined);
 f.data.marketReadProofs.home.jobsReadId=42;
 f.data.marketData.nextJobsResetAt=new Date(f.data.marketReadProofs.home.at-10).toISOString();
 await f.run();
 assert.equal(f.calls.length,0);
 assert.equal(f.data.autoMarketJobsSeenV1,undefined);
});


test('a temporary background read failure re-arms the unclaimed check without replaying admission',async()=>{
 const f=fixture();
 f.pool('home');
 f.readHook(()=>{throw Error('CENTER_STORE_TIMEOUT');});
 await f.run();
 assert.equal(f.calls.length,0);
 assert.equal(f.state().phase,'waiting-permission');
 assert.equal(f.timers.size,1);
 f.now(15000);
 await f.run();
 assert.equal(f.calls.length,1);
});

test('repeated same-scope notifications cannot bypass a transient read retry deadline',async()=>{
 const f=fixture();f.pool('home',['old-job']);
 const reject=()=>{f.wake(0);f.readHook(reject);throw Error('CENTER_STORE_UNAVAILABLE');};
 f.readHook(reject);await f.run();
 assert.equal([...f.timers.values()][0].at,15000);
 for(const at of [11000,12000,13000,14000]){
  f.now(at);f.wake(0);await f.fireDue();assert.equal(f.reads(),1);
 }
 f.pool('home',['latest-job'],'reset-2');f.readHook(null);f.now(15000);await f.fireDue();
 assert.equal(f.reads(),3);
 assert.equal(f.calls.length,1);
 assert.deepEqual(f.calls[0].fresh.jobIds,['latest-job']);
});

test('a new document does not inherit the previous scope retry',async()=>{
 const f=fixture();f.pool();
 f.readHook(()=>{throw Error('CENTER_STORE_TIMEOUT');});await f.run();
 f.now(11000);f.change();f.queue({...f.scope(),active:null,queued:[]});
 f.pool('home',['new-document']);f.wake(0);await f.fireDue();
 assert.equal(f.calls.length,1);
 assert.equal(f.calls[0].scope.documentId,'other');
});

test('lost storage verification before admission only recovers the matching reservation',async()=>{
 const f=fixture();f.pool();
 const reject=()=>{throw Error('CENTER_STORE_TIMEOUT');};
 f.readHook(()=>f.readHook(reject));await f.run();
 const saved=structuredClone(f.data.autoMarketJobsSeenV1.home);
 assert.equal(f.calls.length,0);assert.equal(f.state().code,'CENTER_STORE_TIMEOUT');
 f.now(15000);f.readHook(reject);await f.run();
 assert.deepEqual(f.data.autoMarketJobsSeenV1.home,saved);assert.equal(f.calls.length,0);
 f.now(20000);await f.run();assert.equal(f.calls.length,1);
 f.batch(null);await f.run();assert.equal(f.calls.length,1);
});

test('pre-admission read recovery leaves a superseding coverage record untouched',async()=>{
 const f=fixture();f.pool();
 f.readHook(()=>f.readHook(()=>{throw Error('CENTER_STORE_TIMEOUT');}));await f.run();
 const later={...f.data.autoMarketJobsSeenV1.home,at:10001};
 f.data.autoMarketJobsSeenV1.home=later;
 f.now(15000);await f.run();assert.equal(f.calls.length,0);assert.equal(f.state().phase,'idle');
 assert.deepEqual(f.data.autoMarketJobsSeenV1.home,later);
});


test('new offers do not resubmit a sibling with a lost admission receipt, or historical rows',async()=>{
 const f=fixture();f.pool('home',['lost']);f.beginFail('PAGE_ACTION_TIMEOUT');await f.run();
 f.beginFail(null);f.reload();f.pool('home',['lost','new']);
 f.data.marketData.recentJobs=Array.from({length:86},(_,i)=>({id:'old-'+i,status:'FAILED',name:'File Decryption'}));
 await f.run();assert.deepEqual(Array.from(f.calls[0].fresh.jobIds),['new']);
 assert.deepEqual(f.data.autoMarketJobsSeenV1.home.ids.sort(),['lost','new']);
 f.batch(null);f.data.marketData.recentJobs.push({id:'another',status:'FAILED'});await f.run();assert.equal(f.calls.length,1);
});
test('held accepted job becoming claimable is admitted once without replaying the open offer',async()=>{
 const f=fixture();f.pool('home',['held','peer']);await f.run();
 f.data.autoJobsUnconfirmedIds=['held'];f.reload();
 f.data.marketData.recentJobs=[{id:'held',name:'File Decryption',status:'TAKEN',canComplete:true}];
 await f.run();assert.equal(f.calls.length,2);assert.deepEqual(f.calls[1].fresh.jobIds,['held']);
 assert.deepEqual(f.calls[1].fresh.claimOnlyIds,['held']);
 f.reload();await f.run();assert.equal(f.calls.length,2);
});test('finished uncertain batch isolates previous IDs and admits only new offers after fresh proof',async()=>{
 for(const phase of ['blocked','unconfirmed']){
  const f=fixture();
  f.pool('home',['old','new']);
  f.batch({phase,finishedAt:10500,dispatchedIds:['old'],total:1});
  await f.run();assert.equal(f.calls.length,0);
  f.now(12000);f.pool('home',['old','new']);
  f.data.autoJobsRunning=true;await f.run();assert.equal(f.calls.length,0);
  f.data.autoJobsRunning=false;f.busy(true);await f.run();assert.equal(f.calls.length,0);
  f.busy(false);await f.run();assert.equal(f.calls.length,1);
  assert.deepEqual(Array.from(f.calls[0].fresh.jobIds),['new']);
  f.reload();await f.run();assert.equal(f.calls.length,1);
 }
});
test('quarantine allows only a new claim transition and never reissues a missing claim',async()=>{
 for(const previousClaim of [true,false]){
  const f=fixture();f.pool('home',['new']);
  f.data.marketData.recentJobs=[{id:'held',name:'File Decryption',status:'TAKEN',canComplete:true}];
  f.batch({phase:'unconfirmed',finishedAt:9500,total:1,dispatchedIds:['held'],claimOnlyIds:previousClaim?['held']:[]});
  await f.run();assert.equal(f.calls.length,1);
  assert.deepEqual(Array.from(f.calls[0].fresh.claimOnlyIds),previousClaim?[]:['held']);
 }
});

test('background catch up only consumes an overdue timer once, including simultaneous wakeups',async()=>{
 const f=fixture();f.pool();await f.pulse();assert.equal(f.reads(),0);
 f.now(80000);await Promise.all([f.pulse(),f.pulse()]);await f.fireDue();
 // One pool read and one mandatory post-claim verification.
 assert.equal(f.reads(),2);assert.equal(f.calls.length,1);
});
test('a delayed alarm cannot take over an active batch',async()=>{
 const f=fixture();f.pool();f.batch({phase:'running'});f.now(80000);await f.pulse();
 assert.equal(f.reads(),0);assert.equal(f.calls.length,0);
});

test('locked offers never consume fresh coverage, including siblings from another market and legacy ICE holds',async()=>{
 const f=fixture(),reset=new Date(150000).toISOString();
 const refresh=at=>{
  f.now(at);f.pool('home',['legacy','others'],reset);f.pool('dark',['sibling','claim'],reset);
  f.data.marketData.recentJobs=[{id:'legacy',name:'File Decryption',status:'TAKEN'}];
  Object.assign(f.data.darkMarketData.jobs[0],{name:'Data Download',relatedServers:[{id:'alpha'}]});
  f.data.darkMarketData.recentJobs=[{id:'claim',name:'Data Upload',serverId:'alpha',status:'TAKEN',canComplete:true}];
  for(const proof of Object.values(f.data.marketReadProofs))proof.complete=true;
 };
 f.data.autoJobsLockedJobs=[{jobId:'legacy',lockExpiresAt:new Date(30000).toISOString()},
  {jobId:'previous',lockServerId:'alpha',lockExpiresAt:new Date(30000).toISOString()}];
 refresh(10000);await f.run();
 assert.deepEqual(f.calls[0].fresh.jobIds,['claim','others']);
 f.batch(null);f.now(31000);await f.run();assert.equal(f.calls.length,1,'cached pre-lock data');
 refresh(32000);await f.run();assert.equal(f.calls.length,2);
 assert.deepEqual(f.calls[1].fresh.jobIds,['sibling','legacy']);
 f.batch(null);f.reload();await f.run();assert.equal(f.calls.length,2);
});
test('after a verified cooldown only one fresh taken row resumes, without taking a stale offer again',async()=>{
 for(const mode of ['ok','early-proof','other-reset','missing-recent','held','done','offer','disabled','quarantine','still-busy','stale-again']){
  const f=fixture(),reset=new Date(120000).toISOString();
  f.pool('home',['cool','sibling'],reset);
  await f.run();f.batch(null);
  f.now(40000);
  f.data.autoJobsCompletedResults=[{jobId:'cool',status:mode==='done'?'done':'skipped'}];
  f.data.autoJobsCooldownsV1=[{id:'cool',market:'home',until:30000,reset:mode==='other-reset'?'different':reset,taken:true}];
  if(mode==='early-proof')f.now(29000);
  f.pool('home',['sibling','cool'],reset);
  if(mode!=='offer')f.data.marketData.recentJobs=[{id:'cool',status:'TAKEN',name:'File Decryption',canComplete:false}];
  f.data.marketReadProofs.home.complete=mode!=='missing-recent';
  if(mode==='held')f.data.autoJobsUnconfirmedIds=['cool'];
  if(mode==='disabled')f.data.autoRunMarketJobsEnabled=false;
  if(mode==='quarantine')f.batch({phase:'unconfirmed',total:1,dispatchedIds:['cool'],executorActive:false,finishedAt:31000});
  if(mode==='still-busy')f.busy(true);
  if(mode==='stale-again')f.data.autoJobsTracker=[{jobId:'cool',status:'failed'}];
  f.now(41000);await f.run();
  assert.equal(f.calls.length,mode==='ok'?2:1,mode);
  if(mode==='ok'){
   assert.deepEqual(Array.from(f.calls[1].fresh.jobIds),['cool']);
   f.reload();await f.run();assert.equal(f.calls.length,2);
  }
 }
});
test('an offer deferred before acceptance for maintenance can resume once, only if still open',async()=>{
 for(const taken of [false,true]){
  const f=fixture(),reset=new Date(120000).toISOString();
  f.pool('home',['wait'],reset);await f.run();f.batch(null);
  f.now(31000);f.pool('home',['wait'],reset);f.data.marketReadProofs.home.complete=true;
  if(taken)f.data.marketData.recentJobs=[{id:'wait',status:'TAKEN',name:'File Decryption'}];
  f.data.autoJobsCooldownsV1=[{id:'wait',market:'home',until:30000,reset,taken:false}];
  f.data.autoJobsTracker=[{jobId:'wait',status:'skipped'}];
  await f.run();assert.equal(f.calls.length,taken?1:2);
 }
});

test('a stale market cannot turn a delayed job into a new offer after local history expires',async()=>{
 for(const mode of ['before','old-proof','partial','was-taken','eligible']){
  const f=fixture(),reset=new Date(120000).toISOString();
  f.now(mode==='before'||mode==='old-proof'?29000:31000);
  f.pool('home',['wait','fresh'],reset);
  f.data.marketReadProofs.home.complete=mode!=='partial';
  f.data.autoJobsCooldownsV1=[{id:'wait',market:'home',until:30000,reset,taken:mode==='was-taken'}];
  if(mode==='old-proof')f.now(34000);
  await f.run();
  assert.deepEqual(Array.from(f.calls[0].fresh.jobIds).sort(),mode==='eligible'?['fresh','wait']:['fresh'],mode);
 }
});
