/* One scoped batch at a time, then hand control back. Fresh-market rounds never refresh again. */
(function(root){'use strict';
 const types=Object.freeze(['Data Download','Data Upload','Decrypt & Extract','File Decryption','File Elimination','IP Cleanup','IP Injection','Log Deletion','Log Download']);
 const markets=Object.freeze({home:{id:'019d3ea4-85bd-7389-904d-8f7c85841134',key:'marketData',at:'marketDataUpdatedAt'},dark:{id:'019d3ea4-85bd-7389-904d-908ba9194aa0',key:'darkMarketData',at:'darkMarketDataUpdatedAt'},soyuz:{id:'019da731-2db5-7d76-9447-1ea3b9b78001',key:'soyuzMarketData',at:'soyuzMarketDataUpdatedAt'},usol:{id:'019e4065-6ae8-760d-8724-58ab4f2cf7d7',key:'usolMarketData',at:'usolMarketDataUpdatedAt'}});
 const keys=Object.freeze([...Object.values(markets).flatMap(m=>[m.key,m.at]),'marketReadProofs','_allMarketsRefreshed','autoJobsRunning','autoJobsTracker','autoJobsCompletedResults','autoJobsUnconfirmedIds','autoFinishAllJobsEnabled','autoFinishAllJobTypes','autoJobsLockedJobs','autoJobsCooldownsV1','autoJobsReceiptHoldsV1','autoRunMarketJobsEnabled']);
 const monitorKeys=Object.freeze(['autoJobsRunning']);
 const readTimeoutDelays=[1000,2000,4000];
 const same=(a,b)=>a&&b&&a.accountId===b.accountId&&a.documentId===b.documentId;
 const error=code=>Object.assign(Error(code),{code});
 const resolveTypes=value=>Array.isArray(value)?types.filter(x=>value.includes(x)):[...types];
 const activePhases=new Set(['queued','reconnecting','waiting-minigame','refreshing','starting','waiting-ack','running','finishing','cancelling']);
 const finalResults=new Set(['done','failed','skipped','bugged']);
 function resultDelay(row){
  if(row?.status!=='skipped')return {};
  const end=row.lockExpiresAt||row.maintenanceEndsAt;
  const at=typeof end==='string'?Date.parse(end):NaN;
  return at>0?{deferredUntil:at,deferredBy:row.lockExpiresAt?'cooldown':'maintenance'}:{};
 }
 function resultRow(row){
  return {jobId:row.jobId,name:row.name||row.type||'',serverName:row.serverName||'',status:row.status,
   error:root.Cor3RunLog?.text(row.error||'').slice(0,320)||'',...resultDelay(row)};
 }
 function resultStatus(status,live=false){
  if(finalResults.has(status)||status==='not-started'||status==='unconfirmed')return status;
  if(status==='running')return live?'running':'unconfirmed';
  if(status==='pending')return live?'pending':'start-unconfirmed';
  return 'unknown';
 }
 function executorStatus(queue,scope,running){
  if(!same(queue,scope))return 'unverified';
  if(queue.active==='auto-jobs'||queue.active==='job-batch-refresh')return 'active';
  if(queue.queued?.some(owner=>owner==='auto-jobs'||owner==='job-batch-refresh'))return 'queued';
  return running===true?'unverified':'idle';
 }
 function verifiedJobsAt(market,cacheAt,proof,documentId,now){
  if(!market||!Array.isArray(market.jobs)||proof?.documentId!==documentId||proof?.status!=='ok'||
     !Number.isFinite(proof.at)||proof.at>now+1000)return null;
  // The jobs reply and its receipt share an ID. Later options or lot updates
  // keep that ID, even though their generic cache timestamp changes.
  if(proof.jobsReadId!==undefined||market.relayJobsReadId!==undefined)
   return Number.isSafeInteger(proof.jobsReadId)&&proof.jobsReadId>0&&proof.jobsReadId===market.relayJobsReadId?proof.at:null;
  // Older cached receipts have no ID. Preserve the narrow timestamp check.
  return Number.isFinite(cacheAt)&&cacheAt<=now+1000&&Math.abs(cacheAt-proof.at)<=2000?Math.min(cacheAt,proof.at):null;
 }
 // One interpretation for the market table, batch selection and both schedulers.
 // A terminal receipt wins over any cached offer. A taken row can never become
 // a new take simply because its open copy appeared earlier in the response.
 function marketJobRows(market,now=Date.now(),expectedId,display=false){
  const rows=new Map(),owner=market?.market?.id||expectedId;
  const current=[],history=[],closed=new Set();
  for(const [list,recent] of [[market?.recentJobs,true],[market?.jobs,false]]){
   if(!Array.isArray(list))continue;
   for(const job of list){
    if(!job||(owner&&job.marketId&&job.marketId!==owner))continue;
    // Do not materialize historical rows on each automatic scheduler wake.
    if(!display&&(job.status==='FAILED'||job.status==='COMPLETED'||job.status==='EXPIRED'||job.isCompleted||job.isExpired)){
     if(typeof job.id==='string')closed.add(job.id);
     continue;
    }
    if(typeof job!=='object'||Array.isArray(job))continue;
    const id=typeof job.id==='string'&&job.id?job.id:display?Symbol():null;
    if(id===null||rows.get(id)?.historical)continue;
    let status;
    if(job.status==='FAILED')status='failed';
    else if(job.isCompleted||job.status==='COMPLETED')status='completed';
    else if(job.isExpired||job.status==='EXPIRED')status='expired';
    else {
     const taken=job.status==='TAKEN',ready=taken&&job.canComplete===true;
     const end=job.expiresAt||job.deadline;
     if(end&&new Date(end).getTime()<=now&&!(display&&ready))status='expired';
     else if(taken)status=ready?'ready':'taken';
     else if(!recent&&(job.status==null||job.status==='OPEN'||job.status==='AVAILABLE'))status='available';
     else continue;
    }
    const historical=status==='failed'||status==='completed'||status==='expired';
    const prior=rows.get(id);
    if(!prior||historical||(prior.status==='available'&&status!=='available')||
       (prior.status==='taken'&&status==='ready'))rows.set(id,{job,status,historical});
   }
  }
  for(const row of rows.values()){
   if(!row.historical&&!closed.has(row.job.id))current.push(row);
   else if(display)history.push(row);
  }
  return {current,history};
 }
 function gameLockFilter(data,now,onCooldown){
  const byJob=new Map(),byServer=new Map();
  for(const lock of Array.isArray(data.autoJobsLockedJobs)?data.autoJobsLockedJobs:[]){
   const until=Date.parse(lock?.lockExpiresAt);
   if(!(until>now-86400000)||!(until>0)||(!lock.jobId&&!lock.serverOnly))continue;
   if(lock.jobId&&!(byJob.get(lock.jobId)?.until>until))byJob.set(lock.jobId,{until,taken:lock.taken});
   if(lock.lockServerId)byServer.set(lock.lockServerId,Math.max(until,byServer.get(lock.lockServerId)||0));
  }
  return (row,status,at,complete)=>{
   if(status==='ready')return false;
   const lock=byJob.get(row.id);
   const server=(row.name||row.type)==='File Decryption'?null:row.relatedServers?.[0]?.id||row.serverId||row.conditions?.serverConfigId;
   const until=Math.max(lock?.until||0,byServer.get(server)||0);
   if(!until)return false;
   if(now<until){onCooldown?.(row.id,until);return true;}
   if(at<until||complete!==true)return true;
   return typeof lock?.taken==='boolean'&&lock.taken!==(status==='taken');
  };
 }
 function collect(data,selected,after,now,documentId){
  const allowed=new Set(resolveTypes(selected)),history=data.autoJobsCompletedResults||[],done=new Set(history.filter(x=>x.status==='done').map(x=>x.jobId));
  const cooling=new Map();
  const gameLocked=gameLockFilter(data,now,(id,until)=>cooling.set(id,until));
  const deferred=new Map();
  for(const row of Array.isArray(data.autoJobsCooldownsV1)?data.autoJobsCooldownsV1:[]){
   const m=Object.hasOwn(markets,row?.market)?markets[row.market]:null;
   if(m&&data[m.key]?.nextJobsResetAt===row.reset&&Number.isFinite(row.until)){
    deferred.set(row.id,row);
   }
  }
  const unconfirmed=new Set(Array.isArray(data.autoJobsUnconfirmedIds)?data.autoJobsUnconfirmedIds:[]);
  const claimsInDoubt=new Set((Array.isArray(data.autoJobsReceiptHoldsV1)?data.autoJobsReceiptHoldsV1:[])
   .filter(row=>row?.claimPending===true).map(row=>row.id));
  const jobs=[],seen=new Set(),freshMarkets=[],heldJobs=new Set();
  for(const [marketKey,m]of Object.entries(markets)){
   const md=data[m.key];
   const verifiedAt=documentId?verifiedJobsAt(md,data[m.at],data.marketReadProofs?.[marketKey],documentId,now):data[m.at];
   if(!md||!Number.isFinite(verifiedAt)||verifiedAt<after||verifiedAt>now+1000)continue;
   freshMarkets.push(marketKey);
   for(const {job:row,status} of marketJobRows(md,now,m.id).current){
    const taken=status!=='available';
    const name=row.name||row.type,id=row.id;
    const claimOnly=taken&&row.status==='TAKEN'&&row.canComplete===true;
    if(!id||seen.has(id)||(!claimOnly&&done.has(id))||!allowed.has(name)||row.isCompleted||row.isExpired||(taken&&row.status!=='TAKEN'))continue;
    if(gameLocked(row,status,verifiedAt,data.marketReadProofs?.[marketKey]?.complete))continue;
    const retry=deferred.get(id);
    if(!claimOnly&&retry&&(retry.market!==marketKey||retry.taken!==taken||now<retry.until||verifiedAt<retry.until||
       data.marketReadProofs?.[marketKey]?.complete!==true))continue;
    const serverless=name==='File Decryption',server=serverless?null:row.relatedServers?.[0];
    if(!claimOnly&&server?.serverName==='D4RK RM7CE'&&['Log Deletion','Log Download'].includes(name))continue;
    if((!claimOnly||claimsInDoubt.has(id))&&unconfirmed.has(id)){heldJobs.add(id);continue;}
    heldJobs.delete(id);
    cooling.delete(id);
    seen.add(id);jobs.push({jobId:id,name,type:name,marketId:m.id,marketKey,serverId:serverless?null:server?.id||row.serverId||row.conditions?.serverConfigId||null,serverName:serverless?'None':server?.serverName||row.serverName||'None',
     rewardCredits:Number(row.rewardCredits)||0,rewardReputation:Number(row.rewardReputation)||0,deposit:Number(row.deposit)||0,
     conditions:Array.isArray(row.conditions)?row.conditions:row.conditions?.items||[],...(row.fileInfo?{fileInfo:row.fileInfo}:{}),alreadyTaken:taken,canComplete:taken&&row.canComplete===true,status:'pending'});
   }
  }
  // v2 job ordering: local files first, then deterministic task types.
  jobs.sort((a,b)=>(a.serverName==='None'?0:1)-(b.serverName==='None'?0:1)||types.indexOf(a.type)-types.indexOf(b.type));
  return {jobs,freshMarkets,heldCount:heldJobs.size,
   ...(cooling.size?{lockedCount:cooling.size,unlockAt:Math.min(...cooling.values())}:{})};
 }
 function create({check,read,send,queue,receipt=()=>root.Cor3NetworkRuntime?.batchReceipt(),canObserve=()=>false,busy=()=>false,now=()=>Date.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms)),refreshMs=90000,startMs=30000}={}){
  let active=null,serial=0,state=null,admitting=false;const listeners=new Set();
  const update=(ctx,patch)=>{if(active===ctx&&state?.id===ctx.id){state={...state,...patch,observedAt:now()};publish();}};
  const net=scope=>{const q=queue();if(!q||!same(q,scope))throw error('PAGE_QUEUE_UNREAD');return q;};
  const proof=ctx=>{const r=receipt();return r?.id===ctx.id&&same(r.scope,ctx.scope)?r:null;};
  const idle=scope=>{const q=net(scope);return !q.active&&!q.queued?.length&&!q.blocked&&!busy();};
  function snapshot(scope,tracker,trackerAt){
   // Merge late receipts only into this exact, inactive dispatch. A completed
   // job can be shown even while another market still owes us its result.
   if(same(state?.scope,scope)&&(state.phase==='unconfirmed'||
      state.phase==='blocked'&&state.executorTicket&&proof(state)?.execution?.ticket===state.executorTicket)&&state.dispatchedIds?.length&&
      Number.isFinite(trackerAt)&&trackerAt>=Math.max(state.startedAt,state.reconciledAt||0)&&trackerAt<=now()&&
      Array.isArray(tracker)&&tracker.length===state.total&&state.total===state.dispatchedIds.length&&idle(scope)){
    const rows=new Map(tracker.map(row=>[row?.jobId,row]));
    const prior=new Map((state.results||[]).map(row=>[row.jobId,row]));
    if(rows.size===state.total&&state.dispatchedIds.every(id=>{
     const row=rows.get(id),previous=prior.get(id);
     return row&&(!finalResults.has(previous?.status)||!finalResults.has(row.status)||previous.status===row.status);
    })){
     const results=state.dispatchedIds.map(id=>{
      const row=rows.get(id),previous=prior.get(id);
      if(finalResults.has(previous?.status))return previous;
      if(previous&&!finalResults.has(row.status)&&(previous.status==='not-started'||row.status==='pending'))return previous;
      return resultRow(row);
     });
     const done=results.filter(row=>row.status==='done').length,failed=results.filter(row=>row.status==='failed').length;
     const processed=results.filter(row=>finalResults.has(row.status)).length;
     const resolved=results.every(row=>finalResults.has(row.status)||row.status==='not-started');
     if(processed>0||resolved||results.some(row=>row.status==='not-started')){
      const phase=resolved?(processed===state.total?'complete':'cancelled'):state.phase;
      state={...state,phase,done,processed,results,reconciledAt:trackerAt,current:null,currentStartedAt:null,
       ...(resolved?{code:null,reason:null}:{}),summary:{done,failed,skipped:processed-done-failed}};
     }
    }
   }
   if(!same(state?.scope,scope))return null;
   const view={...state,scope:{...state.scope},ready:['complete','cancelled'].includes(state.phase)&&idle(scope),...(state.summary?{summary:{...state.summary}}:{})};
   if(!['reconnecting','blocked','unconfirmed'].includes(state.phase))return view;
   const live=queue(),current=receipt();
   if(same(live,scope)&&same(current?.scope,scope)&&current.id===state.id&&live.active==='auto-jobs'&&
    Number.isFinite(current.execution?.acceptedAt)&&current.execution.ticket===live.running?.id)view.executorActive=true;
   return view;
  }
  function publish(){if(!state)return;let payload;try{payload={scope:{...state.scope},batch:snapshot(state.scope),queue:queue()};}catch{payload={scope:{...state.scope},batch:{...state,ready:false},queue:null};}for(const fn of listeners)try{fn(JSON.parse(JSON.stringify(payload)));}catch{}}
  const transient=e=>['PAGE_BINDING_UNAVAILABLE','PAGE_ACCOUNT_UNAVAILABLE','CENTER_STORE_UNAVAILABLE'].includes(e.code||e.message);
  async function confirmed(ctx){let phase=null;while(active===ctx){try{await check(ctx.scope);if(phase)update(ctx,{phase,code:null});return;}catch(e){if(!transient(e))throw e;if(!phase)phase=state.phase;update(ctx,{phase:'reconnecting',code:e.code||e.message});await sleep(750);}}throw error('PAGE_CHANGED');}
  async function dataFor(ctx,readKeys=keys){
   let timeouts=0;
   while(active===ctx){
    await confirmed(ctx);
    try{
     const data=await read(readKeys);
     await confirmed(ctx);
     return data;
    }catch(e){
     const code=e.code||e.message;
     const delay=code==='CENTER_STORE_TIMEOUT'?readTimeoutDelays[timeouts++]:transient(e)?750:undefined;
     if(delay===undefined)throw e;
     update(ctx,{phase:'reconnecting',code});
     await sleep(delay);
    }
   }
   throw error('PAGE_CHANGED');
  }
  function finish(ctx,phase,patch={}){
   if(ctx.dispatchedIds&&['blocked','unconfirmed'].includes(phase)){patch.dispatchedIds=ctx.dispatchedIds;patch.claimOnlyIds=ctx.claimOnlyIds;
    if(ctx.executorTicket)patch.executorTicket=ctx.executorTicket;}
   update(ctx,{phase,finishedAt:now(),waitingFor:null,...patch});if(active===ctx)active=null;}
  function waiting(ctx,q){update(ctx,{phase:ctx.cancel?'cancelling':'queued',waitingFor:q.blocked||q.active||'queue'});}
  async function once(ctx,action,extra){await confirmed(ctx);if(ctx.cancel&&action!=='cancelJobBatch')return {cancelled:true};try{return await send(action,ctx.scope,{...extra,batchId:ctx.id});}catch(e){
   // A dispatch may have been accepted before its post-check failed. Never repeat it.
   if(!transient(e))throw e;await confirmed(ctx);const r=proof(ctx),step=action==='startAutoJobs'?r?.execution:r?.refresh;
   if(!step?.ticket)throw error('PAGE_JOB_START_UNCONFIRMED');return {queued:'queued',queueResult:'queued',networkTicket:step.ticket};
  }}
  async function begin(expected,selection,fresh=null){
   if(active||admitting)throw error('PAGE_JOB_BATCH_RUNNING');admitting=true;
   try{const scope=await check(expected);net(scope);const data=await read(keys);await check(scope);
    if(data.autoFinishAllJobsEnabled===true)throw error('PAGE_JOB_LOOP_ENABLED');
    if(executorStatus(net(scope),scope,data.autoJobsRunning)!=='idle'||
       (fresh&&(data.autoRunMarketJobsEnabled===false||busy())))throw error('PAGE_JOB_ALREADY_RUNNING');
    if(fresh&&(!Array.isArray(fresh.markets)||!fresh.markets.length||fresh.markets.some(k=>!Object.hasOwn(markets,k))||!Number.isFinite(fresh.after)||!Array.isArray(fresh.jobIds)))throw error('PAGE_JOB_REFRESH_UNCONFIRMED');
    const selected=resolveTypes(selection===undefined?data.autoFinishAllJobTypes:selection);if(!selected.length)throw error('PAGE_JOB_TYPES_EMPTY');
    const ctx={id:String(++serial),scope,cancel:false,fresh};active=ctx;state={id:ctx.id,scope,source:fresh?'auto-market':'manual',phase:'queued',startedAt:now(),total:0,done:0,processed:0};publish();
    void run(ctx,selected).catch(e=>finish(ctx,e.code==='PAGE_CHANGED'?'cancelled':'blocked',{
     code:e.code||e.message||'PAGE_JOB_BATCH_UNCONFIRMED',noDispatch:!ctx.startRequested
    }));
    return {phase:'queued',id:ctx.id};
   }finally{admitting=false;}
  }
  async function run(ctx,selection){
   const scope=ctx.scope;let data,refresh;
   if(!ctx.fresh){const reply=await once(ctx,'refreshAllMarketsSeq',{skipLots:true});if(reply.cancelled){finish(ctx,'cancelled');return;}
   if(!['started','queued'].includes(reply.queued)||!reply.networkTicket)throw error('PAGE_JOB_REFRESH_UNCONFIRMED');
   while(active===ctx){await confirmed(ctx);const q=net(scope),r=proof(ctx);refresh=r?.refresh;
    if(!refresh||refresh.ticket!==reply.networkTicket)throw error('PAGE_JOB_REFRESH_UNCONFIRMED');
    if(ctx.cancel&&(refresh.cancelled||refresh.finishedAt)){finish(ctx,'cancelled');return;}
    if(refresh.finishedAt)break;
    if(refresh.startedAt){update(ctx,{phase:ctx.cancel?'cancelling':'refreshing',waitingFor:null});if(now()-refresh.startedAt>refreshMs)throw error('PAGE_JOB_REFRESH_UNCONFIRMED');}
    else {if(!q.waiting?.some(t=>t.id===refresh.ticket&&t.type==='job-batch-refresh'))throw error('PAGE_JOB_REFRESH_UNCONFIRMED');waiting(ctx,q);}await sleep(500);
   }
   }else refresh={startedAt:ctx.fresh.after};
   data=await dataFor(ctx);if(ctx.cancel){finish(ctx,'cancelled');return;}
   if(data.autoFinishAllJobsEnabled===true)throw error('PAGE_JOB_LOOP_ENABLED');
   const selected=collect(data,selection,refresh.startedAt,now(),scope.documentId);
   if(ctx.fresh){
    const admitted=new Set(ctx.fresh.jobIds),claimOnly=new Set(ctx.fresh.claimOnlyIds||[]);
    // Revalidate the market snapshot after the runner reserved coverage. A delayed
    // OPEN row must never turn a previously taken job into a second deposit.
    const expected=Array.isArray(ctx.fresh.admissions)?new Map(ctx.fresh.admissions.map(x=>[x.id,x])):null;
    selected.jobs=selected.jobs.filter(j=>{
     if(!ctx.fresh.markets.includes(j.marketKey)||!admitted.has(j.jobId)||
        (claimOnly.has(j.jobId)&&!(j.alreadyTaken&&j.canComplete)))return false;
     if(!expected)return true;
     const sample=expected.get(j.jobId),md=data[markets[j.marketKey].key],proof=data.marketReadProofs?.[j.marketKey];
     return sample?.market===j.marketKey&&String(md?.nextJobsResetAt||'')===sample.reset&&
       proof?.at>=sample.after&&(!sample.retry||proof.complete===true)&&
       (j.canComplete||sample.taken===j.alreadyTaken);
    });
    selected.freshMarkets=selected.freshMarkets.filter(k=>ctx.fresh.markets.includes(k));
   }
   if(!selected.freshMarkets.length)throw error('PAGE_JOB_REFRESH_UNCONFIRMED');
   update(ctx,{total:selected.jobs.length,markets:selected.freshMarkets,unreadMarkets:(ctx.fresh?ctx.fresh.markets:Object.keys(markets)).filter(x=>!selected.freshMarkets.includes(x))});
   if(!selected.jobs.length){
    finish(ctx,'complete',{done:0,heldCount:ctx.fresh?0:selected.heldCount,
     ...(!ctx.fresh&&selected.lockedCount?{lockedCount:selected.lockedCount,unlockAt:selected.unlockAt}:{}),
     summary:{done:0,failed:0,skipped:0}});
    return;
   }
   ctx.dispatchedIds=selected.jobs.map(job=>job.jobId);
   ctx.claimOnlyIds=selected.jobs.filter(job=>job.canComplete).map(job=>job.jobId);
   ctx.startRequested=true;
   const accepted=await once(ctx,'startAutoJobs',{jobs:selected.jobs,settings:{skipFinalRefresh:true,singleBatch:true},...(ctx.fresh?{freshMarketRead:{markets:selected.freshMarkets,after:refresh.startedAt}}:{})});if(accepted.cancelled){finish(ctx,'cancelled');return;}
   if(!['started','queued'].includes(accepted.queueResult)||!accepted.networkTicket)throw error('PAGE_JOB_START_UNCONFIRMED');
   // Stop can arrive during command acknowledgement; cancel only this batch's ticket.
   if(ctx.cancel)await once(ctx,'cancelJobBatch',{});
   const ids=new Set(selected.jobs.map(x=>x.jobId));let observed=false,settlingAt=null;
   while(active===ctx){
    let q=queue(),execution=proof(ctx)?.execution;
    // The current executor's tracker is received in this document before persistence.
    // Only its accepted, still-owned ticket can replace a status read.
    const liveTracker=same(q,scope)&&q.active==='auto-jobs'&&q.running?.id===accepted.networkTicket&&
     execution?.ticket===accepted.networkTicket&&execution.acceptedAt&&Array.isArray(execution.tracker)&&canObserve(scope);
    if(liveTracker)data=null;
    else{
     data=await dataFor(ctx,monitorKeys);
     q=net(scope);
     execution=proof(ctx)?.execution;
    }
    if(!execution||execution.ticket!==accepted.networkTicket)throw error('PAGE_JOB_START_UNCONFIRMED');
    const rows=[...new Map((execution.tracker||[]).filter(x=>ids.has(x?.jobId)).map(x=>[x.jobId,x])).values()],done=rows.filter(x=>x.status==='done').length,processed=rows.filter(x=>finalResults.has(x.status)).length;
    if(execution.startedAt||execution.finishedAt){observed=true;ctx.executorTicket=execution.ticket;}
    if(!observed&&!execution.cancelled&&!q.waiting?.some(t=>t.id===execution.ticket&&t.type==='auto-jobs'))throw error('PAGE_JOB_START_UNCONFIRMED');
    const ownActive=q.running?.id===execution.ticket&&q.active==='auto-jobs';
    const running=!!data?.autoJobsRunning;
    const slowAck=ownActive&&!execution.acceptedAt&&!running&&now()-(execution.dispatchedAt||execution.startedAt)>startMs;
    const current=observed&&!execution.finishedAt?rows.find(row=>row.status==='running'):null;
    update(ctx,{phase:ctx.cancel?'cancelling':execution.waitingFor==='minigame'?'waiting-minigame':!observed?'queued':slowAck?'waiting-ack':running||ownActive?'running':'finishing',leaseExpired:ownActive&&q.blocked==='lease-expired',done,processed,results:rows.map(x=>resultRow(execution.finishedAt&&x.untouched&&x.status==='pending'?{...x,status:'not-started'}:x)),
     batchStartedAt:execution.batchStartedAt??null,current:current?.name||null,currentStartedAt:current?.executionStartedAt??null,waitingFor:observed?null:q.blocked||q.active||'queue'});
    if(execution.error){update(ctx,{reason:execution.reason});throw error(execution.error);}
    if(execution.cancelled||execution.finishedAt){
     if(ownActive){await sleep(500);continue;}
     const terminal=rows.filter(x=>finalResults.has(x.status));
     if(!ctx.cancel&&terminal.length!==ids.size){if(settlingAt===null)settlingAt=now();if(now()-settlingAt<5000){update(ctx,{phase:'finishing'});await sleep(500);continue;}}
     finish(ctx,ctx.cancel?'cancelled':terminal.length===ids.size?'complete':'unconfirmed',{recoveryStopped:execution.recoveryRequested===true,summary:{done,failed:rows.filter(x=>x.status==='failed').length,skipped:rows.filter(x=>['skipped','bugged'].includes(x.status)).length}});return;
    }
    if(execution.startedAt&&!running&&!ownActive&&now()-execution.startedAt>startMs)throw error('PAGE_JOB_START_UNCONFIRMED');
    await sleep(1000);
   }
  }
  async function stop(expected){const scope=await check(expected),ctx=active;if(!ctx||!same(ctx.scope,scope))throw error('PAGE_JOB_NOT_RUNNING');ctx.cancel=true;update(ctx,{phase:'cancelling'});if(!proof(ctx)){finish(ctx,'cancelled');return {phase:'requested'};}await once(ctx,'cancelJobBatch',{});return {phase:'requested'};}
  return Object.freeze({begin,beginAfterRefresh:(scope,fresh)=>begin(scope,undefined,fresh),stop,status:snapshot,publish,subscribe:fn=>{listeners.add(fn);publish();return()=>listeners.delete(fn);}});
 }
 function reputationState(rep) {
  const progress=rep?.progress,required=rep?.requiredReputation;
  const known=Number.isFinite(progress)&&progress>=0&&Number.isFinite(required)&&required>0;
  const max=rep?.isMaxLevel===true;
  const restricted=rep?.isLevelLocked===true&&!max;
  return {known,restricted,locked:restricted&&known&&progress>=required,max,
   percent:known?Math.min(100,Math.floor(progress/required*100)):0};
 }
 root.Cor3JobBatchFactory=Object.freeze({create,collect,gameLockFilter,reputationState,marketJobRows,verifiedJobsAt,resolveTypes,types,markets,keys,
  isActivePhase:phase=>activePhases.has(phase),resultStatus,resultDelay,executorStatus});
})(globalThis);
