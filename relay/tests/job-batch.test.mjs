import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import{readFileSync}from'node:fs';
const src=n=>readFileSync(new URL('../extension/'+n,import.meta.url),'utf8');
async function flush(){for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r));}
function fixture({canObserve=false}={}){let at=10000,valid=true,busy=false,scope={accountId:'FREEL_FF000009-0009',documentId:'doc'},receipt=null,denied=false,refreshHeld=false,monitorTimeouts=0;const sleepers=[],calls=[],reads=[],data={autoFinishAllJobsEnabled:false,autoJobsRunning:false,autoJobsCompletedResults:[],autoJobsLockedJobs:[],autoJobsTracker:[]};let q={...scope,active:null,queued:[],waiting:[],running:null,blocked:null};const c=vm.createContext({setTimeout,clearTimeout});vm.runInContext(src('run-log.js'),c);vm.runInContext(src('job-batch.js'),c);const factory=c.Cor3JobBatchFactory;
 for(const m of Object.values(factory.markets)){data[m.key]={jobs:[],recentJobs:[]};data[m.at]=9000;}
 data.marketData.jobs=[{id:'job1',name:'File Decryption',conditions:{items:[{details:{fileExtension:'eb52x'}}]}}];
 const refresh=()=>{at++;receipt.refresh.startedAt=at;data._allMarketsRefreshed=at;data.marketReadProofs={};for(const [key,m]of Object.entries(factory.markets)){data[m.at]=at;data.marketReadProofs[key]={status:'ok',at,documentId:scope.documentId};}if(!refreshHeld)receipt.refresh.finishedAt=at;};
 const manager=factory.create({check:async expected=>{if(!valid||expected.accountId!==scope.accountId||expected.documentId!==scope.documentId)throw Object.assign(Error('PAGE_CHANGED'),{code:'PAGE_CHANGED'});if(denied)throw Object.assign(Error('PAGE_BINDING_UNAVAILABLE'),{code:'PAGE_BINDING_UNAVAILABLE'});return {...scope};},read:async keys=>{reads.push([...keys]);if(keys.length===1&&keys.includes('autoJobsRunning')&&monitorTimeouts>0){monitorTimeouts--;throw Error('CENTER_STORE_TIMEOUT');}return structuredClone(data);},queue:()=>q,receipt:()=>structuredClone(receipt),canObserve:()=>canObserve&&valid&&!denied,busy:()=>busy,now:()=>at,sleep:ms=>new Promise(r=>sleepers.push({r,ms})),send:async(action,_scope,extra)=>{calls.push({action,extra});if(action==='refreshAllMarketsSeq'){receipt={id:extra.batchId,scope:{...scope},refresh:{ticket:'refresh-'+extra.batchId}};if(!q.active&&!busy)refresh();else q.waiting.push({type:'job-batch-refresh',id:receipt.refresh.ticket});return {queued:receipt.refresh.startedAt?'started':'queued',networkTicket:receipt.refresh.ticket};}if(action==='startAutoJobs'){if(extra.freshMarketRead)receipt={id:extra.batchId,scope:{...scope},refresh:{startedAt:extra.freshMarketRead.after,finishedAt:at}};receipt.execution={ticket:'jobs-'+extra.batchId,startedAt:at};q.active='auto-jobs';q.running={id:receipt.execution.ticket};data.autoJobsRunning=true;data.autoJobsTracker=extra.jobs.map((x,i)=>({...x,status:i===0?'running':'pending'}));receipt.execution.tracker=data.autoJobsTracker;return {queueResult:'started',networkTicket:receipt.execution.ticket};}if(action==='cancelJobBatch'){const step=receipt.execution||receipt.refresh;if(!step.startedAt)step.cancelled=true;return {success:true};}}});
 return {factory,manager,data,calls,reads,sleepers,scope:()=>scope,queue:q,refresh,receipt:()=>receipt,holdRefresh:x=>refreshHeld=x,timeoutReads:x=>monitorTimeouts=x,deny:x=>denied=x,busy:x=>busy=x,revoke:()=>valid=false,next:async(ms,fn)=>{if(fn)fn();const p=sleepers.shift();if(!p)throw Error('no sleep pending');at+=ms??p.ms;p.r();await flush();},now:()=>at};
}
test('one click refreshes, starts one batch, reports completion and never schedules another run',async()=>{const f=fixture();await f.manager.begin(f.scope());await flush();assert.deepEqual(f.calls.map(x=>x.action),['refreshAllMarketsSeq','startAutoJobs']);assert.equal(f.calls[1].extra.settings.skipFinalRefresh,true);assert.equal(f.manager.status(f.scope()).phase,'running');await f.next(1000,()=>{f.receipt().execution.finishedAt=f.now();f.data.autoJobsRunning=false;f.queue.active=null;f.data.autoJobsTracker[0].status='done';});assert.equal(f.manager.status(f.scope()).phase,'complete');assert.equal(f.manager.status(f.scope()).ready,true);assert.equal(f.calls.length,2);});
test('actual batch time comes from the executor and the current clock follows the job attempt',async()=>{
 const f=fixture();
 f.data.marketData.jobs.push({id:'job2',name:'Data Download',relatedServers:[{id:'fixture-server',serverName:'Fixture'}]});
 await f.manager.begin(f.scope());
 await flush();
 const execution=f.receipt().execution;
 assert.equal(f.manager.status(f.scope()).batchStartedAt,null);
 assert.equal(f.manager.status(f.scope()).currentStartedAt,null);
 await f.next(1000,()=>{
  execution.acceptedAt=f.now();
  execution.batchStartedAt=f.now();
  f.data.autoJobsTracker[0].executionStartedAt=f.now()+250;
 });
 const first=f.manager.status(f.scope());
 assert.equal(first.batchStartedAt,execution.batchStartedAt);
 assert.equal(first.currentStartedAt,first.batchStartedAt+250);
 await f.next(1000,()=>{
  f.data.autoJobsTracker[0].status='done';
  Object.assign(f.data.autoJobsTracker[1],{status:'running',executionStartedAt:f.now()});
 });
 const second=f.manager.status(f.scope());
 assert.equal(second.current,'Data Download');
 assert.ok(second.currentStartedAt>first.currentStartedAt);
 assert.equal(second.batchStartedAt,first.batchStartedAt);
 await f.next(1000,()=>{
  execution.finishedAt=f.now();
  f.data.autoJobsRunning=false;
  f.queue.active=null;
  f.data.autoJobsTracker[1].status='done';
 });
 const done=f.manager.status(f.scope());
 assert.equal(done.phase,'complete');
 assert.equal(done.batchStartedAt,first.batchStartedAt);
 assert.equal(done.currentStartedAt,null);
});
test('busy operations and minigames queue a single batch without consuming refresh timeout',async()=>{for(const mode of ['queue','mini']){const f=fixture();if(mode==='queue')f.queue.active='auto-daily';else f.busy(true);await f.manager.begin(f.scope());await flush();assert.equal(f.manager.status(f.scope()).phase,'queued');assert.equal(f.calls.length,1);await f.next(180000);assert.equal(f.manager.status(f.scope()).phase,'queued');await assert.rejects(f.manager.begin(f.scope()),/RUNNING/);f.queue.active=null;f.busy(false);f.refresh();await f.next();assert.equal(f.manager.status(f.scope()).phase,'running');assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,1);}});
test('recurring Auto Finish is refused without changing settings',async()=>{const f=fixture();f.data.autoFinishAllJobsEnabled=true;await assert.rejects(f.manager.begin(f.scope()),/PAGE_JOB_LOOP_ENABLED/);assert.equal(f.calls.length,0);assert.equal(f.data.autoFinishAllJobsEnabled,true);});
test('a standalone job occupying or waiting for the endpoint cannot be started again from the task panel',async()=>{
 for(const state of ['active','queued','unverified']){
  const f=fixture();
  if(state==='active')f.queue.active='auto-jobs';
  if(state==='queued')f.queue.queued=['auto-jobs'];
  if(state==='unverified')f.data.autoJobsRunning=true;
  assert.equal(f.factory.executorStatus(f.queue,f.scope(),f.data.autoJobsRunning),state);
  await assert.rejects(f.manager.begin(f.scope()),/PAGE_JOB_ALREADY_RUNNING/);
  assert.equal(f.calls.length,0);
 }
});
test('double-clicks cannot start two batches',async()=>{const f=fixture();const a=f.manager.begin(f.scope()),b=f.manager.begin(f.scope());await a;await assert.rejects(b,/RUNNING/);await flush();assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,1);f.revoke();await f.next();});
test('empty selections remain empty; they cannot silently enable every job type',async()=>{const f=fixture();assert.equal(f.factory.resolveTypes([]).length,0);await assert.rejects(f.manager.begin(f.scope(),[]),/TYPES_EMPTY/);assert.equal(f.calls.length,0);});
test('fresh taken jobs win over open rows, preventing another deposit',()=>{const f=fixture(),row={id:'job1',name:'File Decryption',status:'TAKEN',canComplete:true};f.data.marketData.recentJobs=[row];f.data.marketDataUpdatedAt=10000;const result=f.factory.collect(f.data,['File Decryption'],10000,10000);assert.equal(result.jobs.length,1);assert.equal(result.jobs[0].alreadyTaken,true);assert.equal(result.jobs[0].canComplete,true);assert.equal(result.jobs[0].serverId,null);});
test('a manual refresh identifies held offers without submitting them',async()=>{
 const f=fixture();
 f.data.autoJobsUnconfirmedIds=['job1','absent'];
 await f.manager.begin(f.scope());
 await flush();
 const batch=f.manager.status(f.scope());
 assert.equal(batch.phase,'complete');
 assert.equal(batch.heldCount,1);
 assert.deepEqual(f.calls.map(x=>x.action),['refreshAllMarketsSeq']);
});
test('fresh claim-only jobs bypass stale completion history and minigame locks, but retain selection and expiry rules',()=>{const f=fixture(),row={id:'job1',name:'File Decryption',status:'TAKEN',canComplete:true};f.data.marketData.jobs=[];f.data.marketData.recentJobs=[row];f.data.marketDataUpdatedAt=10000;f.data.autoJobsCompletedResults=[{jobId:'job1',status:'done'}];f.data.autoJobsLockedJobs=[{jobId:'job1',lockExpiresAt:new Date(20000).toISOString()}];assert.equal(f.factory.collect(f.data,['File Decryption'],10000,10000).jobs.length,1);assert.equal(f.factory.collect(f.data,['Data Download'],10000,10000).jobs.length,0);row.isExpired=true;assert.equal(f.factory.collect(f.data,['File Decryption'],10000,10000).jobs.length,0);});
test('stale markets, completed history, locks and disabled types are excluded',()=>{const f=fixture();assert.equal(f.factory.collect(f.data,null,10000,10000).jobs.length,0);f.data.marketDataUpdatedAt=10000;f.data.autoJobsCompletedResults=[{jobId:'job1',status:'done'}];assert.equal(f.factory.collect(f.data,null,10000,10000).jobs.length,0);f.data.autoJobsCompletedResults=[];f.data.autoJobsLockedJobs=[{jobId:'job1',lockExpiresAt:new Date(20000).toISOString()}];assert.equal(f.factory.collect(f.data,null,10000,10000).jobs.length,0);f.data.autoJobsLockedJobs=[];assert.equal(f.factory.collect(f.data,['Data Upload'],10000,10000).jobs.length,0);});
test('account revocation abandons the batch and cannot start a different account task',async()=>{const f=fixture();await f.manager.begin(f.scope());await flush();f.revoke();await f.next();assert.equal(f.manager.status(f.scope()).phase,'cancelled');assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,1);});
test('stop remains pending until the executor actually finishes',async()=>{const f=fixture();await f.manager.begin(f.scope());await flush();await f.manager.stop(f.scope());assert.equal(f.manager.status(f.scope()).phase,'cancelling');assert.equal(f.manager.status(f.scope()).ready,false);await f.next(1000,()=>{f.receipt().execution.finishedAt=f.now();f.data.autoJobsRunning=false;f.queue.active=null;});assert.equal(f.manager.status(f.scope()).phase,'cancelled');assert.equal(f.manager.status(f.scope()).ready,true);});
test('completion never grants a handoff while another queued operation owns the endpoint',async()=>{const f=fixture();await f.manager.begin(f.scope());await flush();await f.next(1000,()=>{f.receipt().execution.finishedAt=f.now();f.data.autoJobsRunning=false;f.queue.active='auto-daily';f.data.autoJobsTracker[0].status='done';});assert.equal(f.manager.status(f.scope()).phase,'complete');assert.equal(f.manager.status(f.scope()).ready,false);});
test('an expired execution lease stays visible without releasing or replaying the active batch',async()=>{
 const f=fixture();await f.manager.begin(f.scope());await flush();
 await f.next(300001,()=>{f.queue.blocked='lease-expired';});
 const expired=f.manager.status(f.scope());
 assert.equal(expired.phase,'running');
 assert.equal(expired.leaseExpired,true);
 assert.equal(expired.ready,false);
 await assert.rejects(f.manager.begin(f.scope()),/RUNNING/);
 assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,1);
 await f.next(1000,()=>{
  f.receipt().execution.finishedAt=f.now();
  f.data.autoJobsRunning=false;
  f.data.autoJobsTracker[0].status='skipped';
  f.queue.active=null;f.queue.blocked=null;
 });
 const complete=f.manager.status(f.scope());
 assert.equal(complete.phase,'complete');
 assert.equal(complete.leaseExpired,false);
 assert.equal(complete.summary.skipped,1);
});
test('a confirmed missing game loadout fails without extra requests, while an unread loadout is inconclusive',async()=>{
 const code=src('auto-job-solver.js');
 const loadout={ownedSoftware:[{id:'incompatible-software'}],equippedSoftware:[]};
 let current=loadout;
 const c=vm.createContext({
  log(){},invalidateLoadoutCache(){},getLoadoutData:async()=>current,
  getServerTypeName:()=> 'synthetic',findHackSoftwareForServerType:()=>[],
  sendCmd:()=>assert.fail('must not send another command for a missing prerequisite')
 });
 vm.runInContext(code.slice(code.indexOf('  async function tryLoadoutSwapForError('),code.indexOf('  function jobLabel(')),c);
 const trySwap=()=>c.tryLoadoutSwapForError('sai-hack-impossible',{serverId:'synthetic'});
 await assert.rejects(trySwap(),{code:'JOB_LOADOUT_UNAVAILABLE'});
 current={equippedSoftware:[]};
 assert.equal(await trySwap(),false);
 current=null;
 assert.equal(await trySwap(),false);
});
test('a confirmed missing game prerequisite excludes repeated nodes and preserves independent alternatives',async()=>{
 const code=src('auto-job-solver.js');
 const part=code.slice(code.indexOf('  async function stepSetEndpoint('),code.indexOf('  async function stepLogin('));
 const node=id=>({id,name:id}),target=node('target');
 const missing=Object.assign(Error('No compatible game software is available.'),{code:'JOB_LOADOUT_UNAVAILABLE'});
 async function run(lastError,includeAlternative=true){
  const paths=[[node('missing'),target],[node('redundant'),node('missing'),target]];
  if(includeAlternative)paths.push([node('alternate'),target]);
  const endpointCalls=[],checks=[];
  const c=vm.createContext({
   state:{},log(){},getServerNameById:id=>id,fetchMapData:async()=>{},
   serverMap:{isReady:()=>true,findAllPaths:()=>paths,findBestReachablePath:()=>paths[0],getServer:()=>null},
   checkPathMaintenance:async()=>({blocked:false}),delay:async()=>{},humanDelay:()=>0,
    _sendSetEndpoint:async id=>{endpointCalls.push(id);const unreachable=id==='target'&&endpointCalls.length===1;return {ok:!unreachable,unreachable};},
   stepLogin:async id=>{checks.push(id);if(id==='missing')throw missing;if(lastError)throw lastError;}
  });
  vm.runInContext(part,c);
  return {result:c.stepSetEndpoint('target'),checks,endpointCalls};
 }
 const available=await run();
 await available.result;
 assert.deepEqual(available.checks,['missing','alternate']);
 assert.deepEqual(available.endpointCalls,['target','missing','alternate','target']);
 const none=await run(null,false);
 await assert.rejects(none.result,{code:'JOB_LOADOUT_UNAVAILABLE'});
 assert.deepEqual(none.checks,['missing']);
 const mixed=await run(Error('Temporary response failure'));
 await assert.rejects(mixed.result,/still unreachable/);
 assert.deepEqual(mixed.checks,['missing','alternate']);
});
test('one locked route node is excluded across alternative paths while an independent route remains usable',async()=>{
 const code=src('auto-job-solver.js'),node=id=>({id,name:id}),target=node('target');
 for(const alt of [false,true]){
  const paths=[[node('locked'),target],[node('locked'),node('next'),target]];
  if(alt)paths.push([node('free'),target]);
  const visits=[],until=new Date(Date.now()+1200000).toISOString();
  const c=vm.createContext({state:{serverLocks:new Map()},getServerNameById:id=>id,log(){},fetchMapData:async()=>{},
   delay:async()=>{},humanDelay:()=>0,checkPathMaintenance:async()=>({blocked:false}),
   serverMap:{isReady:()=>true,findAllPaths:()=>paths,findBestReachablePath:()=>paths[0],getServer:()=>null},
   _sendSetEndpoint:async id=>({ok:id!==target.id||visits.includes('free'),unreachable:id===target.id&&!visits.includes('free')}),
   stepLogin:async id=>{visits.push(id);if(id==='locked')throw Object.assign(Error('minigame-locked'),{lockExpiresAt:until});}});
  vm.runInContext(code.slice(code.indexOf('  async function stepSetEndpoint('),code.indexOf('  async function stepLogin(')),c);
  if(alt)await c.stepSetEndpoint('target');
  else await assert.rejects(c.stepSetEndpoint('target'),e=>e.lockExpiresAt===until&&e.lockServerId==='locked');
  assert.deepEqual(visits,alt?['locked','free']:['locked']);
 }
});
test('retained engines stop on unknown endpoint outcome instead of caching or continuing',async()=>{
 for(const [name,method,end] of [
  ['auto-job-solver.js','stepSetEndpoint','stepLogin'],
  ['auto-valuable-seller.js','setEndpoint','getLoginStatus'],
 ]){
  const code=src(name),start=code.indexOf('  async function '+method+'('),trace=[];
  const context=vm.createContext({state:{_lastEndpointServerId:'old'},log(){},getServerNameById:id=>id,getServerName:id=>id,
   fetchMapData:async()=>{},_sendSetEndpoint:async id=>{trace.push(id);return {ok:false,timeout:true};},
   delay:async()=>assert.fail('no subsequent operation after uncertain endpoint')});
  vm.runInContext(code.slice(start,code.indexOf('  async function '+end+'(',start)),context);
  await assert.rejects(context[method]('fixture-endpoint'),/Endpoint change was not confirmed/);
  assert.deepEqual(trace,['fixture-endpoint']);
  if(method==='stepSetEndpoint')assert.equal(context.state._lastEndpointServerId,null);
 }
});
test('seller loadout confirmation needs the exact hardware and does not repeat writes',async()=>{
 const code=src('auto-valuable-seller.js'),start=code.indexOf('  async function waitForAppliedLoadout('),commands=[];
 const context=vm.createContext({log(){},delay:async()=>{},getLoadoutData:async()=>({
  equippedSoftware:[{id:'fixture-app'}],equippedHardware:{cpu:{id:'wrong-slot-item'}}
 }),sendCmd:cmd=>commands.push(cmd),waitForEvent:async(type,_timeout,predicate)=>{
  assert.equal(type,'COR3_AUTOJOB_LOADOUT');
  assert.equal(predicate({action:'get.options'}),false);
  assert.equal(predicate({action:'equip.software'}),true);
  return {action:'equip.software'};
 }});
 vm.runInContext(code.slice(start,code.indexOf('  async function ensureHackOnlyLoadout',start)),context);
 const cpu={id:'expected-cpu',specs:{}},loadout={ownedSoftware:[{id:'fixture-app'}],equippedHardware:{cpu},equippedSoftware:[]};
 await assert.rejects(context.applyLoadoutChange(loadout,{cpu},['fixture-app']),/Loadout change was not confirmed/);
 assert.deepEqual(commands,['loadout.equip.software']);
});
test('post-minigame login requires an acknowledged success receipt in both retained engines',async()=>{
 for(const name of ['auto-job-solver.js','auto-valuable-seller.js']){
  const code=src(name),start=code.indexOf('  async function confirmLoginReceipt(');
  const end=code.indexOf('  async function ',start+4);
  let response;
  const context=vm.createContext({waitForEvent:async(type,ms,accept)=>{
   assert.equal(type,'COR3_AUTOJOB_SAI_LOGIN_RESULT');assert.equal(ms,10000);
    if(name==='auto-job-solver.js'){
     assert.equal(accept({data:{serverId:'other'}}),false);
     assert.equal(accept({data:{serverId:'target'}}),true);
    }
   if(response===null)throw Error('fixture timeout');return response;
  }});
  vm.runInContext(code.slice(start,end),context);
  for(const unconfirmed of [null,{}, {data:{success:false}}, {data:{success:true},error:{kind:'rejected'}}]){
   response=unconfirmed;await assert.rejects(context.confirmLoginReceipt('target'),/Login outcome was not confirmed/);
  }
  response={data:{success:true}};await context.confirmLoginReceipt('target');
  if(name==='auto-job-solver.js'){
   assert.equal(code.match(/sendCmd\("login\.with-access"/g)?.length,2);
   assert.equal(code.match(/sendCmd\("login\.with-access",[^;]+;\s*await confirmLoginReceipt\(serverId\)/g)?.length,2);
  }else assert.equal(code.match(/await confirmLoginReceipt\(\)/g)?.length,3);
 }
});
test('late tracker persistence is observed before handing the thread back',async()=>{const f=fixture();await f.manager.begin(f.scope());await flush();await f.next(1000,()=>{f.receipt().execution.finishedAt=f.now();f.data.autoJobsRunning=false;f.queue.active=null;});assert.equal(f.manager.status(f.scope()).phase,'finishing');assert.equal(f.manager.status(f.scope()).ready,false);await f.next(500,()=>f.data.autoJobsTracker[0].status='done');assert.equal(f.manager.status(f.scope()).phase,'complete');});
function injectionFixture(){const hooks=new Set(),scripts=[],timers=new Map();let n=0;const w={addEventListener:(_e,f)=>hooks.add(f),removeEventListener:(_e,f)=>hooks.delete(f)};
 const c=vm.createContext({window:w,location:{origin:'https://cor3.gg'},cor3AutomationAllowed:()=>true,chrome:{runtime:{getURL:p=>p}},crypto:{getRandomValues:a=>a.fill(++n)},setTimeout:f=>{const id=++n;timers.set(id,f);return id;},clearTimeout:id=>timers.delete(id),document:{createElement:()=>({dataset:{},remove(){}}),head:{appendChild:s=>scripts.push(s)}}});const code=src('content.js');vm.runInContext('var autoJobSolverInjected=false,autoJobSolverPromise=null;'+code.slice(code.indexOf('  function injectAutoJobSolver()'),code.indexOf('  var autoValuableSellerInjected')),c);return {c,hooks,scripts,timers,ready:ticket=>{for(const f of [...hooks])f({source:w,origin:'https://cor3.gg',data:{type:'COR3_AUTOJOB_ENGINE_READY',ticket}});}};
}
test('executor startup shares a readiness promise and ignores the wrong ticket',async()=>{const f=injectionFixture(),a=f.c.injectAutoJobSolver(),b=f.c.injectAutoJobSolver();assert.equal(a,b);assert.equal(f.scripts.length,1);f.ready('wrong');assert.equal(f.hooks.size,1);f.ready(f.scripts[0].dataset.cor3EngineTicket);await a;assert.equal(f.hooks.size,0);assert.equal(f.timers.size,0);});
test('a failed script load can retry and does not pretend to be ready',async()=>{const f=injectionFixture(),a=f.c.injectAutoJobSolver();f.scripts[0].onerror();await assert.rejects(a,/UNAVAILABLE/);await flush();const b=f.c.injectAutoJobSolver();assert.equal(f.scripts.length,2);f.ready(f.scripts[1].dataset.cor3EngineTicket);await b;});
test('the real engine ignores duplicate starts and can start again after a completed stop',()=>{const code=src('auto-job-solver.js'),listeners=[],state={running:false,abortFlag:false,jobQueue:[{jobId:'existing'}]},starts=[];const w={addEventListener:(_e,f)=>listeners.push(f),postMessage(){}};vm.runInNewContext(code.slice(code.indexOf('  // src/auto-job-solver/index.js'),code.lastIndexOf('})();')),{window:w,masterAllowed:()=>true,state,ready(){},updateTracker(){},location:{origin:'https://cor3.gg'},log(){},processQueue:()=>starts.push(state.runTicket),console:{log(){}}});const send=d=>listeners[0]({source:w,origin:'https://cor3.gg',data:d});send({type:'COR3_AUTOJOB_STOP'});assert.equal(state.jobQueue.length,1);send({type:'COR3_AUTOJOB_START',jobs:[{jobId:'one'}],runTicket:'new'});assert.equal(state.abortFlag,false);assert.deepEqual(starts,['new']);state.running=true;send({type:'COR3_AUTOJOB_START',jobs:[{jobId:'bad'}],runTicket:'duplicate'});assert.equal(state.jobQueue[0].jobId,'one');});
test('floating panel geometry stays within the viewport and clear of its launcher',()=>{const c={};vm.runInNewContext(src('helper-ui-shell.js'),c);for(const width of [320,800,1440])for(const height of [400,800])for(const y of [12,height/2,height-40]){const p=c.Cor3HelperUiFactory.layout({width,height,x:width-20,y});assert.ok(p.left>=8&&p.left+p.width<=width-8);assert.ok(p.top>=8);const h=Math.min(470,p.maxHeight,height-72);assert.ok(p.top+h<=p.y-8||p.top>=p.y+40);}});

test('fresh options timestamps cannot substitute for this document’s completed jobs read',()=>{const f=fixture();f.data.marketDataUpdatedAt=10000;assert.equal(f.factory.collect(f.data,null,10000,10000,'doc').jobs.length,0);f.data.marketReadProofs={home:{status:'ok',at:10000,documentId:'old-doc'}};assert.equal(f.factory.collect(f.data,null,10000,10000,'doc').jobs.length,0);f.data.marketReadProofs.home.documentId='doc';assert.equal(f.factory.collect(f.data,null,10000,10000,'doc').jobs.length,1);});

test('cancel a queued batch while another task keeps its endpoint; no job start is sent',async()=>{const f=fixture();f.queue.active='auto-daily';await f.manager.begin(f.scope());await flush();await f.manager.stop(f.scope());await f.next();assert.equal(f.manager.status(f.scope()).phase,'cancelled');assert.equal(f.manager.status(f.scope()).ready,false);assert.equal(f.queue.active,'auto-daily');assert.deepEqual(f.calls.map(x=>x.action),['refreshAllMarketsSeq','cancelJobBatch']);});
test('cancel during active refresh lets the read finish and suppresses subsequent jobs',async()=>{const f=fixture();f.holdRefresh(true);await f.manager.begin(f.scope());await flush();await f.manager.stop(f.scope());await f.next();assert.equal(f.manager.status(f.scope()).phase,'cancelling');f.receipt().refresh.finishedAt=f.now();await f.next();assert.equal(f.manager.status(f.scope()).phase,'cancelled');assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,0);});
test('binding read failures keep monitoring the same batch and recover the actual result without another start',async()=>{const f=fixture();await f.manager.begin(f.scope());await flush();f.deny(true);await f.next();assert.equal(f.manager.status(f.scope()).phase,'reconnecting');f.receipt().execution.finishedAt=f.now();f.data.autoJobsRunning=false;f.queue.active=null;f.data.autoJobsTracker[0].status='done';f.deny(false);await f.next();assert.equal(f.manager.status(f.scope()).phase,'complete');assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,1);});
test('revocation while queued cancels the request before any account mutation',async()=>{const f=fixture();f.queue.active='auto-send';await f.manager.begin(f.scope());await flush();f.revoke();await f.next();assert.equal(f.manager.status(f.scope()).phase,'cancelled');assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,0);});
test('a completed unrelated market refresh cannot start this queued batch',async()=>{const f=fixture();f.queue.active='auto-daily';await f.manager.begin(f.scope());await flush();f.data._allMarketsRefreshed=f.now()+1;await f.next();assert.equal(f.manager.status(f.scope()).phase,'queued');assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,0);});
test('an active refresh timeout preserves its endpoint and does not start jobs',async()=>{const f=fixture();f.holdRefresh(true);await f.manager.begin(f.scope());await flush();f.queue.active='job-batch-refresh';await f.next(90001);assert.equal(f.manager.status(f.scope()).phase,'blocked');assert.equal(f.queue.active,'job-batch-refresh');assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,0);});
test('a queue invalidated during reconnect is reported unconfirmed instead of replaying or waiting forever',async()=>{const f=fixture();f.queue.active='auto-daily';await f.manager.begin(f.scope());await flush();f.deny(true);await f.next();f.queue.waiting=[];f.queue.active=null;f.deny(false);await f.next();assert.equal(f.manager.status(f.scope()).phase,'blocked');assert.equal(f.manager.status(f.scope()).code,'PAGE_JOB_REFRESH_UNCONFIRMED');assert.equal(f.calls.filter(x=>x.action==='refreshAllMarketsSeq').length,1);assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,0);});

