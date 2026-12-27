/* Account-scoped fresh-market rounds. Reuse the page queue; never refresh from this runner. */
(function(root){'use strict';
 const seenKey='autoMarketJobsSeenV1',flag='autoRunMarketJobsEnabled';
 const same=(a,b)=>a&&b&&a.accountId===b.accountId&&a.documentId===b.documentId;
 const terminal=new Set(['done','failed','skipped','bugged']);
 const readFailures=new Set(['PAGE_BINDING_UNAVAILABLE','CENTER_STORE_UNAVAILABLE','CENTER_STORE_TIMEOUT']);
 const isolated=batch=>['blocked','unconfirmed'].includes(batch?.phase)&&!batch.executorActive&&
  Number.isFinite(batch.finishedAt)&&Array.isArray(batch.dispatchedIds)&&batch.total>0&&
  batch.dispatchedIds.length===batch.total&&batch.dispatchedIds.every(id=>typeof id==='string'&&id)&&
  new Set(batch.dispatchedIds).size===batch.total;
 const settled=batch=>isolated(batch)||!batch||['complete','cancelled'].includes(batch.phase)||
  (batch.phase==='blocked'&&batch.noDispatch===true&&Number.isFinite(batch.finishedAt))||
  (batch.phase==='unconfirmed'&&batch.recoveryStopped===true);
 const sameRetries=(a,b)=>(a?.retriedIds?.length||0)===(b?.retriedIds?.length||0)&&(!a.retriedIds?.length||a.retriedIds.every((id,i)=>id===b.retriedIds[i]));
 const sameCoverage=(a,b)=>a?.reset===b.reset&&a?.at===b.at&&Array.isArray(a.ids)&&
  sameRetries(a,b)&&a.ids.length===b.ids.length&&a.ids.every((id,index)=>id===b.ids[index])&&
  (a.readyIds?.length||0)===(b.readyIds?.length||0)&&(!a.readyIds?.length||a.readyIds.every((id,i)=>id===b.readyIds[i]));
 function freshPools(data,scope,now){
  const pools={};
  const gameLocked=root.Cor3JobBatchFactory.gameLockFilter(data,now);
  const held=new Set(Array.isArray(data.autoJobsUnconfirmedIds)?data.autoJobsUnconfirmedIds:[]);
  for(const [key,m]of Object.entries(root.Cor3JobBatchFactory.markets)){
   const md=data[m.key],proof=data.marketReadProofs?.[key];
   const after=root.Cor3JobBatchFactory.verifiedJobsAt(md,data[m.at],proof,scope.documentId,now);
   if(after===null)continue;
   const reset=String(md.nextJobsResetAt||''),deadline=Date.parse(reset);
   if(Number.isFinite(deadline)&&deadline<=now)continue;
   const ids=[],readyIds=[],retryIds=[];
   const deferred=new Map();
   if(Array.isArray(data.autoJobsCooldownsV1)){
    for(const item of data.autoJobsCooldownsV1){
     if(item?.market===key&&item.reset===reset&&typeof item.taken==='boolean'&&Number.isFinite(item.until)&&
        item.until>0&&item.until<deadline)deferred.set(item.id,item);
    }
   }
   for(const {job,status} of root.Cor3JobBatchFactory.marketJobRows(md,now,m.id).current){
    if(held.has(job.id)&&status!=='ready')continue;
    if(gameLocked(job,status,after,proof.complete))continue;
    const delay=deferred.get(job.id);
    if(status==='ready')readyIds.push(job.id);
    else if(delay){
     // History can be evicted before the cooldown expires. A stale offer is never a new job.
     if(proof.complete!==true||delay.until>after||delay.until>now||delay.taken!==(status==='taken'))continue;
     retryIds.push(job.id);
    }
    ids.push(job.id);
   }
   pools[key]={reset,ids:ids.sort(),readyIds:readyIds.sort(),retryIds:retryIds.sort(),after};
  }
  return pools;
 }
 function changed(previous,pool){
  if(!previous||previous.reset!==pool.reset)return true;
  const seen=new Set(previous.ids||[]),claimed=new Set(previous.readyIds||[]);
  const retried=new Set(previous.retriedIds||[]);
  return pool.retryIds?.some(id=>!retried.has(id))||pool.ids.some(id=>!seen.has(id))||pool.readyIds?.some(id=>!claimed.has(id))===true;
 }
 function create({scope,check,read,claim,begin,batch,queue,allowed,busy=()=>false,log=()=>{},now=()=>Date.now(),setTimer=setTimeout,clearTimer=clearTimeout}={}){
  let enabled=false,timer=null,timerAt=null,flight=null,deferredAt=null,generation=0,state=null,pendingCoverage=null,readRetry=null;
  const update=(s,phase,extra={})=>{const next={scope:s?{...s}:null,phase,...extra};if(state?.phase!==phase||JSON.stringify(state?.markets)!==JSON.stringify(extra.markets))log('market.auto.'+phase,phase,extra);state=next;};
  function earliestRead(s,at){
   if(!readRetry||!s)return at;
   if(!same(readRetry.scope,s)){readRetry=null;return at;}
   if(at<readRetry.observedAt)readRetry.until=at+Math.max(0,readRetry.until-readRetry.observedAt);
   readRetry.observedAt=at;return readRetry.until;
  }
  function arm(at){if(!enabled)return;const current=now();at=Math.max(at,earliestRead(scope(),current));if(timer!==null&&timerAt<=at)return;if(timer!==null)clearTimer(timer);timerAt=at;timer=setTimer(()=>{timer=null;timerAt=null;void tick();},Math.max(0,at-current));}
  function wake(delay=800){if(!enabled)return;const at=now()+Math.max(0,delay);if(flight){deferredAt=deferredAt===null?at:Math.min(deferredAt,at);return;}arm(at);}
  function waitForQueue(scope){update(scope,'waiting',{owner:'queue',code:'PAGE_QUEUE_UNREAD'});wake(5000);}
  function waitForWork(scope,current,q){
   const manual=!settled(current)&&current?.source==='manual'&&(!q.active||q.active==='job-batch-refresh'||q.active==='auto-jobs');
   const owner=q.blocked||(manual?'manual-batch':q.active)||'queue';
   update(scope,'waiting',{owner});wake(2000);
  }
  function waitForRead(scope,code){
   const at=now();readRetry={scope:{...scope},until:at+5000,observedAt:at};
   update(scope,'waiting-permission',{code});wake(0);
  }
  async function step(gen){
   const s=scope();if(!s||!allowed()){update(s,'waiting-permission');return;}
   if(pendingCoverage&&!same(pendingCoverage.scope,s))pendingCoverage=null;
   const at=now();if(earliestRead(s,at)>at){wake(0);return;}readRetry=null;
   const valid=async()=>{if(!enabled||gen!==generation||!same(s,scope())||!allowed())throw Error('PAGE_CHANGED');await check(s);if(!enabled||gen!==generation||!same(s,scope())||!allowed())throw Error('PAGE_CHANGED');};
   const q=queue();if(!q){waitForQueue(s);return;}if(!same(q,s))throw Error('PAGE_CHANGED');
   const current=batch(s);
   if(!settled(current)&&['blocked','unconfirmed'].includes(current?.phase)){update(s,'review',{code:current.code});return;}
   if(!settled(current)||q?.active||q?.queued?.length||q?.blocked||busy()){
    waitForWork(s,current,q);return;
   }
   let data;
   try{
    await valid();
    data=await read([...root.Cor3JobBatchFactory.keys,flag,seenKey]);
    await valid();
    if(pendingCoverage){
     const {previous,patch}=pendingCoverage;
     const restore=Object.fromEntries(Object.entries(patch).filter(([name,entry])=>sameCoverage(data[seenKey]?.[name],entry))
      .map(([name])=>[name,previous[name]]));
     if(Object.keys(restore).length){
      await claim(restore,s);await valid();
      data={...data,[seenKey]:{...data[seenKey],...restore}};
     }
     pendingCoverage=null;
    }
   }catch(e){
    const code=e.code||e.message;
    if(enabled&&gen===generation&&same(s,scope())&&allowed()&&readFailures.has(code)){
     waitForRead(s,code);return;
    }
    throw e;
   }
   if(data[flag]===false){update(s,'off');return;}
   if(data.autoFinishAllJobsEnabled===true){update(s,'legacy-loop');return;}
   const latestQueue=queue();if(!latestQueue){waitForQueue(s);return;}if(!same(latestQueue,s))throw Error('PAGE_CHANGED');
   const latest=batch(s);
   if(!settled(latest)||data.autoJobsRunning===true||latestQueue?.active||latestQueue?.queued?.length||latestQueue?.blocked||busy()){
    waitForWork(s,latest,latestQueue);return;
   }
   // A missing outcome must not freeze unrelated markets. Reserve old IDs with
   // the usual durable coverage, but never submit them as new work.
   const quarantine=isolated(latest)&&!latest.recoveryStopped;
   const afterFailedRead=quarantine?latest.finishedAt+1:latest?.phase==='blocked'?latest.finishedAt:-Infinity;
   const all=freshPools(data,s,now()),seen=data[seenKey]||{},pools=Object.fromEntries(Object.entries(all).filter(([k,p])=>p.after>=afterFailedRead&&changed(seen[k],p)));
   const markets=Object.keys(pools);if(!markets.length){update(s,'idle');return;}
   const after=Math.min(...Object.values(pools).map(p=>p.after));
   const outcomes=[...(data.autoJobsCompletedResults||[]),...(data.autoJobsTracker||[])].filter(x=>terminal.has(x.status));
   const attempted=new Set(outcomes.map(x=>x.jobId));
   const protectedIds=new Set(outcomes.filter(x=>x.status!=='skipped').map(x=>x.jobId));
   if(quarantine){
    const withheld=new Set(latest.dispatchedIds);
    // A later verified delivery is distinct from taking the job. Never retry a previous delivery.
    if(Array.isArray(latest.claimOnlyIds)){
     const claims=new Set(latest.claimOnlyIds);
     for(const pool of Object.values(pools))for(const id of pool.readyIds)if(!claims.has(id))withheld.delete(id);
    }
    for(const id of withheld){attempted.add(id);protectedIds.add(id);}
   }
   // A changed market does not invalidate earlier admissions of sibling offers.
   // Claim-only transitions are a separate, one-way action in the same reset.
   const requests=new Map();
   const patch=Object.fromEntries(Object.entries(pools).map(([k,p])=>{
    const prior=seen[k]?.reset===p.reset?seen[k]:null;
    const covered=new Set(prior?.ids||[]),claimed=new Set(prior?.readyIds||[]);
    const freshIds=new Set(p.ids.filter(id=>!covered.has(id)));
    const freshClaims=new Set(p.readyIds.filter(id=>!claimed.has(id)));
    const retried=new Set(prior?.retriedIds||[]);
    const retryIds=new Set(p.retryIds.filter(id=>!retried.has(id)));
    requests.set(k,{freshIds,freshClaims,retryIds});
    for(const id of retryIds)retried.add(id);
    return [k,{reset:p.reset,...(retried.size?{retriedIds:[...retried]}:{}),ids:[...new Set([...covered,...p.ids])],readyIds:[...new Set([...claimed,...p.readyIds])],at:now()}];
   }));
   const selected=root.Cor3JobBatchFactory.collect(data,data.autoFinishAllJobTypes,after,now(),s.documentId).jobs.filter(j=>{
    const request=requests.get(j.marketKey);
    if(!request||protectedIds.has(j.jobId))return false;
    if(j.canComplete)return request.freshClaims.has(j.jobId);
    if(request.retryIds.has(j.jobId))return true;
    return !attempted.has(j.jobId)&&request.freshIds.has(j.jobId);
   });
   const jobIds=selected.map(j=>j.jobId),claimOnlyIds=selected.filter(j=>j.canComplete).map(j=>j.jobId);
   const admissions=selected.map(j=>({id:j.jobId,market:j.marketKey,reset:pools[j.marketKey].reset,
    taken:j.alreadyTaken,after:pools[j.marketKey].after,retry:requests.get(j.marketKey).retryIds.has(j.jobId)}));
   const previous=Object.fromEntries(markets.map(k=>[k,seen[k]||null]));
   // Claim before admission. A lost start acknowledgement must not replay the same pool after reload.
   await valid();await claim(patch,s);
   let verified;
   try{await valid();verified=await read([seenKey,flag]);await valid();}
   catch(e){
    const code=e.code||e.message;
    if(!readFailures.has(code)||!same(s,scope()))throw e;
    // No admission has been attempted. Recover only this document's matching reservation on the next readable snapshot.
    pendingCoverage={scope:s,patch,previous};waitForRead(s,code);return;
   }
   if(!markets.every(k=>sameCoverage(verified[seenKey]?.[k],patch[k])))throw Error('PAGE_SAVE_UNCONFIRMED');
   if(verified[flag]===false){await claim(previous,s);await valid();update(s,'off');return;}
   if(!jobIds.length){update(s,'empty',{markets});return;}
   update(s,'admitting',{markets,count:jobIds.length});
   try{const result=await begin(s,{markets,after,jobIds,claimOnlyIds,admissions});await valid();update(s,'submitted',{markets,count:jobIds.length,batchId:result.id});}
   catch(e){
    // Only explicit pre-admission refusals are retryable. Unknown outcomes keep the claim.
    const code=e.code||e.message;
    if(['PAGE_JOB_BATCH_RUNNING','PAGE_JOB_ALREADY_RUNNING','PAGE_QUEUE_UNREAD'].includes(code)){
     await valid();await claim(previous,s);await valid();
     if(code==='PAGE_QUEUE_UNREAD')waitForQueue(s);
     else {update(s,'waiting',{owner:'auto-jobs'});wake(2000);}
     return;
    }
    throw e;
   }
  }
  async function tick(){if(!enabled)return;if(flight){wake();return flight;}if(timer!==null){clearTimer(timer);timer=null;timerAt=null;}const gen=generation;
   flight=step(gen).catch(e=>{if(gen===generation&&enabled)update(scope(),e.message==='PAGE_CHANGED'?'waiting-permission':'review',{code:e.code||e.message||'PAGE_JOB_START_UNCONFIRMED'});});
   try{await flight;}finally{flight=null;if(deferredAt!==null&&enabled){const at=deferredAt;deferredAt=null;arm(at);}}
  }
  return Object.freeze({start(){if(!enabled){enabled=true;++generation;}wake();},stop(){enabled=false;++generation;deferredAt=null;readRetry=null;if(timer!==null)clearTimer(timer);timer=null;timerAt=null;},wake,tick,catchUp(){if(enabled&&!flight&&timer!==null&&timerAt<=now())return tick();},status:()=>state?JSON.parse(JSON.stringify(state)):null});
 }
 root.Cor3AutoMarketFactory=Object.freeze({create,freshPools,changed,seenKey,flag});
})(globalThis);
