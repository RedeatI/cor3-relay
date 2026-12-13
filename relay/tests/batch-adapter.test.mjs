import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync}from'node:fs';
const src=n=>readFileSync(new URL('../extension/'+n,import.meta.url),'utf8');
async function flush(){for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));}
function fixture(){
 let at=10000,busy=false,allowed=true;const scope={accountId:'FREEL_FF000009-0009',documentId:'ab'.repeat(16)},messages=[],hooks=new Set(),runtime=[],data={};
 const w={addEventListener:(_e,f)=>hooks.add(f),removeEventListener:(_e,f)=>hooks.delete(f),postMessage:m=>messages.push(m)};
 const c=vm.createContext({structuredClone,Date:{now:()=>at},setTimeout,clearTimeout,window:w,location:{origin:'https://cor3.gg'},runtimeLog:null,jobBatchReceipt:null,activeJobRun:null,autoJobTask:null,autoJobTaskStarted:false,
  Cor3CenterIdentity:{snapshot:()=>scope},Cor3Automation:{permitsRequest:()=>allowed,contentDocumentId:'local'},cor3AutomationAllowed:()=>allowed,networkScope:()=>scope,timedActivityRunning:()=>busy,sameRecoveryScope:(a,b)=>!!a&&a.accountId===b?.accountId&&a.documentId===b?.documentId,
  Cor3CenterStore:{get:async()=>({autoJobsLockedJobs:[]}),set:async x=>Object.assign(data,x),
   marketJobRun:async request=>request.action==='reserve'?{reserved:true,jobIds:request.jobIds}:Object.assign(data,{autoJobsRunning:false})},
  ensureAntiAfkEnabled(){},setAutoJobsActive:x=>data.active=x,injectAutoJobSolver:async()=>{},setSeqRefreshRunning(){},
  chrome:{runtime:{id:'fixture',getManifest:()=>({version:'2.1.5'}),onMessage:{addListener:f=>runtime.push(f)}}},Cor3InPageControlsFactory:{create:x=>x}});
 vm.runInContext(src('run-log.js'),c);vm.runInContext(src('job-batch.js'),c);vm.runInContext(src('network-coordinator.js'),c);const network=c.Cor3NetworkCoordinator.create({scope:()=>scope,allowed:()=>allowed,blocked:()=>busy,now:()=>at});
 Object.assign(c,{network:()=>network,_automationEnqueue:(type,run)=>network.enqueue(type,run),getAutomationQueue:()=>network.snapshot().waiting,setAutomationQueue:rows=>network.keepWaiting(rows.map(x=>x.type))});
 const body=src('content.js');vm.runInContext(body.slice(body.indexOf('  function queueMarketRefresh('),body.indexOf('  // src/content/auto-update-markets.js')),c);
 vm.runInContext(body.slice(body.indexOf('  function setupMessageListener()'),body.indexOf('  // src/content/ws-relay.js',body.indexOf('  function setupMessageListener()')))+'\nsetupMessageListener();',c);
 vm.runInContext(body.slice(body.indexOf('  async function recoverExpiredJobBatch('),body.indexOf('  globalThis.Cor3PageBusy')),c);
 const a=body.indexOf('      if (event.data && event.data.type === "COR3_AUTOJOB_ACCEPTED")'),b=body.indexOf('      if (event.data && event.data.type === "COR3_AUTOJOB_ICE_WALL_RELOAD")',a);
 vm.runInContext('function engineDone(event){'+body.slice(a,b)+'}',c);
 const dispatch=r=>c.Cor3InPageControls.dispatch({...r,centerIdentityDocumentId:scope.documentId});
 const done=ticket=>{for(const f of [...hooks])f({source:w,origin:'https://cor3.gg',data:{type:'COR3_NETWORK_DONE',networkTicket:ticket}});};
 return {c,network,messages,runtime,data,dispatch,done,scope,receipt:()=>c.jobBatchReceipt,busy:x=>busy=x,clock:x=>at+=x,deny:()=>allowed=false};
}
test('the production adapter queues behind the current endpoint and records only its own refresh completion',async()=>{const f=fixture();let current;f.network.enqueue('auto-daily',t=>current=t);const reply=await f.dispatch({action:'refreshAllMarketsSeq',skipLots:true,batchId:'1'});assert.equal(reply.queued,'queued');assert.equal(f.network.snapshot().queued[0],'job-batch-refresh');assert.equal(f.messages.length,0);f.clock(180000);f.network.pump();assert.equal(f.receipt().refresh.startedAt,undefined);current.finish();const ticket=f.receipt().refresh.ticket;assert.equal(f.messages[0].networkTicket,ticket);assert.ok(f.receipt().refresh.startedAt);f.done('foreign-ticket');assert.equal(f.receipt().refresh.finishedAt,undefined);f.done(ticket);assert.ok(f.receipt().refresh.finishedAt);assert.equal(f.network.snapshot().active,null);});
test('cancelling a queued batch removes only its ticket and preserves current and unrelated queued work',async()=>{const f=fixture();let current;f.network.enqueue('auto-daily',t=>current=t);f.network.enqueue('auto-update-markets',()=>{});await f.dispatch({action:'refreshAllMarketsSeq',batchId:'1'});await f.dispatch({action:'cancelJobBatch',batchId:'1'});assert.equal(current.valid(),true);assert.deepEqual(Array.from(f.network.snapshot().queued),['auto-update-markets']);assert.equal(f.receipt().refresh.cancelled,true);assert.equal(f.messages.length,0);});
test('the production adapter never interrupts an active read when cancelling its following jobs',async()=>{const f=fixture();await f.dispatch({action:'refreshAllMarketsSeq',batchId:'1'});const ticket=f.receipt().refresh.ticket;await f.dispatch({action:'cancelJobBatch',batchId:'1'});assert.equal(f.network.snapshot().active,'job-batch-refresh');assert.equal(f.receipt().cancelled,true);f.done(ticket);assert.equal(f.network.snapshot().active,null);const reply=await f.dispatch({action:'startAutoJobs',batchId:'1',jobs:[]});assert.equal(reply.success,false);assert.equal(f.messages.filter(x=>x.type==='COR3_AUTOJOB_START').length,0);});
test('a queued job start can be cancelled without sending STOP to the unrelated active operation',async()=>{const f=fixture();await f.dispatch({action:'refreshAllMarketsSeq',batchId:'1'});f.done(f.receipt().refresh.ticket);let current;f.network.enqueue('auto-daily',t=>current=t);const reply=await f.dispatch({action:'startAutoJobs',batchId:'1',jobs:[{jobId:'one'}]});assert.equal(reply.queueResult,'queued');await f.dispatch({action:'cancelJobBatch',batchId:'1'});assert.equal(current.valid(),true);assert.equal(f.network.snapshot().queued.length,0);assert.equal(f.messages.some(x=>x.type==='COR3_AUTOJOB_STOP'),false);});
test('stopping the running batch retains the lease until its matching engine DONE',async()=>{const f=fixture();await f.dispatch({action:'refreshAllMarketsSeq',batchId:'1'});f.done(f.receipt().refresh.ticket);await f.dispatch({action:'startAutoJobs',batchId:'1',jobs:[{jobId:'one'}]});await flush();const ticket=f.receipt().execution.ticket;await f.dispatch({action:'cancelJobBatch',batchId:'1'});assert.equal(f.network.snapshot().active,'auto-jobs');assert.equal(f.messages.filter(x=>x.type==='COR3_AUTOJOB_STOP').length,1);f.c.engineDone({origin:'https://cor3.gg',data:{type:'COR3_AUTOJOB_DONE',runTicket:'older'}});assert.equal(f.network.snapshot().active,'auto-jobs');f.c.engineDone({origin:'https://cor3.gg',data:{type:'COR3_AUTOJOB_DONE',runTicket:ticket}});assert.equal(f.network.snapshot().active,null);assert.ok(f.receipt().execution.finishedAt);});
test('extension message senders cannot impersonate the private batch admission or cancellation',async()=>{const f=fixture();for(const action of ['refreshAllMarketsSeq','cancelJobBatch']){let response;f.runtime[0]({action,batchId:'1'},{id:'fixture'},r=>response=r);assert.equal(response.success,false);}assert.equal(f.receipt(),null);assert.equal(f.network.snapshot().active,null);});
test('coordinator cancellation cannot release an active lease or delete a different ticket',()=>{const f=fixture();let active;f.network.enqueue('auto-daily',t=>active=t);f.network.enqueue('auto-jobs',()=>{});const pending=f.network.snapshot().waiting[0];assert.equal(f.network.cancelQueued('auto-daily',active.id),false);assert.equal(f.network.cancelQueued('auto-jobs','other-ticket'),false);assert.equal(f.network.snapshot().queued.length,1);assert.equal(f.network.cancelQueued('auto-jobs',pending.id),true);assert.equal(active.valid(),true);});