test('a slow engine/cache acknowledgement never abandons its still-owned endpoint',async()=>{const f=fixture();await f.manager.begin(f.scope());await flush();f.data.autoJobsRunning=false;await f.next(31000);assert.equal(f.manager.status(f.scope()).phase,'waiting-ack');await assert.rejects(f.manager.begin(f.scope()),/RUNNING/);f.receipt().execution.acceptedAt=f.now();await f.next(180000);assert.equal(f.manager.status(f.scope()).phase,'running');assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,1);});
test('failed and skipped jobs count as processed, while successful jobs remain separate',async()=>{const f=fixture();f.data.marketData.jobs.push({id:'job2',name:'File Decryption'});await f.manager.begin(f.scope());await flush();await f.next(1000,()=>{f.receipt().execution.finishedAt=f.now();f.data.autoJobsRunning=false;f.queue.active=null;f.data.autoJobsTracker[0].status='failed';f.data.autoJobsTracker[0].error='Game rejected the synthetic file';f.data.autoJobsTracker[1].status='skipped';});const s=f.manager.status(f.scope());assert.equal(s.phase,'complete');assert.equal(s.processed,2);assert.equal(s.done,0);assert.equal(s.summary.failed,1);assert.equal(s.summary.skipped,1);assert.match(s.results[0].error,/synthetic/);});
test('the current ticket tracker is authoritative even while persisted tracker writes lag',async()=>{const f=fixture();await f.manager.begin(f.scope());await flush();f.receipt().execution.tracker=[{jobId:'job1',name:'File Decryption',status:'failed',error:'Bearer fake-secret-token'}];await f.next(1000,()=>{f.receipt().execution.finishedAt=f.now();f.data.autoJobsRunning=false;f.queue.active=null;});const s=f.manager.status(f.scope());assert.equal(s.phase,'complete');assert.equal(s.processed,1);assert.equal(s.summary.failed,1);assert.equal(s.results[0].error,'Bearer [REDACTED]');assert.equal(f.data.autoJobsTracker[0].status,'running');});
test('subscribed status updates continue without panel reads and recompute handoff after other work ends',async()=>{const f=fixture(),events=[];f.manager.subscribe(x=>events.push(x));await f.manager.begin(f.scope());await flush();assert.equal(events.at(-1).batch.phase,'running');await f.next(1000,()=>{f.receipt().execution.finishedAt=f.now();f.data.autoJobsRunning=false;f.data.autoJobsTracker[0].status='done';f.queue.active='auto-send';});assert.equal(events.at(-1).batch.processed,1);assert.equal(events.at(-1).batch.ready,false);const calls=f.calls.length;f.queue.active=null;f.manager.publish();assert.equal(events.at(-1).batch.ready,true);assert.equal(f.calls.length,calls);});

