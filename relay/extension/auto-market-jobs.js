/* Account-scoped fresh-market rounds. Reuse the page queue; never refresh from this runner. */
(function(root){'use strict';
 const seenKey='autoMarketJobsSeenV1',flag='autoRunMarketJobsEnabled';
 const same=(a,b)=>a&&b&&a.accountId===b.accountId&&a.documentId===b.documentId;
 const terminal=new Set(['done','failed','skipped','bugged']);
 const readFailures=new Set(['PAGE_BINDING_UNAVAILABLE','CENTER_STORE_UNAVAILABLE','CENTER_STORE_TIMEOUT']);
 const settled=batch=>!batch||['complete','cancelled'].includes(batch.phase)||
  (batch.phase==='unconfirmed'&&batch.recoveryStopped===true);
 const sameCoverage=(a,b)=>a?.reset===b.reset&&a?.at===b.at&&Array.isArray(a.ids)&&
  a.ids.length===b.ids.length&&a.ids.every((id,index)=>id===b.ids[index]);
 function freshPools(data,scope,now){
  const pools={};
  for(const [key,m]of Object.entries(root.Cor3JobBatchFactory.markets)){
   const md=data[m.key],proof=data.marketReadProofs?.[key];
   const after=root.Cor3JobBatchFactory.verifiedJobsAt(md,data[m.at],proof,scope.documentId,now);
   if(after===null)continue;
   const reset=String(md.nextJobsResetAt||''),deadline=Date.parse(reset);
   if(Number.isFinite(deadline)&&deadline<=now)continue;
   const ids=[...new Set([...md.jobs,...(md.recentJobs||[])].map(x=>x?.id).filter(x=>typeof x==='string'))].sort();
   pools[key]={reset,ids,after};
  }
  return pools;
 }
 function changed(previous,pool){return !previous||previous.reset!==pool.reset||pool.ids.some(id=>!previous.ids?.includes(id));}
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
    update(s,'waiting',{owner:q?.blocked||q?.active||current?.phase||'minigame'});wake(2000);return;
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
    update(s,'waiting',{owner:latestQueue?.blocked||latestQueue?.active||latest?.phase||'minigame'});wake(2000);return;
   }
   const all=freshPools(data,s,now()),seen=data[seenKey]||{},pools=Object.fromEntries(Object.entries(all).filter(([k,p])=>changed(seen[k],p)));
   const markets=Object.keys(pools);if(!markets.length){update(s,'idle');return;}
   const after=Math.min(...Object.values(pools).map(p=>p.after));
   const attempted=new Set([...(data.autoJobsCompletedResults||[]),...(data.autoJobsTracker||[])].filter(x=>terminal.has(x.status)).map(x=>x.jobId));
   const jobIds=root.Cor3JobBatchFactory.collect(data,data.autoFinishAllJobTypes,after,now(),s.documentId).jobs.filter(j=>markets.includes(j.marketKey)&&!attempted.has(j.jobId)).map(j=>j.jobId);
   const patch=Object.fromEntries(Object.entries(pools).map(([k,p])=>[k,{reset:p.reset,ids:[...new Set([...(seen[k]?.reset===p.reset?seen[k].ids||[]:[]),...p.ids])],at:now()}]));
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
   if(!markets.every(k=>verified[seenKey]?.[k]?.reset===patch[k].reset&&patch[k].ids.every(id=>verified[seenKey]?.[k]?.ids?.includes(id))))throw Error('PAGE_SAVE_UNCONFIRMED');
   if(verified[flag]===false){await claim(previous,s);await valid();update(s,'off');return;}
   if(!jobIds.length){update(s,'empty',{markets});return;}
   update(s,'admitting',{markets,count:jobIds.length});
   try{const result=await begin(s,{markets,after,jobIds});await valid();update(s,'submitted',{markets,count:jobIds.length,batchId:result.id});}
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
  return Object.freeze({start(){if(!enabled){enabled=true;++generation;}wake();},stop(){enabled=false;++generation;deferredAt=null;readRetry=null;if(timer!==null)clearTimer(timer);timer=null;timerAt=null;},wake,tick,status:()=>state?JSON.parse(JSON.stringify(state)):null});
 }
 root.Cor3AutoMarketFactory=Object.freeze({create,freshPools,changed,seenKey,flag});
})(globalThis);