test('only the current engine ticket updates acceptance or the in-memory tracker',async()=>{const f=fixture();await f.dispatch({action:'refreshAllMarketsSeq',batchId:'1'});f.done(f.receipt().refresh.ticket);await f.dispatch({action:'startAutoJobs',batchId:'1',jobs:[{jobId:'one'}]});await flush();const ticket=f.receipt().execution.ticket;
 const emit=(type,runTicket,extra={},origin='https://cor3.gg')=>f.c.engineDone({origin,data:{type,runTicket,...extra}});
 emit('COR3_AUTOJOB_ACCEPTED','old');assert.equal(f.receipt().execution.acceptedAt,undefined);assert.notEqual(f.data.autoJobsRunning,true);emit('COR3_AUTOJOB_ACCEPTED',ticket);assert.ok(f.receipt().execution.acceptedAt);assert.equal(f.data.autoJobsRunning,true);
 emit('COR3_AUTOJOB_TRACKER_UPDATE','old',{tracker:[{jobId:'old'}]});assert.equal(f.receipt().execution.tracker,undefined);
 emit('COR3_AUTOJOB_TRACKER_UPDATE',ticket,{tracker:[{jobId:'one',status:'failed',error:'Bearer fake-secret-token'}]});assert.equal(f.receipt().execution.tracker[0].error,'Bearer [REDACTED]');assert.ok(f.data.autoJobsTrackerUpdatedAt);
 emit('COR3_AUTOJOB_TRACKER_UPDATE',ticket,{tracker:[{jobId:'bad'}]},'https://unrelated.invalid');assert.equal(f.receipt().execution.tracker[0].jobId,'one');
});