test('fresh-market admission reuses the completed read and sends no refresh command',async()=>{const f=fixture();f.data.marketDataUpdatedAt=f.now();f.data.marketReadProofs={home:{status:'ok',at:f.now(),documentId:'doc'}};await f.manager.beginAfterRefresh(f.scope(),{markets:['home'],after:f.now(),jobIds:['job1']});await flush();assert.deepEqual(f.calls.map(x=>x.action),['startAutoJobs']);assert.equal(f.calls[0].extra.settings.skipFinalRefresh,true);assert.equal(f.calls[0].extra.freshMarketRead.markets[0],'home');assert.equal(f.manager.status(f.scope()).source,'auto-market');f.revoke();await f.next();});
test('fresh-market scope never includes unrelated markets or jobs outside the claimed pool',async()=>{const f=fixture();f.data.marketDataUpdatedAt=f.now();f.data.darkMarketDataUpdatedAt=f.now();f.data.darkMarketData.jobs=[{id:'foreign',name:'File Decryption'}];f.data.marketData.jobs.push({id:'unclaimed',name:'File Decryption'});f.data.marketReadProofs={home:{status:'ok',at:f.now(),documentId:'doc'},dark:{status:'ok',at:f.now(),documentId:'doc'}};await f.manager.beginAfterRefresh(f.scope(),{markets:['home'],after:f.now(),jobIds:['job1']});await flush();assert.deepEqual(Array.from(f.calls[0].extra.jobs,x=>x.jobId),['job1']);f.revoke();await f.next();});
test('stale or foreign-document fresh-market evidence cannot dispatch an executor',async()=>{const f=fixture();await f.manager.beginAfterRefresh(f.scope(),{markets:['home'],after:f.now(),jobIds:['job1']});await flush();assert.equal(f.calls.length,0);assert.equal(f.manager.status(f.scope()).phase,'blocked');});
test('a minigame racing admission refuses before queueing any action',async()=>{const f=fixture();f.busy(true);await assert.rejects(f.manager.beginAfterRefresh(f.scope(),{markets:['home'],after:f.now(),jobIds:['job1']}),/ALREADY_RUNNING/);assert.equal(f.calls.length,0);});

test('a lost read during an accepted batch resumes observation of the same ticket',async()=>{
 const f=fixture();
 await f.manager.begin(f.scope());await flush();
 const ticket=f.receipt().execution.ticket;
 f.timeoutReads(2);
 await f.next();
 assert.equal(f.manager.status(f.scope()).phase,'reconnecting');
 assert.equal(f.sleepers[0].ms,1000);
 await f.next();
 assert.equal(f.sleepers[0].ms,2000);
 await f.next(undefined,()=>{
  f.receipt().execution.finishedAt=f.now();f.data.autoJobsRunning=false;
  f.queue.active=null;f.data.autoJobsTracker[0].status='done';
 });
 assert.equal(f.manager.status(f.scope()).phase,'complete');
 assert.equal(f.receipt().execution.ticket,ticket);
 assert.deepEqual(f.calls.map(x=>x.action),['refreshAllMarketsSeq','startAutoJobs']);
});

test('persistent status failures end as unconfirmed without replaying the execution',async()=>{
 const f=fixture();
 await f.manager.begin(f.scope());await flush();
 f.receipt().execution.acceptedAt=f.now();
 f.timeoutReads(4);
 await f.next();
 for(const delay of [1000,2000,4000]){
  assert.equal(f.sleepers[0].ms,delay);
  await f.next();
 }
 assert.equal(f.manager.status(f.scope()).phase,'blocked');
 assert.equal(f.manager.status(f.scope()).code,'CENTER_STORE_TIMEOUT');
 assert.equal(f.manager.status(f.scope()).executorActive,true);
 f.queue.running={id:'different-ticket'};
 assert.equal(f.manager.status(f.scope()).executorActive,undefined);
 assert.equal(f.sleepers.length,0);
 assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,1);
});

test('accepted same-page tracker avoids repeated storage reads while the executor owns its ticket',async()=>{
 const f=fixture({canObserve:true});
 await f.manager.begin(f.scope());await flush();
 const execution=f.receipt().execution;
 execution.acceptedAt=f.now();
 execution.tracker=structuredClone(f.data.autoJobsTracker);
 const startingReads=f.reads.length;
 for(let i=0;i<12;i++)await f.next(1000);
 assert.equal(f.reads.length,startingReads);
 assert.equal(f.manager.status(f.scope()).phase,'running');
 assert.equal(f.manager.status(f.scope()).results[0].status,'running');
 await f.next(1000,()=>{
  execution.finishedAt=f.now();execution.tracker[0].status='done';
  f.data.autoJobsRunning=false;f.queue.active=null;
 });
 assert.equal(f.reads.length,startingReads+1);
 assert.equal(f.manager.status(f.scope()).phase,'complete');
});

test('old local progress cannot hide revalidation when page permission is lost',async()=>{
 const f=fixture({canObserve:true});
 await f.manager.begin(f.scope());await flush();
 const execution=f.receipt().execution;
 execution.acceptedAt=f.now();execution.tracker=structuredClone(f.data.autoJobsTracker);
 f.revoke();
 await f.next(1000);
 assert.equal(f.manager.status(f.scope()).phase,'cancelled');
 assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,1);
});

test('execution monitoring reads only progress keys after the one-time market selection',async()=>{const f=fixture();await f.manager.begin(f.scope());await flush();const before=f.reads.length;for(let i=0;i<3;i++)await f.next(1000);const monitored=f.reads.slice(before);assert.ok(monitored.length>=3);assert.ok(monitored.every(keys=>!keys.includes('marketData')&&!keys.includes('darkMarketData')&&!keys.includes('autoJobsCompletedResults')));assert.ok(monitored.every(keys=>keys.length===1&&keys.includes('autoJobsRunning')));f.revoke();await f.next();});

test('seller cancellation does not admit another run before the prior continuation settles',async()=>{
 const code=src('auto-valuable-seller.js'),start=code.indexOf('  // src/auto-valuable-seller/index.js');
 const events=[],calls=[],window={addEventListener:(_,fn)=>events.push(fn)};let release;
 const context=vm.createContext({window,location:{origin:'https://fixture.invalid'},log(){},running:false,masterAllowed:()=>true,setMode(){}});
 Object.assign(context,{setRunning(value){context.running=value;},signalDone(){context.running=false;},
   runSearch:()=>{calls.push('one');return new Promise(r=>release=r);},
   runSeller:async()=>{calls.push('two');}});
 vm.runInContext(code.slice(start,code.lastIndexOf('})();')),context);
 const emit=(type,origin='https://fixture.invalid')=>events[0]({source:window,origin,data:{type,selectedDownloads:['fixture-item']}});
 emit('COR3_VALUABLE_START_SEARCH','https://other.invalid');assert.deepEqual(calls,[]);
 emit('COR3_VALUABLE_START_SEARCH');emit('COR3_VALUABLE_STOP');emit('COR3_VALUABLE_START_SELLER');
 assert.deepEqual(calls,['one']);
 release();await flush();emit('COR3_VALUABLE_START_SELLER');
 assert.deepEqual(calls,['one','two']);await flush();
});
test('retained seller deduplicates user-selected inventory and stops on an unconfirmed sale',async()=>{
 const code=src('auto-valuable-seller.js'),trace=[];
 const slice=(start,end)=>code.slice(code.indexOf(start),code.indexOf(end,code.indexOf(start)));
 const context=vm.createContext({Set,isAborted:()=>false,log(){},delay:async()=>{},humanDelay:()=>0,
   waitForEvent:()=>{trace.push('listening');return Promise.reject(Error('fixture timeout'));},
   sendCmd:(_,data)=>trace.push(data.items[0].itemId)});
 vm.runInContext(slice('  function selectedSaleItems','  async function runSeller')+slice('  async function sellItems','  // src/auto-valuable-seller/maintenance.js'),context);
 const items=context.selectedSaleItems([
  {id:'chosen'},{fileId:'chosen'},{id:'unticked'},{id:'next'}
 ],new Set(['chosen','next']));
 assert.deepEqual(Array.from(items,item=>item.itemId),['chosen','next']);
 await assert.rejects(context.sellItems('fixture-market',items),/Sale outcome unconfirmed/);
 assert.deepEqual(trace,['listening','chosen']);
});
test('retained job observers ignore foreign messages and are removed on early exits',async()=>{
 const code=src('auto-job-solver.js'),start=code.indexOf('  async function stepTakeJob'),end=code.indexOf('  async function stepDiscoverDownloadFolder',start);
 const listeners=new Set(),window={addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn)};
 const foreign={source:window,origin:'https://foreign.invalid',data:{type:'COR3_AUTOJOB_PROFILE_CREDITS',data:{amount:999}}};
 let phase='command',takeCommands=0;
 const context=vm.createContext({window,location:{origin:'https://fixture.invalid'},state:{},masterAllowed:()=>true,
  jobLabel:()=>'',getMarketNameById:()=>phase==='endpoint'?'D4RK':'CORE',DARK_MARKET_SERVER_ID:'fixture-endpoint',
  stepSetEndpoint:async()=>{assert.equal(listeners.size,0);throw Error('fixture endpoint');},
  sendCmd:command=>{if(phase==='command')throw Error('fixture command');if(command==='job.take')takeCommands++;},
  log(){},humanDelay:()=>0,delay:async()=>{throw Error('fixture revoked');},
  waitForEvent:async()=>{for(const listener of listeners)listener(foreign);return {};}});
 vm.runInContext(code.slice(start,end),context);
 await assert.rejects(context.stepTakeJob({}),/fixture command/);assert.equal(listeners.size,0);
 phase='delay';
 const taken={jobId:'retry-fixture'};
 await assert.rejects(context.stepTakeJob(taken),/fixture revoked/);
 await context.stepTakeJob(taken);
 assert.equal(takeCommands,1);
 assert.equal(listeners.size,0);
 phase='endpoint';await assert.rejects(context.stepCompleteJob({}),/fixture endpoint/);assert.equal(listeners.size,0);
 phase='command';await assert.rejects(context.stepCompleteJob({}),/fixture command/);assert.equal(listeners.size,0);
 phase='success';assert.equal((await context.stepCompleteJob({rewardCredits:10})).credits,10);assert.equal(listeners.size,0);
});
test('job admission never replaces authoritative file metadata with an unsolicited update',async()=>{
 const code=src('auto-job-solver.js'),start=code.indexOf('  async function stepTakeJob'),listeners=new Set();
 const origin='https://fixture.invalid',window={addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn)};
 let incoming;
 const context=vm.createContext({window,location:{origin},state:{},masterAllowed:()=>true,jobLabel:()=>'',log(){},
  humanDelay:()=>0,delay:async()=>{},sendCmd(){},safeTimeout:fn=>fn(),safeClearTimeout(){},
  waitForEvent:async()=>{for(const listener of listeners) listener({source:window,origin,data:{type:'COR3_AUTOJOB_DESKTOP_FILE',data:{file:incoming}}});return {};}});
 vm.runInContext(code.slice(start,code.indexOf('  async function stepCompleteJob',start)),context);
 const known={id:'known',name:'known.file'};
 for(const [file,expected] of [[{id:'alien',jobId:'other'},known],[{id:'unidentified'},known],[{id:'fresh',jobId:'scope'},known]]){
  incoming=file;const job={jobId:'scope',fileInfo:known};await context.stepTakeJob(job);
  assert.equal(job.fileInfo,expected);assert.equal(listeners.size,0);
 }
 const job={jobId:'scope'};await context.stepTakeJob(job);assert.equal(job.fileInfo.id,'fresh');
});
test('a timed out or partial final refresh is never reported as completed',async()=>{
 const code=src('auto-job-solver.js'),start=code.indexOf('      if (!state.abortFlag && !state.solverSettings.skipFinalRefresh)');
 const end=code.indexOf('    } catch (queueErr)',start),helper=code.slice(code.indexOf('  async function refreshJobMarkets'),code.indexOf('  async function processQueue'));
 for(const status of ['timeout','partial','cancelled','ok']){
  const trace=[],state={abortFlag:false,solverSettings:{}},pending=[];
  const context=vm.createContext({state,delay:async()=>{},masterAllowed:()=>true,location:{origin:'https://fixture.invalid'},
   window:{postMessage:()=>trace.push('published')},log:(line,level)=>trace.push([line,level]),
   waitForEvent:(type,ms)=>{assert.equal(type,'COR3_ALL_MARKETS_REFRESHED');assert.equal(ms,30000);trace.push('listening');return new Promise((resolve,reject)=>pending.push({resolve,reject}));}});
  const work=vm.runInContext(helper+';(async()=>{'+code.slice(start,end)+'})()',context);
  await flush();assert.deepEqual(trace.slice(-2),['listening','published']);
  if(status==='timeout')pending[0].reject(Error('fixture deadline'));else pending[0].resolve({status});
  await work;
  assert.deepEqual(trace.at(-1),status==='ok'?['Market refresh complete.',undefined]:['Final market refresh was not confirmed.','warn']);
 }
});