test('a private fresh-market start adopts a scoped receipt and never refreshes the endpoint',async()=>{const f=fixture();const r=await f.dispatch({action:'startAutoJobs',batchId:'4',freshMarketRead:{markets:['home'],after:10000},jobs:[{jobId:'one'}],settings:{skipFinalRefresh:true,singleBatch:true}});await flush();assert.equal(r.queueResult,'started');assert.equal(f.receipt().source,'auto-market');assert.equal(f.messages.filter(x=>x.type==='COR3_AUTOJOB_START').length,1);assert.equal(f.messages.some(x=>x.type==='COR3_REFRESH_ALL_MARKETS_SEQ'),false);assert.equal(f.receipt().scope.documentId,f.scope.documentId);});
test('fresh-market jobs stay queued through a timed minigame and cannot preempt its endpoint',async()=>{const f=fixture();f.busy(true);const r=await f.dispatch({action:'startAutoJobs',batchId:'5',freshMarketRead:{markets:['home'],after:10000},jobs:[{jobId:'one'}]});await flush();assert.equal(r.queueResult,'queued');assert.equal(f.messages.length,0);f.clock(100000);f.network.pump();assert.equal(f.messages.length,0);f.busy(false);f.network.pump();await flush();assert.equal(f.messages.filter(x=>x.type==='COR3_AUTOJOB_START').length,1);});
test('a timed minigame appearing during engine injection blocks dispatch until it closes',async()=>{const f=fixture();let resume;f.c.Cor3PageBusy=()=>f.c.mini===true;f.c.injectAutoJobSolver=async()=>{f.c.mini=true;};const original=f.c.setTimeout;f.c.setTimeout=(fn,ms)=>ms===500?(resume=fn,999):original(fn,ms);const r=await f.dispatch({action:'startAutoJobs',batchId:'6',freshMarketRead:{markets:['home'],after:10000},jobs:[{jobId:'one'}]});await flush();assert.equal(r.queueResult,'started');assert.equal(f.messages.length,0);assert.equal(f.receipt().execution.waitingFor,'minigame');f.c.mini=false;resume();await flush();assert.equal(f.messages.filter(x=>x.type==='COR3_AUTOJOB_START').length,1);});

test('a timed game appearing during the final storage read is observed before dispatch',async()=>{
 const f=fixture();
 let resume;
 f.c.Cor3PageBusy=()=>f.c.mini===true;
 f.c.Cor3CenterStore.get=async()=>{f.c.mini=true;return {};};
 f.c.setTimeout=fn=>{resume=fn;};
 await f.dispatch({action:'startAutoJobs',jobs:[{jobId:'one'}]});
 await flush();
 assert.equal(f.messages.length,0);
 f.c.mini=false;
 resume();
 await flush();
 assert.deepEqual(f.messages.map(message=>message.type),['COR3_AUTOJOB_START']);
});

test('toolbar jobs retain their own watchdog ticket without a C3 batch receipt',async()=>{
 const f=fixture();
 await f.dispatch({action:'startAutoJobs',jobs:[{jobId:'one'}]});
 await flush();
 const ticket=f.network.snapshot().running.id;
 assert.equal(f.receipt(),null);
 f.clock(300001);
 f.network.pump();
 await f.c.recoverExpiredJobBatch();
 assert.deepEqual(Array.from(f.data.autoJobsUnconfirmedIds),['one']);
 assert.equal(f.messages.at(-1)?.type,'COR3_AUTOJOB_STOP');
 assert.equal(f.messages.at(-1)?.runTicket,ticket);
 assert.equal(f.network.snapshot().active,'auto-jobs');
 f.c.engineDone({origin:'https://cor3.gg',data:{type:'COR3_AUTOJOB_DONE',runTicket:ticket}});
 assert.equal(f.network.snapshot().active,null);
 assert.equal(f.c.activeJobRun,null);
});

test('a cached toolbar claim cannot dispatch an unresolved job without current market proof',async()=>{
 const f=fixture();
 const broker=f.c.Cor3CenterStore.marketJobRun;
 f.c.Cor3CenterStore.marketJobRun=async request=>{
  if(request.action!=='reserve')return broker(request);
  assert.deepEqual(Array.from(request.claimOnlyIds),[]);
  return {reserved:true,jobIds:[]};
 };
 await f.dispatch({action:'startAutoJobs',jobs:[{jobId:'one',canComplete:true}]});
 await flush();
 assert.deepEqual(f.messages,[]);
 assert.equal(f.network.snapshot().active,null);
 assert.equal(f.data.autoJobsRunning,false);
});
test('the executor receives only durably reserved jobs and observes a timed game that opens during reservation',async()=>{
 const f=fixture();
 let reserve, resume;
 const timer=f.c.setTimeout;
 f.c.setTimeout=(fn,ms)=>ms===500?(resume=fn,1):timer(fn,ms);
 f.c.Cor3PageBusy=()=>f.c.mini===true;
 f.c.Cor3CenterStore.marketJobRun=request=>new Promise(resolve=>{reserve={request,resolve};});
 await f.dispatch({action:'startAutoJobs',jobs:[{jobId:'held'},{jobId:'ready'}]});
 await flush();
 assert.deepEqual(Array.from(reserve.request.jobIds),['held','ready']);
 assert.deepEqual(f.messages,[]);
 f.c.mini=true;
 reserve.resolve({reserved:true,jobIds:['ready']});
 await flush();
 assert.deepEqual(f.messages,[]);
 f.c.mini=false;
 resume();
 await flush();
 assert.deepEqual(Array.from(f.messages[0].jobs,row=>row.jobId),['ready']);
});
test('revocation while reservation is pending cannot dispatch to the previous document',async()=>{
 const f=fixture();
 let reserve;
 f.c.Cor3CenterStore.marketJobRun=()=>new Promise(resolve=>{reserve=resolve;});
 await f.dispatch({action:'startAutoJobs',jobs:[{jobId:'waiting'}]});
 await flush();
 f.deny();
 reserve({reserved:true,jobIds:['waiting']});
 await flush();
 assert.deepEqual(f.messages,[]);
});