test('the retained maintenance status clears on rejection without announcing success',async()=>{
 const code=src('auto-valuable-seller.js'),start=code.indexOf('  // src/auto-valuable-seller/index.js');
 const callbacks=[],messages=[],origin='https://fixture.invalid';
 const window={addEventListener:(_,fn)=>callbacks.push(fn),postMessage:(data,target)=>messages.push({data,target})};
 let finish, starts=0, clearCount=0;
 const context=vm.createContext({window,location:{origin},log(){},running:false,_forceMaintenanceRunning:false,
   masterAllowed:()=>true,setRunning:value=>{context.running=value;},setForceMaintenanceRunning:value=>{context._forceMaintenanceRunning=value;clearCount++;},
   forceMaintenanceBatch:()=>{starts++;context.running=true;context._forceMaintenanceRunning=true;return new Promise((_,reject)=>finish=reject);}});
 vm.runInContext(code.slice(start,code.lastIndexOf('})();')),context);
 const emit=()=>callbacks[0]({source:window,origin,data:{type:'COR3_VALUABLE_FORCE_MAINTENANCE_BATCH',servers:[{id:'fixture'}]}});
 emit();emit();assert.equal(starts,1);
 finish(Error('synthetic rejection'));await flush();
 assert.equal(context.running,false);assert.equal(context._forceMaintenanceRunning,false);assert.equal(clearCount,1);
 assert.equal(messages.length,1);assert.equal(messages[0].data.success,false);
 assert.equal(messages[0].target,origin);
});

test('legacy maintenance notices need evidence for the specific selected target in the normal final map read',async()=>{
 const code=src('auto-valuable-seller.js');
 const start=code.indexOf('  // src/auto-valuable-seller/maintenance.js');
 const end=code.indexOf('  // src/auto-valuable-seller/search-mode.js',start);
 assert.ok(start>=0&&end>start);
 const until='2030-04-19T13:00:00.000Z';
 for(const [map,verified] of [
  [{other:{maintenanceEndsAt:until}},false],
  [{selected:{maintenanceEndsAt:'2020-04-19T13:00:00.000Z'}},false],
  [{selected:{maintenanceEndsAt:until}},true],
 ]){
  const listeners=new Set(),reported=[],commands=[],origin='https://fixture.invalid';
  const browser={addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn),
   postMessage:message=>reported.push(message)};
  let confirmations=0;
  const context={window:browser,location:{origin},running:false,_forceMaintenanceRunning:false,isAborted:()=>!context.running,
   setRunning:value=>{context.running=value;},setForceMaintenanceRunning:value=>{context._forceMaintenanceRunning=value;},
   getServerPathLength:()=>0,ensureSearchOnlyLoadout:async()=>1,delay:async()=>{},log(){},
   setTimeout,clearTimeout,Date:{parse:Date.parse,now:()=>Date.parse('2029-04-19T12:00:00.000Z')},
   sendCmd:action=>{commands.push(action);queueMicrotask(()=>{
    for(const handle of listeners) handle({ source:browser,origin,data:{type:'COR3_WS_MAINTENANCE_STARTED'} });
   });}};
  vm.runInNewContext(code.slice(start,end),context);
  context.fetchMaintenanceData=async()=>{confirmations++;return map;};
  const outcome=await context.forceMaintenanceBatch([{id:'selected',name:'Fixture'}]);
  assert.equal(outcome,verified);
  assert.equal(confirmations,1);
  assert.deepEqual(commands,['file.search-valuable']);
  assert.equal(listeners.size,0);
  const saved=reported.filter(message=>message.type==='COR3_VALUABLE_FORCE_MAINT_SERVER_DONE');
  assert.equal(saved.length,Number(verified));
  if(verified)assert.equal(saved[0].maintenanceEndsAt,until);
 }
});

test('expired batch persists its uncertain job before stopping the exact executor once', async () => {
 const code=src('content.js');
 const scope={accountId:'FREEL_FF000009-0009',documentId:'doc'};
 let current=scope, timed=true, afterSave, now=120000;
 const task={id:'market-ticket',valid:()=>true};
 const execution={ticket:task.id,dispatchedAt:10000,tracker:[{jobId:'uncertain',status:'running'}],lastStartedJobId:'uncertain'};
 const queue={lease:{id:task.id,expired:true},blocked:'lease-expired'};
 const writes=[],sent=[];
 const c=vm.createContext({
  autoJobTask:task,activeJobRun:{scope,execution},Date:{now:()=>now},
  networkScope:()=>current,network:()=>({snapshot:()=>queue}),timedActivityRunning:()=>timed,
  sameRecoveryScope:(a,b)=>a?.accountId===b?.accountId&&a?.documentId===b?.documentId,
  Cor3CenterStore:{get:async()=>({autoJobsUnconfirmedIds:['previous']}),set:async data=>{writes.push(structuredClone(data));afterSave?.();}},
  window:{postMessage(data){sent.push(structuredClone(data));}},location:{origin:'https://cor3.gg'},runtimeLog:{log(){}},
 });
 vm.runInContext(code.slice(code.indexOf('  async function recoverExpiredJobBatch('),code.indexOf('  globalThis.Cor3PageBusy')),c);
 await c.recoverExpiredJobBatch();
 assert.deepEqual(writes,[]);
 timed=false;
 execution.lastProgressAt=now-1000;
 await c.recoverExpiredJobBatch();
 assert.deepEqual(writes,[]);
 now+=60000;
 afterSave=()=>{current={...scope,documentId:'new-doc'};};
 await c.recoverExpiredJobBatch();
 assert.deepEqual(sent,[]);
 current=scope;
 afterSave=()=>{execution.lastTrackerAt=now;};
 await c.recoverExpiredJobBatch();
 assert.deepEqual(sent,[]);
 now+=60000;
 afterSave=()=>{execution.lastStartedJobId='advanced-during-save';};
 await c.recoverExpiredJobBatch();
 assert.deepEqual(sent,[]);
 afterSave=null;
 await c.recoverExpiredJobBatch();
 await c.recoverExpiredJobBatch();
 assert.deepEqual(writes.at(-1).autoJobsUnconfirmedIds,['previous','advanced-during-save']);
 assert.ok(Number.isFinite(writes.at(-1).autoJobsUnconfirmedAt));
 assert.deepEqual(sent,[{type:'COR3_AUTOJOB_STOP',runTicket:'market-ticket',recovery:true}]);
});
test('a cached success for the same job cannot complete a new execution without its own tracker',async()=>{
 const f=fixture();
 await f.manager.begin(f.scope());
 await flush();
 await f.next(1000,()=>{
  const execution=f.receipt().execution;
  delete execution.tracker;
  execution.finishedAt=f.now();
  f.data.autoJobsRunning=false;
  f.data.autoJobsTracker[0].status='done';
  f.queue.active=null;
 });
 await f.next(5001);
 const result=f.manager.status(f.scope());
 assert.equal(result.phase,'unconfirmed');
 assert.equal(result.done,0);
});
test('a stopped batch reports the unconfirmed result only after its exact executor exits',async()=>{
 const f=fixture();
 await f.manager.begin(f.scope());await flush();
 await f.next(300001,()=>{f.receipt().execution.recoveryRequested=true;f.queue.blocked='lease-expired';});
 assert.equal(f.manager.status(f.scope()).phase,'running');
 await f.next(1000,()=>{
  f.receipt().execution.finishedAt=f.now();
  f.data.autoJobsRunning=false;f.queue.active=null;f.queue.blocked=null;
 });
 await f.next(5001);
 const result=f.manager.status(f.scope());
 assert.equal(result.phase,'unconfirmed');
 assert.equal(result.recoveryStopped,true);
 assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,1);
});
test('uncertain job IDs are held through subsequent market rounds until a verified claim-only entry',()=>{
 const f=fixture();
 f.data.marketDataUpdatedAt=10000;
 f.data.autoJobsUnconfirmedIds=['job1'];
 f.data.marketData.jobs.push({id:'job2',name:'File Decryption'});
 const collect=()=>Array.from(f.factory.collect(f.data,null,10000,10000).jobs,r=>r.jobId);
 assert.deepEqual(collect(),['job2']);
 f.data.marketData.recentJobs=[{id:'job1',name:'File Decryption',status:'TAKEN',canComplete:true}];
 assert.deepEqual(collect(),['job1','job2']);
});
test('executor rejects a stop for a different ticket and stops issuing commands after its own request',()=>{
 const code=src('auto-job-solver.js'),handlers=[],commands=[],state={running:true,runTicket:'active',abortFlag:false};
 const w={addEventListener:(_event,handler)=>handlers.push(handler),postMessage(){}};
 const c=vm.createContext({
  window:w,state,location:{origin:'https://cor3.gg'},masterAllowed:()=>true,ready(){},log(){},
  createSendCmd:()=>cmd=>commands.push(cmd),console:{log(){}},
 });
 vm.runInContext(code.slice(code.indexOf('  var postJobCommand'),code.indexOf('  var delay =')),c);
 vm.runInContext(code.slice(code.indexOf('  // src/auto-job-solver/index.js'),code.lastIndexOf('})();')),c);
 const stop=runTicket=>handlers[0]({source:w,origin:'https://cor3.gg',data:{type:'COR3_AUTOJOB_STOP',runTicket,recovery:true}});
 stop('obsolete');c.sendCmd('ordinary-game-command');
 stop('active');assert.throws(()=>c.sendCmd('late-command'),/Aborted/);
 assert.deepEqual(commands,['ordinary-game-command']);
 assert.equal(state.abortFlag,true);
});