test('only matching ticket progress renews a long-running task lease',async()=>{const f=fixture();await f.dispatch({action:'startAutoJobs',batchId:'8',freshMarketRead:{markets:['home'],after:10000},jobs:[{jobId:'one'}]});await flush();const ticket=f.receipt().execution.ticket,expires=f.network.snapshot().lease.expiresAt;f.clock(160000);f.c.engineDone({origin:'https://cor3.gg',data:{type:'COR3_AUTOJOB_TRACKER_UPDATE',runTicket:'old',tracker:[]}});assert.equal(f.network.snapshot().lease.expiresAt,expires);f.c.engineDone({origin:'https://cor3.gg',data:{type:'COR3_AUTOJOB_TRACKER_UPDATE',runTicket:ticket,tracker:[{jobId:'one',status:'running'}]}});assert.ok(f.network.snapshot().lease.expiresAt>expires);f.clock(400000);f.network.pump();assert.equal(f.network.snapshot().blocked,'lease-expired');f.c.engineDone({origin:'https://cor3.gg',data:{type:'COR3_AUTOJOB_TRACKER_UPDATE',runTicket:ticket,tracker:[]}});assert.equal(f.network.snapshot().blocked,'lease-expired');});

test('cancelling a refresh removes its listener and late completion cannot release the next ticket', () => {
 const f=fixture();
 const listeners = new Set(), w=f.c.window;
 w.addEventListener=(_,fn)=>listeners.add(fn);
 w.removeEventListener=(_,fn)=>listeners.delete(fn);
 let completed=0;
 f.c.queueMarketRefresh({type:'first'},'refresh-1',()=>completed++);
 const first=f.network.current().id;
 const old=[...listeners][0];
 f.network.cancel();
 assert.equal(listeners.size,0);
 assert.equal(f.c._marketRefreshInProgress,false);
 f.c.queueMarketRefresh({type:'second'},'refresh-2',()=>{completed++;throw Error('render failed');});
 const second=f.network.current().id;
 const event=id=>({source:w,origin:'https://cor3.gg',data:{type:'COR3_NETWORK_DONE',networkTicket:id}});
 old(event(first));
 assert.equal(completed,0);
 assert.equal(f.network.current().id,second);
 assert.throws(()=>[...listeners][0](event(second)),/render failed/);
 assert.equal(completed,1);
 assert.equal(listeners.size,0);
 assert.equal(f.network.current(),null);
});

test('a recovered stop requests a delayed recheck only after its own finish receipt, never for a manual stop',async()=>{
 for(const manual of [true,false]){
  const f=fixture(),checks=[];
  f.c.Cor3Automation.snapshot=()=>({generation:5});
  f.c.recheckInterruptedMarketJobs=(gen,scope,at)=>checks.push([gen,scope.documentId,at]);
  const broker=f.c.Cor3CenterStore.marketJobRun;
  f.c.Cor3CenterStore.marketJobRun=async x=>x.action==='finish'?{finished:true,recheckAt:70000}:broker(x);
  await f.dispatch({action:'startAutoJobs',jobs:[{jobId:'one'},{jobId:'two'}]});
  await flush();
  const ticket=f.network.snapshot().running.id;
  f.clock(300001);f.network.pump();await f.c.recoverExpiredJobBatch();
  if(manual)await f.dispatch({action:'stopAutoJobs'});
  const done=runTicket=>f.c.engineDone({origin:'https://cor3.gg',data:{type:'COR3_AUTOJOB_DONE',runTicket}});
  done('wrong');await flush();assert.deepEqual(checks,[]);
  done(ticket);await flush();
  assert.deepEqual(checks,manual?[]:[[5,f.scope.documentId,70000]]);
 }
});