test('hidden page timer throttling cannot stretch the 30 second dialog grace into 100 timer wakeups',async()=>{
 const code=src('auto-job-solver.js');
 let now=0,timers=[];
 const c=vm.createContext({Date:{now:()=>now},Cor3PageLifetime:{timedWindows:()=>[{}]},safeTimeout:fn=>timers.push(fn),safeClearTimeout(){}});
 vm.runInContext(code.slice(code.indexOf('  function isHackMinigameOpen('),code.indexOf('  function formatMinigameLockError(')),c);
 const wait=c.waitForHackMinigameClose(30000);
 now=61000;timers.shift()();
 assert.equal(timers.length,0);
 assert.equal(await wait,false);
});

test('closing the timed window wakes a throttled job and disposes the scoped observer and timer',async()=>{
 const code=src('auto-job-solver.js');
 const node={isConnected:true,parentNode:{}};
 let notify,removed=0,clear=0;
 const c=vm.createContext({Cor3PageLifetime:{timedWindows:()=>node.isConnected?[node]:[]},
  MutationObserver:class{constructor(cb){notify=cb}observe(){}disconnect(){removed++}},
  safeTimeout:()=>17,safeClearTimeout:id=>{assert.equal(id,17);clear++}});
 vm.runInContext(code.slice(code.indexOf('  function isHackMinigameOpen('),code.indexOf('  function formatMinigameLockError(')),c);
 const wait=c.waitForHackMinigameClose(30000);
 notify();assert.equal(removed,0);
 node.isConnected=false;notify();assert.equal(await wait,true);
 assert.equal(removed,1);assert.equal(clear,1);
});


test('a terminal receipt overrides stale offers and duplicate accepted rows, including malformed or foreign rows',()=>{
 const f=fixture(),m=f.data.marketData;f.data.marketDataUpdatedAt=10000;
 const row=id=>({id,name:'File Decryption'});
 m.jobs=[row('expired'),row('failed'),row('valid'),{...row('other'),marketId:'another'},null,{...row('already'),status:'TAKEN'}];
 m.recentJobs=[{...row('expired'),status:'EXPIRED'},{...row('failed'),status:'TAKEN'},{...row('failed'),status:'FAILED'}];
 const result=f.factory.collect(f.data,undefined,10000,10000);
 assert.deepEqual(Array.from(result.jobs,j=>[j.jobId,j.alreadyTaken]),[['valid',false],['already',true]]);
});
test('a claim-only admission cannot change into a new take between reads',async()=>{
 const f=fixture();
 f.data.marketDataUpdatedAt=10000;f.data.marketReadProofs={home:{documentId:'doc',status:'ok',at:10000}};
 await f.manager.beginAfterRefresh(f.scope(),{after:10000,markets:['home'],jobIds:['job1'],claimOnlyIds:['job1']});
 await flush();assert.equal(f.calls.length,0);
});

test('toolbar and legacy worker load the shared market selector before use and match the batch collector',()=>{
 for(const [file,entry] of [['popup.html','src="popup.js"'],['center-worker.js',"'background.js'"]]){
  const body=src(file);assert.ok(body.includes('job-batch.js')&&body.indexOf('job-batch.js')<body.indexOf(entry));
 }
 const f=fixture(),m=f.data.marketData,worker=src('background.js'),popup=src('popup.js');
 const c=vm.createContext({ServerMap:class{isReady(){return false}},FALLBACK_SERVER_PRIORITY:[],FALLBACK_PATH_MAP:{},MARKET_IDS:{home:'home-id'}});
 vm.runInContext(src('job-batch.js'),c);
 vm.runInContext(worker.slice(worker.indexOf('  var SUPPORTED_JOB_TYPES_BG'),worker.indexOf('  var _scheduleAutoFinishDebounceTimer')),c);
 vm.runInContext(popup.slice(popup.indexOf('  function marketJobRows('),popup.indexOf('  function marketJobTable(')),c);
 const row=(id,status)=>({id,status,name:'File Decryption'});
 m.jobs=[row('x'),row('taken'),row('fresh')];
 m.recentJobs=[row('x','FAILED'),row('taken','TAKEN')];const original=JSON.stringify(m);
 f.data.marketDataUpdatedAt=10000;
 const summary=jobs=>Array.from(jobs,j=>[j.jobId,j.alreadyTaken]);
 const expected=[['taken',true],['fresh',false]];
 assert.deepEqual(Array.from(c.marketJobRows(m).current,x=>[x.job.id,x.status==='taken']),expected);
 assert.deepEqual(summary(c.collectJobsBg(m)),expected);
 assert.deepEqual(summary(f.factory.collect(f.data,undefined,10000,10000).jobs),expected);
 assert.equal(JSON.stringify(m),original);
});
test('missing task details retry the scoped read once, never the take, and yield to the next job',async()=>{
 const code=src('auto-job-solver.js'),origin='https://fixture.invalid';
 const run=async(mode)=>{
  const sent=[],items=[{type:'AddIps',details:{ips:['fixture-value']}}],state={};
  const job={jobId:'one',marketId:'market',type:'IP Injection',conditions:[{type:'AddIps'}]};
  const w={addEventListener(){},removeEventListener(){},__cor3MasterGate:{snapshot:()=>({generation:1})},Cor3LoadoutAlgorithms:{conditionItems:row=>row.conditions.items}};
  let reads=0;
  const c=vm.createContext({window:w,state,location:{origin},masterAllowed:()=>true,jobLabel:()=>'',log(){},
   delay:async()=>{},humanDelay:()=>0,getMarketNameById:()=> 'SOYUZ',sendCmd:cmd=>sent.push(cmd),
   waitForEvent:async(type,ms,match)=>{
    if(type==='COR3_AUTOJOB_JOB_TAKEN')return {};
    assert.equal(type,'COR3_WS_SOYUZ_MARKET');reads++;
    assert.equal(sent.filter(x=>x==='get.jobs').length,reads-1);
    const row={id:'one',status:'TAKEN',conditions:{items}},at=Date.now();
    const reply={market:{market:{id:'market'},recentJobs:[row],relayJobsReadId:at},jobsReadId:at};
    assert.equal(match({...reply,jobsReadId:0}),false);
    assert.equal(match({...reply,market:{...reply.market,market:{id:'foreign'}}}),false);
    assert.equal(match(reply),true);
    if(mode==='cancel')state.abortFlag=true;
    if(mode==='missing'||reads===1)throw Error('timeout');
    return reply;
   }});
  vm.runInContext(code.slice(code.indexOf('  async function stepTakeJob('),code.indexOf('  async function stepCompleteJob(')),c);
  if(mode==='ok'){await c.stepTakeJob(job);assert.equal(job.conditions,items);}
  else await assert.rejects(c.stepTakeJob(job),mode==='cancel'?/Aborted/:/JOB_DETAILS_UNCONFIRMED/);
  assert.equal(job.takeConfirmed,true);
  assert.deepEqual(sent,mode==='cancel'?['job.take','get.jobs']:['job.take','get.jobs','get.jobs']);
 };
 for(const mode of ['ok','missing','cancel'])await run(mode);
});
test('only a confirmed unsupported single format skips admission, ambiguous offers and incomplete reads still run',async()=>{
 const code=src('auto-job-solver.js'),state={},w={};
 let loadout={ownedSoftware:[{specs:[{type:'DECRYPT',fileTypes:['.ab52p']}]}],equippedSoftware:[]},reads=0;
 const c=vm.createContext({window:w,state,getLoadoutData:async(force,ms)=>{assert.ok(force&&ms<=5000);reads++;return loadout;}});
 vm.runInContext(src('loadout-algorithms.js'),c);
 w.Cor3LoadoutAlgorithms??=c.Cor3LoadoutAlgorithms;
 vm.runInContext(code.slice(code.indexOf('  function findDecryptSoftwareForFileType'),code.indexOf('  function findBestSoftwareForAbility'))+
  code.slice(code.indexOf('  function completeSoftwareList'),code.indexOf('  async function ensureDecryptOnlyLoadout')),c);
 const run=(exts,more={})=>c.checkOfferedFormat({conditions:[{type:'DecryptFile',details:{extensions:exts.map(ext=>({ext}))}}],...more});
 await run(['.xvct','.ab52p']);await run(['.xvct'],{alreadyTaken:true});assert.equal(reads,0);
 await assert.rejects(run(['.xvct']),/JOB_FORMAT_UNSUPPORTED: .xvct/);
 await run(['.ab52p']);loadout={ownedSoftware:[]};await run(['.xvct']);
 assert.equal(reads,3);
});

test('nonblocking task notices continue through the real loop without admitting unsupported offers or waiting for a prompt',async()=>{
 const code=src('auto-job-solver.js'),start=code.indexOf('      const internalRetries = new Set();'),end=code.indexOf('      var doneCount =',start);
 assert.ok(start>0&&end>start);
 const queue=['File Decryption','Data Upload','IP Injection','File Elimination','IP Injection'].map((name,i)=>({type:name,name,jobId:String(i),status:'pending'}));
 const admitted=[],state={jobQueue:queue};
 const missing=async()=>{throw Object.assign(Error('missing'),{code:'JOB_LOADOUT_UNAVAILABLE'});};
 const c=vm.createContext({state,log(){},sendCmd(){},updateTracker(){},saveCompletedResultsIncremental(){},humanDelay:()=>0,
  delay:async ms=>assert.ok(ms<5000),friendlyError:e=>e,isJobBugged:()=>false,
  checkOfferedFormat:missing,ensureLoadoutForJob:async j=>{if(j.type==='Data Upload')await missing();},
  solveJob:async j=>{
   admitted.push(j.jobId);
   if(j.jobId==='2')throw Object.assign(Error('JOB_DETAILS_UNCONFIRMED'),{code:'JOB_DETAILS_UNCONFIRMED'});
   return {credits:1,reputation:1,renown:1};
  }});
 await vm.runInContext('(async()=>{'+code.slice(start,end)+'})()',c);
 assert.deepEqual(admitted,['2','3','4']);
 assert.deepEqual(queue.map(j=>j.status),['skipped','skipped','skipped','done','done']);
 assert.equal(state._currentJobRef,null);
 assert.ok(!state.abortFlag);
});
test('manual refresh reports jobs on cooldown and earliest unlock without starting a batch',async()=>{
 const f=fixture(),until=f.now()+1200000;
 f.data.marketData.jobs.push(...['two','three'].map(id=>({id,name:'Data Download',serverId:'alpha'})));
 f.data.autoJobsLockedJobs=[
  {serverOnly:true,lockServerId:'alpha',lockExpiresAt:new Date(until).toISOString()},
  {jobId:'job1',lockExpiresAt:new Date(until+5000).toISOString()}];
 await f.manager.begin(f.scope());await flush();
 const state=f.manager.status(f.scope());
 assert.equal(state.lockedCount,3);assert.equal(state.unlockAt,until);
 assert.equal(state.phase,'complete');assert.equal(state.total,0);
 assert.deepEqual(f.calls.map(x=>x.action),['refreshAllMarketsSeq']);
});
test('a game lock or missing result defers untouched siblings before any deposit',async()=>{
 for(const mode of ['locked','uncertain']){
 const code=src('auto-job-solver.js'),until=new Date(Date.now()+1200000).toISOString();
 const queue=['alpha','alpha','beta'].map((serverId,i)=>({serverId,jobId:'job'+i,name:'Data Download',type:'Data Download',status:'pending'}));
 const state={jobQueue:queue,serverLocks:new Map(),unconfirmedNodes:new Set()},taken=[];
 const c=vm.createContext({state,log(){},sendCmd(){},updateTracker(){},saveCompletedResultsIncremental(){},humanDelay:()=>0,
  delay:async()=>{},friendlyError:x=>x,isJobBugged:()=>false,ensureLoadoutForJob:async()=>{},waitForMinigameWindow:async()=>null,
  solveJob:async job=>{
   taken.push(job.jobId);job.takeConfirmed=true;
    if(mode==='uncertain'&&job.serverId==='alpha'){
     state.unconfirmedNodes.add('alpha');
     throw Object.assign(Error('Minigame result not confirmed'),{code:'JOB_CHALLENGE_UNCONFIRMED'});
    }
   if(job.serverId==='alpha')throw Object.assign(Error('minigame-locked'),{lockExpiresAt:until,lockServerId:'alpha'});
   return {credits:1,reputation:1,renown:1};
  }});
 await vm.runInContext('(async()=>{'+code.slice(code.indexOf('      const internalRetries = new Set();'),code.indexOf('      var doneCount ='))+'})()',c);
 assert.deepEqual(taken,['job0','job2']);
 assert.deepEqual(queue.map(j=>j.status),['skipped','skipped','done']);
 if(mode==='locked'){assert.equal(queue[1].lockBeforeTake,true);assert.equal(queue[1].lockExpiresAt,until);}
 else {assert.equal(queue[1].error,'Minigame result not confirmed');assert.equal(queue[1].lockExpiresAt,undefined);}
 assert.equal(queue[1].executionStartedAt,undefined);
 }
});
test('late exact terminal tracker corrects an uncertain batch without replay',async()=>{
 const f=fixture();
 await f.manager.begin(f.scope());await flush();
 await f.next(1000,()=>{f.receipt().execution.finishedAt=f.now();f.data.autoJobsRunning=false;f.queue.active=null;});
 await f.next(5001);
 const status=(rows,at=f.now())=>f.manager.status(f.scope(),rows,at);
 const rows=[{jobId:'job1',name:'File Decryption',status:'done'}];
 assert.deepEqual(Array.from(status().dispatchedIds),['job1']);
 assert.equal(status(rows,1).phase,'unconfirmed');
 assert.equal(status([{...rows[0],jobId:'other'}]).phase,'unconfirmed');
 assert.equal(status([...rows,...rows]).phase,'unconfirmed');
 assert.equal(status(rows).phase,'complete');
 assert.equal(status().summary.done,1);
 assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,1);
});

test('a verified game stat deficit skips before changing equipment, incomplete evidence stays inconclusive',async()=>{
 const code=src('auto-job-solver.js');
 for(const mode of ['deficit','existing','incomplete','wrong-target','unknown-power','enough','claim']){
  const changes=[];
  const reply={activeAccesses:mode==='existing'?[{}]:[],serverId:mode==='wrong-target'?'other':'target',serverDefenceRate:24};
  const plan={software:{id:'tool',name:'tool'},softwareId:'tool',hardware:{},power:mode==='unknown-power'?0:mode==='enough'?24:19,sufficient:mode==='enough'};
  const c=vm.createContext({
   state:{},log(){},getServerTypeName:()=> 'synthetic',sendCmd(){},waitForEvent:async()=>({data:reply}),
   invalidateLoadoutCache(){},getLoadoutData:async()=>({ownedSoftware:[plan.software],equippedSoftware:[]}),
   findHackSoftwareForServerType:()=>[plan.software],findBestSoftwareForAbility:()=>plan,hardwareLabel:()=>'',sameHardware:()=>true,
   window:{Cor3LoadoutAlgorithms:{abilityList:()=>mode==='incomplete'?[]:[{}]}},applyLoadoutChange:async()=>changes.push(1)
  });
  vm.runInContext(code.slice(code.indexOf('  async function ensureLoadoutForJob('),code.indexOf('  function missingFormat(')),c);
  const result=c.ensureLoadoutForJob({serverId:'target',canComplete:mode==='claim'});
  if(mode==='deficit')await assert.rejects(result,{code:'JOB_LOADOUT_UNAVAILABLE',message:'JOB_POWER_INSUFFICIENT: 19/24'});
  else await result;
  if(['deficit','existing','claim'].includes(mode))assert.equal(changes.length,0,mode);
  if(mode==='enough')assert.equal(changes.length,1);
 }
});
test('game stat refusal stops on unchanged equipment, even if a swap reports success twice',async()=>{
 const code=src('auto-job-solver.js');
 for(const swap of [false,true]){
  let starts=0,swaps=0;
  const c=vm.createContext({
   state:{},log(){},getServerNameById:()=> 'synthetic',delay:async()=>{},humanDelay:()=>0,
   ensureDecryptSolverEnabled(){},ensureIceWallSolverEnabled(){},ensureSimpleDecryptSolverEnabled(){},
   friendlyError:x=>x,waitForEvent:async()=>({data:{activeAccesses:[],serverDefenceRate:24}}),
   sendCmd:cmd=>{if(cmd==='hack.start')starts++;},safeTimeout(){return 1;},safeClearTimeout(){},
   masterAllowed:()=>true,location:{origin:"https://cor3.gg"},window:{addEventListener(_,fn){fn({source:this,origin:"https://cor3.gg",data:{type:'COR3_AUTOJOB_SAI_HACK_START',error:{message:'sai-hack-impossible'}}});},removeEventListener(){}},
   tryLoadoutSwapForError:async()=>{swaps++;return swap;}
  });
  c.isHackMinigameOpen=()=>false;
  vm.runInContext(code.slice(code.indexOf('  function formatMinigameLockError('),code.indexOf('  function createWaitForHackToBeDone('))+
   code.slice(code.indexOf('  async function stepLogin('),code.indexOf('  async function stepTakeJob(')),c);
  await assert.rejects(c.stepLogin('target'),{code:'JOB_LOADOUT_UNAVAILABLE'});
  assert.equal(starts,swap?2:1);
  assert.equal(swaps,1);
 }
});

function challengeFixture(mode) {
 const code=src('auto-job-solver.js'),listeners=new Set(),commands=[],origin='https://example.test',serverId='node-1';
 const lockExpiresAt=new Date(Date.now()+1200000).toISOString();
 const window={__cor3MasterGate:{snapshot:()=>({generation:1})},addEventListener(_,fn){listeners.add(fn);},removeEventListener(_,fn){listeners.delete(fn);}};
 const emit=(type,data,error)=>{for(const fn of [...listeners])fn({origin,source:window,data:{type:'COR3_AUTOJOB_'+type,data,error}});};
 const lock=()=>emit('MINIGAME_LOCKED',{serverId,lockExpiresAt});
 const c=vm.createContext({window,location:{origin},state:{},log(){},getServerNameById:x=>x,delay:async()=>{},humanDelay:()=>0,masterAllowed:()=>true,
  ensureDecryptSolverEnabled(){},ensureIceWallSolverEnabled(){},ensureSimpleDecryptSolverEnabled(){},friendlyError:x=>x,
  safeTimeout:()=>1,safeClearTimeout(){},isHackMinigameOpen:()=>mode==='busy',detectHackType:async()=>null,
  getMarketNameById:()=> 'HOME',tryLoadoutSwapForError:async()=>{commands.push('swap');return true;},
  readDecryptAnalysis:async()=>({canDecrypt:true}),stepCompleteJob:async()=>{
   commands.push('complete');
   if(mode==='success-after-lock')emit('MINIGAME_LOCKED',{jobId:'job',fileId:'file',lockExpiresAt});
   if(mode.startsWith('recheck-')&&commands.filter(x=>x==='complete').length===1)throw Error('job-conditions-not-met');
   return {credits:1};
  },
  waitForEvent:async(name,ms,predicate)=>{
   if(name==='COR3_WS_MARKET'){
    const jobsReadId=mode==='recheck-stale'?1:Date.now();
    const row={id:'job',status:mode==='recheck-terminal'?'FAILED':'TAKEN',canComplete:mode!=='recheck-not-ready'};
    const market={market:{id:mode==='recheck-foreign'?'dark':'home'},recentJobs:[row],relayJobsReadId:jobsReadId};
    const reply=mode==='recheck-options'?{market}:{market,jobsReadId,hasRecentJobs:true};
    if(!predicate(reply))throw Error('unrelated reply');
    return reply;
   }
   return {data:name.endsWith('LOGIN_RESULT')?{success:true}:{serverId,activeAccesses:!['unconfirmed','start-refused'].includes(mode)&&commands.includes('hack.start')?[{id:'grant'}]:[]}};
  },
  sendCmd(cmd){
   commands.push(cmd);
   if(!['hack.start','decrypt.file'].includes(cmd))return;
   queueMicrotask(()=>{
    if(mode==='first')return lock();
    if(mode==='foreign-server')emit('MINIGAME_LOCKED',{serverId:'node-2',lockExpiresAt});
    if(mode==='start-refused'){
     if(cmd==='hack.start')emit('SAI_HACK_START',{serverId},{message:'sai-hack-impossible'});
     else emit('DESKTOP_FILE',{fileId:'file'},{message:'missing-software'});
     emit('MINIGAME_START',cmd==='hack.start'?{serverId}:{fileId:'file'});
    }
    if(mode==='foreign')emit('MINIGAME_LOCKED',{serverId:'node-2',jobId:'foreign',fileId:'other',lockExpiresAt});
    emit(cmd==='hack.start'?'SAI_HACK_START':'MINIGAME_START',cmd==='hack.start'?{serverId}:{fileId:'file'});
    setImmediate(()=>{
     if(mode==='late')cmd==='hack.start'?lock():emit('MINIGAME_LOCKED',{jobId:'job',fileId:'file',lockExpiresAt});
     emit('SAI_UPDATE',{serverId});
    });
   });
  }
 });
 const section=(a,b)=>code.slice(code.indexOf(a),code.indexOf(b,code.indexOf(a)));
 vm.runInContext(src('loadout-algorithms.js'),c);window.Cor3LoadoutAlgorithms=c.Cor3LoadoutAlgorithms;
 vm.runInContext(section('  function formatMinigameLockError(','  function ensureDecryptSolverEnabled(')+
  section('  function waitForMinigameOrError(','  // src/auto-job-solver/steps.js')+
  section('  async function confirmLoginReceipt(','  async function stepTakeJob(')+
  section('  async function runDecryptFlow(','  function findFileInFolder(')+
  'var waitForHackToBeDone=createWaitForHackToBeDone(log,()=>false);',c);
 return {commands,listeners,lockExpiresAt,login:()=>c.stepLogin(serverId),file:()=>c.runDecryptFlow('file','sample',{jobId:'job',marketId:'home'},true)};
}
test('server and file equipment errors cannot restart a challenge that has actually started',async()=>{
 for(const kind of ['login','file']){
  const f=challengeFixture('start-refused');
  if(kind==='login')await assert.rejects(f.login(),{code:'JOB_CHALLENGE_UNCONFIRMED'});
  else await f.file();
  assert.equal(f.commands.filter(cmd=>['hack.start','decrypt.file'].includes(cmd)).length,1);
  assert.equal(f.commands.includes('swap'),false);
  assert.equal(f.listeners.size,0);
 }
});
test('rejected file delivery only retries on fresh, matching TAKEN proof and never reopens the puzzle',async()=>{
 for(const mode of ['ready','not-ready','stale','foreign','terminal','options']){
  const f=challengeFixture('recheck-'+mode);
  if(mode==='ready')await f.file();
  else await assert.rejects(f.file(),{code:'JOB_CHALLENGE_UNCONFIRMED'});
  assert.equal(f.commands.filter(x=>x==='decrypt.file').length,1,mode);
  assert.equal(f.commands.filter(x=>x==='complete').length,mode==='ready'?2:1,mode);
  assert.equal(f.listeners.size,0);
 }
});
test('an unrelated server-only lock or a lock followed by certain success does not erase the receipt',async()=>{
 for(const mode of ['success-after-lock','foreign-server']){
  const f=challengeFixture(mode);assert.equal((await f.file()).credits,1);
  assert.deepEqual(f.commands,['decrypt.file','complete']);
  assert.equal(f.listeners.size,0);
 }
});
test('late 20-minute locks survive a start receipt and stop polling, reopening and delivery only on the affected target',async()=>{
 for(const task of ['login','file'])for(const mode of ['success','foreign','late',...(task==='login'?['first']:[])]){
  const f=challengeFixture(mode),locked=['first','late'].includes(mode);
  if(locked)await assert.rejects(f[task](),e=>e.lockExpiresAt===f.lockExpiresAt&&(!e.lockServerId||task==='login'&&e.lockServerId==='node-1'));
  else await f[task]();
  assert.equal(f.commands.filter(x=>x==='hack.start'||x==='decrypt.file').length,1,task+mode);
  assert.equal(f.commands.filter(x=>x==='login.with-access'||x==='complete').length,locked?0:1,task+mode);
  assert.equal(f.listeners.size,0);
 }
});
test('missing access permits status reads but no second challenge and busy games cannot be overwritten',async()=>{
 for(const mode of ['unconfirmed','busy']){
  const f=challengeFixture(mode);await assert.rejects(f.login());
  assert.equal(f.commands.filter(x=>x==='hack.start').length,mode==='busy'?0:1);
  assert.equal(f.commands.filter(x=>x==='login.with-access').length,0);
  assert.equal(f.listeners.size,0);
 }
});
test('a partial matching receipt advances only proven rows without reporting untouched offers as successes',async()=>{
 const f=fixture();
 f.data.marketData.jobs.push({id:'job2',name:'Data Download'},{id:'job3',name:'Data Upload'});
 await f.manager.begin(f.scope());await flush();
 await f.next(1000,()=>{f.receipt().execution.finishedAt=f.now();f.data.autoJobsRunning=false;f.queue.active=null;});
 await f.next(5001);
 const read=(rows,at=f.now())=>f.manager.status(f.scope(),rows,at);
 const ids=Array.from(read().dispatchedIds);
 const rows=ids.map((jobId,i)=>({jobId,name:'test',status:['done','running','not-started'][i]}));
 f.queue.active='another-operation';
 assert.equal(read(rows).processed,0);
 f.queue.active=null;
 assert.equal(read([...rows.slice(0,2),rows[1]]).processed,0);
 assert.equal(read(rows).phase,'unconfirmed');
 assert.deepEqual(Array.from(read().results,x=>x.status),['done','running','not-started']);
 assert.equal(read().processed,1);
 assert.equal(read().summary.skipped,0);
 assert.equal(read(rows.map(x=>({...x,status:'failed'}))).processed,1);
 const last=rows.map((row,i)=>({...row,status:['running','failed','pending'][i]}));
 assert.equal(read(last,f.now()-1).processed,1);
 assert.equal(read(last).phase,'cancelled');
 assert.deepEqual(Array.from(read().results,x=>x.status),['done','failed','not-started']);
 assert.equal(read().processed,2);
 assert.equal(read().summary.done,1);
 assert.equal(read().summary.failed,1);
 assert.equal(read().summary.skipped,0);
 assert.equal(f.calls.filter(x=>x.action==='startAutoJobs').length,1);
});

test('only explicit valid deferrals carry a clock in both active and historic batch rows',()=>{
 const {factory}=fixture(),at=Date.now();
 const row={status:'skipped',lockExpiresAt:new Date(at).toISOString()};
 assert.equal(factory.resultDelay(row).deferredUntil,at);
 assert.equal(factory.resultDelay(row).deferredBy,'cooldown');
 assert.equal(factory.resultDelay({status:'skipped',maintenanceEndsAt:row.lockExpiresAt}).deferredBy,'maintenance');
 for(const invalid of [{...row,status:'done'},{...row,lockExpiresAt:'invalid'},{...row,lockExpiresAt:0}]){
  assert.equal(factory.resultDelay(invalid).deferredUntil,undefined);
 }
});

test('a different executor ticket cannot settle a displaced start from a same-id cache row',async()=>{
 const f=fixture();f.holdRefresh(true);
 await f.manager.begin(f.scope());await flush();
 await f.next(100,()=>{f.refresh();f.receipt().refresh.finishedAt=f.now();});
 assert.ok(f.receipt().execution);
 await f.next(1000,()=>{f.receipt().execution.ticket='unrelated';f.queue.active=null;f.data.autoJobsRunning=false;});
 const view=f.manager.status(f.scope(),[{jobId:'job1',status:'done'}],f.now());
 assert.equal(view.phase,'blocked');
 assert.equal(view.processed,0);
});
test('only valid future lock dates become retry times, including epoch milliseconds',()=>{
 const c=vm.createContext({}),code=src('auto-job-solver.js');
 vm.runInContext(code.slice(code.indexOf('  function formatMinigameLockError('),code.indexOf('  function createWaitForHackToBeDone(')),c);
 for(const value of [null,false,'not a date',0,Date.now()-1,Infinity])assert.equal(c.formatMinigameLockError({lockExpiresAt:value}),null);
 const deadline=Date.now()+20000;
 for(const val of [deadline,new Date(deadline).toISOString()])assert.equal(c.formatMinigameLockError({lockExpiresAt:val}).lockExpiresAt,new Date(deadline).toISOString());
});

test('take and complete accept only matching replies and mark a lost acknowledgement for follow-up',async()=>{
 const code=src('auto-job-solver.js');
 for(const action of ['take','complete']){
  let predicate;
  const sent=[];
  const c=vm.createContext({waitForEvent:(type,ms,test)=>{predicate=test;return Promise.reject(Error('Timeout'));},
   sendCmd:command=>{assert.equal(typeof predicate,'function');sent.push(command);}});
  vm.runInContext(code.slice(code.indexOf('  async function requestJobReceipt('),code.indexOf('  function needsJobDetails(')),c);
  const job={jobId:'new',marketId:'home'};
  await assert.rejects(c.requestJobReceipt(job,'job.'+action,action,5000),/Timeout/);
  assert.equal(job.receiptPending,action);
  for(const msg of [{data:{jobId:'old'}},{data:{job:{id:'old'}}},{error:{data:{marketId:'dark'}}},
   {data:{jobId:'new',job:{marketId:'dark'}}},{jobId:'old',data:{jobId:'new'}}])assert.equal(predicate(msg),false);
  assert.equal(predicate({data:{jobId:'new',marketId:'home'}}),true);
  await assert.rejects(c.requestJobReceipt(job,'job.'+action,action,5000),/JOB_RECEIPT_PENDING/);
  assert.deepEqual(sent,['job.'+action]);
 }
});
test('a second read cannot turn a deferred taken job back into an open offer',()=>{
 const f=fixture(),reset=new Date(f.now()+30000).toISOString(),scope=f.scope(),at=f.now();
 const md=f.data.marketData;
 md.nextJobsResetAt=reset;
 f.data.marketDataUpdatedAt=at;
 f.data.autoJobsCooldownsV1=[{id:'job1',market:'home',reset,taken:true,until:at-1}];
 const proof={at,status:'ok',documentId:scope.documentId,complete:true};
 f.data.marketReadProofs={home:proof};
 const jobs=()=>f.factory.collect(f.data,undefined,at,at,scope.documentId).jobs;
 assert.equal(jobs().length,0);
 md.recentJobs=[{...md.jobs[0],status:'TAKEN'}];
 proof.complete=false;
 assert.equal(jobs().length,0);
 proof.complete=true;
 assert.equal(jobs().length,1);
 assert.equal(jobs()[0].alreadyTaken,true);
});
