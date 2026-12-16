/* Account namespaced local cache/preferences; shared code contains no account or key. */
(function(root){'use strict';
 const api=root.chrome||root.browser,raw=api.storage.local;
 const validKey=k=>typeof k==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(k)&&!k.startsWith('center:');
 const privileged=s=>s?.id===api.runtime.id&&['popup.html','devtools-panel.html','devtools-log-viewer.html'].some(p=>s.url===api.runtime.getURL(p)||s.url?.startsWith(api.runtime.getURL(p)+'?'))&&!s.tab?.url?.startsWith('https:');
 let writeTail=Promise.resolve();
 const serialize=fn=>{const next=writeTail.then(fn,fn);writeTail=next.catch(()=>{});return next;};
 const helper='helperMode';
 const dailyLockTtlMs=10*60*1000;
 const interruptedJobHoldMs=60000;
 const enabledDefaults=Object.freeze(['autoDecryptEnabled','autoIceWallEnabled','autoSimpleDecryptEnabled','autoUpdateMarkets','autoDailyHackEnabled','autoRunMarketJobsEnabled']);
 const consoleKey='cor3_console_logs',errorKey='cor3_errors';
 const redactErrors=value=>root.Cor3RunLog?.errorRows(value)??[];
 const safeDiagnostic=(value,max)=>root.Cor3RunLog?.diagnosticMessage(value).slice(0,max)??'[Log redaction unavailable]';
 const redactConsoleArgs=args=>safeDiagnostic(args,2048);
 const validConsoleRow=entry=>entry&&typeof entry.args==='string'&&['background','popup','content'].includes(entry.source)
  &&['log','warn','error'].includes(entry.level)&&typeof entry.timestamp==='string'&&entry.timestamp.length===24&&Number.isFinite(Date.parse(entry.timestamp));
 function redactConsoleRows(rows){
  if(!Array.isArray(rows))return rows===undefined?undefined:[];
  return rows.slice(-5000).filter(validConsoleRow).map(row=>({
   timestamp:row.timestamp,source:row.source,level:row.level,args:redactConsoleArgs(row.args),
   ...(Number.isSafeInteger(row.batchSize)&&row.batchSize>0&&row.batchSize<=128?{batchSize:row.batchSize}:{})
  }));
 }
 const solverStatusKeys=new Set(['decryptSolverStatus','iceWallSolverStatus','simpleDecryptSolverStatus']);
 function sanitizeSolverStatus(value){
  if(value==null)return value;
  if(!root.Cor3RunLog||typeof value.message!=='string')return null;
  const timestamp=Number.isFinite(value.timestamp)&&value.timestamp>0?value.timestamp:0;
  const code=typeof value.code==='string'&&/^[A-Z0-9_]{1,64}$/.test(value.code)?value.code:null;
  return {message:safeDiagnostic(value.message,240),
   level:['info','success','warn','error','debug'].includes(value.level)?value.level:'info',timestamp,...(code?{code}:{})};
 }
 function scrubStored(key,value){
  if(key===consoleKey)return redactConsoleRows(value);
  if(key===errorKey)return redactErrors(value);
  if(Object.hasOwn(summarySources,key)&&value&&typeof value==='object'&&!Array.isArray(value)&&Object.hasOwn(value,'reputation')){
   return {...value,reputation:marketReputation(value.reputation)};
  }
  return solverStatusKeys.has(key)?sanitizeSolverStatus(value):value;
 }
 const marketKeys=['marketData','darkMarketData','soyuzMarketData','usolMarketData'];
 const summarySources=Object.fromEntries(marketKeys.map(k=>[k+'SummaryV1',k]));
 function marketReputation(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const points=n=>Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER?n:null;
  const flag=n=>typeof n==='boolean'?n:null;
  const reputation={
   level:Number.isSafeInteger(value.level)?points(value.level):null,
   progress:points(value.progress),
   requiredReputation:points(value.requiredReputation),
   isLevelLocked:flag(value.isLevelLocked),
   isMaxLevel:flag(value.isMaxLevel)
  };
  return Object.values(reputation).some(field=>field!==null)?reputation:null;
 }
 function summarize(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return;
  return {
   activeJobsCount:root.Cor3CenterBindingFactory?.countActiveJobs(value),
   nextJobsResetAt:typeof value.nextJobsResetAt==='string'?value.nextJobsResetAt:null,
   jobsCount:Array.isArray(value.jobs)?value.jobs.length:0,
   recentJobsCount:Array.isArray(value.recentJobs)?value.recentJobs.length:0,
   reputation:marketReputation(value.reputation)
  };
 }
 let legacyScope=null;
 async function hydrateLegacySummaries(data,keys,needed,prefix,binding){
  const stamp=JSON.stringify([binding.windowId,binding.tabId,binding.accountId,binding.documentId,binding.url,binding.epoch]);
  if(legacyScope?.stamp!==stamp)legacyScope={stamp,prefix,entries:new Map()};
  const {entries}=legacyScope;
  const requested=new Set(keys),fallbacks=new Map(),unread=[];
  for(const key of needed){
   const source=summarySources[key];
   if(requested.has(source))fallbacks.set(key,summarize(data[prefix+source])??null);
   else if(entries.has(key))fallbacks.set(key,entries.get(key));
   else unread.push(key);
  }
  if(unread.length){
   const batch=Promise.resolve().then(()=>raw.get(unread.map(key=>prefix+summarySources[key])));
   for(const key of unread){
    const pending=batch.then(values=>summarize(values[prefix+summarySources[key]])??null);
    entries.set(key,pending);
    fallbacks.set(key,pending);
    pending.catch(()=>{if(entries.get(key)===pending)entries.delete(key);});
   }
  }
  await Promise.all([...fallbacks].map(async ([key,pending])=>{
   const fallback=await pending;
   const name=prefix+key,existing=data[name];
   if(existing)data[name]={...existing,reputation:fallback?.reputation??null};
   else if(fallback)data[name]=fallback;
  }));
 }
 function invalidateLegacySummaries(keys){
  if(!legacyScope)return;
  const {prefix,entries}=legacyScope;
  for(const key of keys){
   if(!key.startsWith(prefix))continue;
   const local=key.slice(prefix.length);
   entries.delete(Object.hasOwn(summarySources,local)?local:local+'SummaryV1');
  }
 }
 const childReadable=new Set(['autoSimpleDecryptEnabled','simpleDecryptSolverStatus']);
 async function verifyFrame(tabId,frameId,documentId,browserDocumentId){
  let timer;
  try{
   const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('CENTER_STORE_TIMEOUT')),2500);});
   const request=api.scripting.executeScript({target:{tabId,frameIds:[frameId]},func:()=>globalThis.Cor3Automation?.contentDocumentId});
   const frames=await Promise.race([request,deadline]);
   if(frames?.length!==1||frames[0].frameId!==frameId||frames[0].result!==documentId||
       (browserDocumentId&&frames[0].documentId!==browserDocumentId))throw Error('CENTER_STORE_UNBOUND');
  }finally{clearTimeout(timer);}
 }
 async function dispatch(op,value,sender,documentId,uiBinding){
  const binding=root.Cor3CenterBinding,internal=sender===undefined,expected=binding.snapshot(),ui=privileged(sender);
  if(ui&&!binding.isCurrent(uiBinding))throw Error('CENTER_UI_REOPEN_REQUIRED');
  let child=false;
  if(!internal&&!ui&&!binding.matchesTopFrame(sender,documentId,expected)){
    let u;try{u=new URL(sender?.url)}catch{}
    if(!expected||sender?.id!==api.runtime.id||sender.tab?.id!==expected.tabId||
       (sender.documentLifecycle!==undefined&&sender.documentLifecycle!=='active')||
       !Number.isSafeInteger(sender.frameId)||sender.frameId<=0||!u||u.protocol!=='https:'||
       u.hostname!=='svc-corie.cor3.gg'||!u.pathname.startsWith('/games/simple-hack')||
       u.port||u.username||u.password||typeof documentId!=='string'||!/^[a-f0-9]{32}$/.test(documentId))throw Error('CENTER_STORE_UNBOUND');
    const keys=typeof value==='string'?[value]:Array.isArray(value)?value:value&&typeof value==='object'?Object.keys(value):[];
    const canRead=op==='get'&&keys.length>0&&keys.every(k=>childReadable.has(k));
    const canWriteStatus=op==='set'&&keys.length===1&&keys[0]==='simpleDecryptSolverStatus';
    if(op!=='scope'&&!canRead&&!canWriteStatus)throw Error('CENTER_STORE_UNBOUND');
    child=true;
  }
  const helperRead=op==='get'&&value===helper;
  if(internal&&helperRead)return raw.get(helper);
  if(!expected||!binding.isCurrent(expected))throw Error('CENTER_STORE_UNBOUND');
  const verifyChild=async()=>{
   if(!child)return;
   await verifyFrame(expected.tabId,sender.frameId,documentId,sender.documentId);
   if(!binding.isCurrent(expected))throw Error('CENTER_STORE_UNBOUND');
  };
  if(op==='scope'){
   if(!await binding.resolve()||!binding.isCurrent(expected))throw Error('CENTER_STORE_UNBOUND');
   await verifyChild();
   return {accountId:expected.accountId,...(child?{child:true}:{})};
  }
  const b=expected;
  const prefix='center:'+b.accountId+':';
  const execute=()=>binding.guard(b.tabId,async()=>{await verifyChild();
   if(op==='get'){
    const keys=value===null||value===undefined?null:typeof value==='string'?[value]:Array.isArray(value)?value:Object.keys(value);
    if(keys&&(!keys.every(validKey)||keys.length>1000))throw Error('CENTER_STORE_KEYS');
    const data=await raw.get(keys===null?null:keys.map(k=>k===helper?helper:prefix+k));const result={};
    // Old summaries may be absent or lack the reputation field. This read does not migrate stored data.
    const needsSummary=(keys||[]).filter(k=>{
     if(!Object.hasOwn(summarySources,k))return false;
     const name=prefix+k,summary=data[name];
     return !Object.hasOwn(data,name)||(summary&&typeof summary==='object'&&!Object.hasOwn(summary,'reputation'));
    });
    if(needsSummary.length){
     if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
     await hydrateLegacySummaries(data,keys,[...new Set(needsSummary)],prefix,b);
    }
    if(keys===null){for(const [k,v]of Object.entries(data))if(k.startsWith(prefix))result[k.slice(prefix.length)]=scrubStored(k.slice(prefix.length),v);for(const k of enabledDefaults)if(!Object.hasOwn(result,k))result[k]=true;}
    else for(const k of keys){const pk=k===helper?helper:prefix+k;if(Object.hasOwn(data,pk))result[k]=scrubStored(k,data[pk]);else if(enabledDefaults.includes(k))result[k]=true;else if(value&&typeof value==='object'&&!Array.isArray(value)&&Object.hasOwn(value,k))result[k]=value[k];}return result;
   }
   if(op==='reconcileStashSort'){
    if(internal||ui||child||!value||!Number.isSafeInteger(value.pageStartedAt)||!Number.isSafeInteger(value.proofAt))
     throw Error('CENTER_STASH_SORT_SCOPE');
    const flag=prefix+'stashSorting',progressKey=prefix+'stashSortProgress';
    const state=await raw.get([flag,progressKey,helper]);
    if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
    const progress=state[progressKey],now=Date.now();
    const at=progress?.updatedAt??progress?.startedAt;
    const freshProof=value.pageStartedAt>0&&value.pageStartedAt<=value.proofAt&&
     value.proofAt<=now&&now-value.proofAt<=5000;
    const interrupted=Number.isFinite(at)&&at>0&&at<value.pageStartedAt&&
     ['planning','moving'].includes(progress?.phase)&&progress.documentId!==b.documentId;
    if(state[helper]===true||state[flag]!==true||!freshProof||!interrupted)return {cleared:false};
    await raw.set({[flag]:false,[progressKey]:null,[prefix+'stashSortNotice']:null});
    return {cleared:true};
   }
   if(op==='rewardSaleIntent'){
    if(internal||ui||child||!value||!['reserve','release'].includes(value.action)||
       typeof value.messageId!=='string'||!/^[a-z0-9_-]{1,100}$/i.test(value.messageId)||
       typeof value.token!=='string'||!/^relay-sale-[a-f0-9-]{36}$/i.test(value.token))
      throw Error('CENTER_REWARD_SALE_SCOPE');
    const key=prefix+'expeditionRewardSale:'+value.messageId;
    const optIn=prefix+'autoSellForExpeditionRewards';
    const state=await raw.get([key,optIn,helper]);
    if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
    const existing=state[key];
    if(value.action==='release'){
     const owned=existing?.token===value.token&&existing.documentId===b.documentId;
     if(owned)await raw.remove([key]);
     return {released:owned};
    }
    if(typeof value.itemId!=='string'||!value.itemId.trim()||value.itemId.length>160||
       !Number.isSafeInteger(value.quantity)||value.quantity<1||value.quantity>5)
      throw Error('CENTER_REWARD_SALE_VALUE');
    if(existing||state[helper]===true||state[optIn]!==true)return {reserved:false};
    await raw.set({[key]:{itemId:value.itemId,quantity:value.quantity,at:Date.now(),token:value.token,documentId:b.documentId}});
    return {reserved:true};
   }
   if(op==='appendError'){
    if(child)throw Error('CENTER_STORE_UNBOUND');
    const [entry]=redactErrors([value]);
    if(!entry)throw Error('CENTER_LOG_ENTRY');
    const key=prefix+errorKey;
    const saved=(await raw.get(key))[key];
    if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
    await raw.set({[key]:[...redactErrors(saved).slice(-199),entry]});
    return {};
   }
   if(op==='appendConsole'){
    if(child||!Array.isArray(value)||!value.length||value.length>128)throw Error('CENTER_LOG_BATCH');
    const key=prefix+consoleKey;
    const batch=value.map(entry=>{
     if(!validConsoleRow(entry)||entry.args.length>2048)throw Error('CENTER_LOG_ENTRY');
     return {timestamp:entry.timestamp,source:entry.source,level:entry.level,args:redactConsoleArgs(entry.args)};
    });
    const saved=(await raw.get(key))[key];
    if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
    const cutoff=new Date(Date.now()-8*3600000).toISOString();
    const history=Array.isArray(saved)?saved:[];
    let budget=1024*1024;
    const entries=history.concat(batch);
    let at=entries.length;
    while(at>0 && entries.length-at<5000){
     const row=entries[at-1];
     if(typeof row?.args!=='string'||row.timestamp<cutoff)break;
     // Bound UTF-8 storage conservatively even for non-ASCII console output.
     budget-=120+row.args.length*3;
     if(budget<0)break;
     at--;
    }
    batch[batch.length-1].batchSize=batch.length;
    await raw.set({[key]:entries.slice(at)});
    return {};
   }
   if(op==='daily'){
    if(internal||ui||child||!value||!['acquire','release','schedule'].includes(value.action))throw Error('CENTER_DAILY_SCOPE');
    const lockKey=prefix+'dailyHackRunLock', enabledKey=prefix+'autoDailyHackEnabled';
    const enabled=state=>state[helper]!==true&&(!Object.hasOwn(state,enabledKey)||state[enabledKey]===true);
    if(value.action==='schedule'){
     if(!Number.isFinite(value.at)||value.at<=0)throw Error('CENTER_DAILY_SCHEDULE');
     const state=await raw.get([enabledKey,helper]);
     if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
     if(!enabled(state))return {scheduled:false};
     await raw.set({[prefix+'dailyHackNextCheckAt']:value.at});
     return {scheduled:true};
    }
    if(typeof value.owner!=='string'||!/^daily-[0-9]+-[0-9]+-[a-z0-9]{1,24}$/.test(value.owner))throw Error('CENTER_DAILY_OWNER');
    const state=await raw.get([lockKey,enabledKey,helper]);
    if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
    const lock=state[lockKey];
    const owned=lock?.owner===value.owner&&lock.tabId===b.tabId&&lock.documentId===b.documentId;
    if(value.action==='release'){
     if(owned)await raw.remove([lockKey]);
     return {released:owned};
    }
    if(!enabled(state))return {acquired:false,disabled:true};
    if(owned)return {acquired:true};
    const now=Date.now();
    const ageMs=Number.isFinite(lock?.startedAt)?Math.max(0,now-lock.startedAt):dailyLockTtlMs;
    if(lock&&ageMs<dailyLockTtlMs){
     const scoped=Number.isSafeInteger(lock.tabId)&&typeof lock.documentId==='string';
     let ownerGone=scoped&&lock.tabId===b.tabId&&lock.documentId!==b.documentId;
     if(scoped&&lock.tabId!==b.tabId){
      try {
       const tabs=await api.tabs.query({});
       ownerGone=Array.isArray(tabs)&&tabs.some(tab=>tab.id===b.tabId)&&!tabs.some(tab=>tab.id===lock.tabId);
      } catch { /* An unreadable tab list leaves the preceding lease in place. */ }
     }
     if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
     if(!ownerGone)return {acquired:false,ageMs,retryInMs:Math.min(120000,dailyLockTtlMs-ageMs)};
    }
    await raw.set({[lockKey]:{owner:value.owner,tabId:b.tabId,documentId:b.documentId,startedAt:now}});
    return {acquired:true};
   }
   if(op==='recordMarketJobs'){
    if(internal||ui||child||!marketKeys.includes(value?.key)||!Array.isArray(value.market?.jobs)||
       !Array.isArray(value.market.recentJobs)||value.jobsReadId!==value.market.relayJobsReadId||
       !Number.isSafeInteger(value.jobsReadId)||value.jobsReadId<1)throw Error('CENTER_STORE_KEYS');
    const key=prefix+value.key,proofKey=prefix+'marketReadProofs',heldKey=prefix+'autoJobsUnconfirmedIds';
    const observedKey=prefix+'autoJobsUnconfirmedAt',seenKey=prefix+'autoMarketJobsSeenV1';
    const dispatchKey=prefix+'autoJobsDispatch',runningKey=prefix+'autoJobsRunning';
    const historyKey=prefix+'autoJobsCompletedResults',trackerKey=prefix+'autoJobsTracker';
    const state=await raw.get([proofKey,heldKey,observedKey,dispatchKey,runningKey]);
    if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
    const market=value.market,marketName=['home','dark','soyuz','usol'][marketKeys.indexOf(value.key)];
    const previous=state[proofKey]?.[marketName];
    if(previous?.documentId===b.documentId&&previous.jobsReadId>=value.jobsReadId)return {saved:false};
    const at=value.jobsReadId,now=Date.now();
    if(at>now+1000||now-at>45000)return {saved:false};
    const proof={status:'ok',at,documentId:b.documentId,jobsReadId:at};
    const patch={
     [key]:market,[key+'UpdatedAt']:at,[key+'SummaryV1']:summarize(market),
     [proofKey]:{...state[proofKey],[marketName]:proof}
    };
    if(marketName!=='home')patch[prefix+value.key.replace(/Data$/,'Available')]=true;
    const held=state[heldKey],reset=Date.parse(market.nextJobsResetAt),heldAt=state[observedKey];
    let reopened=0;
    // A complete later list can prove the job remained available. A conflicting
    // recent job, pending dispatch, or recorded result keeps its protection.
    if(value.hasRecentJobs===true&&reset>now&&Array.isArray(held)&&held.length&&
       !state[dispatchKey]&&state[runningKey]!==true&&(!Number.isFinite(heldAt)||at-heldAt>=interruptedJobHoldMs)){
     const related=await raw.get([seenKey,historyKey,trackerKey]);
     if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
     const blocked=new Set(market.recentJobs.map(row=>row?.id));
     for(const key of [historyKey,trackerKey]){
      for(const row of Array.isArray(related[key])?related[key]:[]){
       if(['done','failed','skipped','bugged'].includes(row?.status))blocked.add(row.jobId);
      }
     }
     const remove=new Set(held);
     const open=new Set(market.jobs.filter(row=>{
      if(!row||!remove.has(row.id)||blocked.has(row.id)||row.isCompleted||row.isExpired||(row.marketId&&row.marketId!==market.market?.id)||
         (row.status!=null&&row.status!=='OPEN'&&row.status!=='AVAILABLE'))return false;
      const deadline=new Date(row.expiresAt||row.deadline).getTime();
      return !Number.isFinite(deadline)||deadline>now;
     }).map(row=>row.id));
     // The latest market snapshot can also settle a stale, interrupted
     // tracker. Preserve the original batch timestamp and never infer a
     // result from an absent row or turn a TAKEN job into an offer.
     const tracker=related[trackerKey];
     if(Array.isArray(tracker)){
      const terminal=new Map(),conflicts=new Set();
      for(const row of market.recentJobs){
       if(!remove.has(row?.id))continue;
       if(row.marketId&&row.marketId!==market.market?.id){conflicts.add(row.id);continue;}
       const result=row.status==='COMPLETED'?'done':row.status==='FAILED'?'failed':null;
       if(!result||(terminal.has(row.id)&&terminal.get(row.id)!==result))conflicts.add(row.id);
       else terminal.set(row.id,result);
      }
      const settled=new Set();
      const updated=tracker.map(row=>{
       if(!row||!['pending','running','not-started'].includes(row.status)||
          (row.marketKey&&row.marketKey!==marketName)||conflicts.has(row.jobId))return row;
       if(terminal.has(row.jobId)){
        settled.add(row.jobId);
        return {...row,status:terminal.get(row.jobId),error:null};
       }
       if(open.has(row.jobId)&&row.status==='pending'&&row.executionStartedAt==null&&!row.alreadyTaken&&!row.takeConfirmed&&!row.canComplete)
        return {...row,status:'not-started'};
       return row;
      });
      if(updated.some((row,i)=>row!==tracker[i]))patch[trackerKey]=updated;
      if(settled.size)patch[heldKey]=held.filter(id=>!settled.has(id));
     }
     if(open.size){
      const coverage=related[seenKey],entry=coverage?.[marketName];
      reopened=open.size;
      patch[heldKey]=(patch[heldKey]||held).filter(id=>!open.has(id));
      if(entry?.reset===market.nextJobsResetAt&&Array.isArray(entry.ids)){
       patch[seenKey]={...coverage,[marketName]:{...entry,ids:entry.ids.filter(id=>!open.has(id))}};
      }
     }
    }
    await raw.set(patch);
    return {saved:true,reopened};
   }
   if(op==='reconcileJobs'||op==='marketJobRun'){
    const action=op==='marketJobRun'?value?.action:'reconcile';
    if(internal||child||(ui!==(action==='prune')))throw Error('CENTER_STORE_UNBOUND');
    const runningKey=prefix+'autoJobsRunning', documentKey=prefix+'autoJobsRunDocumentId';
    const dispatchKey=prefix+'autoJobsDispatch', trackerKey=prefix+'autoJobsTracker';
    const historyKey=prefix+'autoJobsCompletedResults', heldKey=prefix+'autoJobsUnconfirmedIds';
    const keys=action==='reconcile'?[runningKey,documentKey,dispatchKey,heldKey,prefix+'autoJobsUnconfirmedAt']:
      action==='prune'?[dispatchKey,historyKey,trackerKey]:
      action==='results'?[dispatchKey,historyKey,heldKey]:action==='finish'?[dispatchKey,heldKey,trackerKey]:[dispatchKey,heldKey];
    const state=await raw.get(keys);
    if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
    const dispatch=state[dispatchKey];
    if(action==='reconcile'){
     // A reload can discard the delayed read while the recovery hold is in effect.
     // Re-arm only for the explicit unstarted tail still awaiting a market receipt.
     const heldAt=state[prefix+'autoJobsUnconfirmedAt'];
     if(!dispatch&&state[runningKey]!==true&&Number.isFinite(heldAt)&&
        Array.isArray(state[heldKey])&&state[heldKey].length){
      const rows=(await raw.get([trackerKey]))[trackerKey];
      if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
      const held=new Set(state[heldKey]);
      if(Array.isArray(rows)&&rows.some(row=>held.has(row?.jobId)&&
         (row.status==='not-started'||(row.status==='pending'&&row.executionStartedAt==null&&!row.alreadyTaken&&!row.takeConfirmed&&!row.canComplete))))
       return {cleared:false,recheckAt:Math.max(Date.now()+5000,heldAt+interruptedJobHoldMs)};
     }
     if((dispatch?.documentId===b.documentId&&value?.inactive!==true)||
       (!dispatch&&(state[runningKey]!==true||state[documentKey]===b.documentId)))
      return {cleared:false};
     const patch={[runningKey]:false,[documentKey]:null,[dispatchKey]:null,[prefix+'autoJobsQueue']:[]};
     let recheckAt=null;
     if(Array.isArray(dispatch?.jobIds)){
      const succeeded=new Set(Array.isArray(dispatch.completedIds)?dispatch.completedIds:[]);
      const held=Array.isArray(state[heldKey])?state[heldKey]:[];
      const unresolved=dispatch.jobIds.filter(id=>!succeeded.has(id));
      patch[heldKey]=[...new Set([...held,...unresolved])];
      if(unresolved.length){
       const interruptedAt=Date.now();
       patch[prefix+'autoJobsUnconfirmedAt']=interruptedAt;
       recheckAt=interruptedAt+interruptedJobHoldMs;
      }
     }
     await raw.set(patch);
     return {cleared:true,recheckAt};
    }
    if(action==='prune'){
     const cutoffs=value.cutoffs;
     if(!cutoffs||typeof cutoffs!=='object'||Array.isArray(cutoffs)||
       Object.entries(cutoffs).some(([name,at])=>!['home','dark','soyuz','usol'].includes(name)||!Number.isFinite(at)))
      throw Error('CENTER_STORE_KEYS');
     const active=new Set(dispatch?.jobIds||[]);
     const prune=entries=>Array.isArray(entries)?entries.filter(row=>{
      const market=row?.marketKey||'home';
      return !Object.hasOwn(cutoffs,market)||active.has(row?.jobId)||row?.completedAt>=cutoffs[market];
     }):[];
     await raw.set({[historyKey]:prune(state[historyKey]),[trackerKey]:prune(state[trackerKey])});
     return {};
    }
    const ticket=value?.ticket;
    if(typeof ticket!=='string'||!/^\d{1,16}$/.test(ticket))throw Error('CENTER_STORE_KEYS');
    const matches=dispatch?.documentId===b.documentId&&dispatch.ticket===ticket;
    if(action==='reserve'){
     const jobIds=value.jobIds;
     if(!Array.isArray(jobIds)||!jobIds.length||jobIds.length>1000||
      jobIds.some(id=>typeof id!=='string'||!id.length||id.length>128))throw Error('CENTER_STORE_KEYS');
     if(dispatch)return {reserved:false};
     const held=new Set(Array.isArray(state[heldKey])?state[heldKey]:[]);
     const claimOnly=new Set(Array.isArray(value.claimOnlyIds)?value.claimOnlyIds:[]);
     const admitted=[...new Set(jobIds)].filter(id=>!held.has(id)||claimOnly.has(id));
     if(admitted.length)await raw.set({[dispatchKey]:{documentId:b.documentId,ticket,jobIds:admitted,completedIds:[]},[trackerKey]:[]});
     return {reserved:true,jobIds:admitted};
    }
    if(action==='finish'){
     if(dispatch&&!matches)return {finished:false};
     const patch={[dispatchKey]:null,[runningKey]:false,[documentKey]:null};
     const admitted=new Set(matches&&Array.isArray(dispatch.jobIds)?dispatch.jobIds:[]);
     const protect=new Set(admitted.has(value.unknownId)?[value.unknownId]:[]);
     // Coverage was claimed for the whole pool. Only a fresh complete market
     // observation may reopen the untouched tail after an automatic stop.
     if(matches&&value.recoverPending===true&&Array.isArray(state[trackerKey])){
      const completed=new Set(dispatch.completedIds||[]);
      patch[trackerKey]=state[trackerKey].map(row=>{
       if(row?.status!=='pending'||row.executionStartedAt!=null||row.alreadyTaken||row.takeConfirmed||
          row.canComplete||!admitted.has(row.jobId)||completed.has(row.jobId)||protect.has(row.jobId))return row;
       protect.add(row.jobId);
       return {...row,status:'not-started'};
      });
     }
     let recheckAt;
     if(protect.size){
      const held=Array.isArray(state[heldKey])?state[heldKey]:[];
      patch[heldKey]=[...new Set([...held,...protect])];
      const at=Date.now();
      patch[prefix+'autoJobsUnconfirmedAt']=at;
      if(value.recoverPending===true)recheckAt=at+interruptedJobHoldMs;
     }
     await raw.set(patch);
     return {finished:true,recheckAt};
    }
    if(action==='results'){
     if(!matches||!Array.isArray(dispatch.jobIds)||!Array.isArray(value.jobs))return {saved:false};
     const ids=new Set(dispatch.jobIds);
     const completed=new Set(dispatch.completedIds);
     const history=new Map((Array.isArray(state[historyKey])?state[historyKey]:[]).map(row=>[row?.jobId,row]));
     let changed=false;
     for(const row of value.jobs.slice(0,1000)){
      if(!ids.has(row?.jobId)||!['done','failed','skipped','bugged'].includes(row?.status)||
        (history.get(row.jobId)?.status==='done'&&row.status!=='done'))continue;
      history.set(row.jobId,{...row,error:root.Cor3RunLog?.text(row.error||'')||null});
      if(row.status==='done')completed.add(row.jobId);
      changed=true;
     }
     if(changed){
      const patch={[historyKey]:[...history.values()],[dispatchKey]:{...dispatch,completedIds:[...completed]}};
      const held=state[heldKey];
      if(Array.isArray(held)&&held.some(id=>completed.has(id)))patch[heldKey]=held.filter(id=>!completed.has(id));
      await raw.set(patch);
     }
     return {saved:changed};
    }
    throw Error('CENTER_STORE_OPERATION');
   }
   if(op==='update'){
    if(!value||!validKey(value.key)||value.key===helper||value.key===consoleKey||value.key===errorKey||solverStatusKeys.has(value.key)||!value.patch||typeof value.patch!=='object'||Array.isArray(value.patch)||Object.keys(value.patch).length>1000)throw Error('CENTER_STORE_KEYS');
    const pk=prefix+value.key,droneDataKey=prefix+'droneData';
    const matchDroneLocation=Object.hasOwn(value,'expectedDroneLocationId');
    const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(id);
    const mission=value.patch.missionId,expectedLocation=value.expectedDroneLocationId;
    if(matchDroneLocation&&(value.key!=='autoDrone'||!Object.hasOwn(value.patch,'missionId')||Object.hasOwn(value.patch,'locationConfigId')||
      (expectedLocation!==null&&!validId(expectedLocation))||(mission!==null&&!validId(mission))))throw Error('CENTER_STORE_KEYS');
    const snapshots=await raw.get(matchDroneLocation&&mission!==null?[pk,droneDataKey]:pk),stored=snapshots[pk];
    if(!binding.isCurrent(expected))throw Error('CENTER_STORE_UNBOUND');
    const previous=stored&&typeof stored==='object'&&!Array.isArray(stored)?stored:{};
    if(matchDroneLocation){
     const location=validId(previous.locationConfigId)?previous.locationConfigId:null;
     if(location!==expectedLocation)return {updated:false,reason:'location-changed'};
     if(mission!==null){
      const places=snapshots[droneDataKey]?.locations;
      const choices=(Array.isArray(places)?places:[]).find(row=>row?.id===location)?.missions;
      if(!Array.isArray(choices)||!choices.some(row=>row?.id===mission))return {updated:false,reason:'mission-unavailable'};
     }
    }
    const next={...previous,...value.patch};
    const patch = {[pk]:next};
    if (marketKeys.includes(value.key)) patch[pk+'SummaryV1'] = summarize(next);
    await raw.set(patch);return matchDroneLocation?{updated:true}:next;
   }
   if(op==='set'){
    if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length>1000||!Object.keys(value).every(k=>validKey(k)&&k!==helper&&k!==consoleKey))throw Error('CENTER_STORE_KEYS');
    const values={...value};
    if(Object.hasOwn(values,errorKey))values[errorKey]=redactErrors(values[errorKey]);
    for(const key of solverStatusKeys)if(Object.hasOwn(values,key))values[key]=sanitizeSolverStatus(values[key]);
    if(typeof value.autoJobsRunning==='boolean')values.autoJobsRunDocumentId=value.autoJobsRunning?b.documentId:null;
    if(value.autoDailyHackEnabled===false)values.dailyHackNextCheckAt=null;for(const k of marketKeys)if(Object.hasOwn(value,k))values[k+'SummaryV1']=summarize(value[k])||null;
    await raw.set(Object.fromEntries(Object.entries(values).map(([k,v])=>[prefix+k,v])));return {};
   }
   if(op==='remove'){const keys=typeof value==='string'?[value]:value;if(!Array.isArray(keys)||keys.length>1000||!keys.every(k=>validKey(k)&&k!==helper))throw Error('CENTER_STORE_KEYS');const all=[...keys,...keys.filter(k=>marketKeys.includes(k)).map(k=>k+'SummaryV1')];await raw.remove(all.map(k=>prefix+k));return {};}
   throw Error('CENTER_STORE_OPERATION');
  },expected);const result=await (op==='get'?writeTail.then(execute,execute):serialize(execute));await verifyChild();return result;
 }
 if(root.Cor3CenterBinding)api.runtime.onMessage.addListener((m,sender,respond)=>{if(m?.type!=='cor3-center-store')return;dispatch(m.op,m.value,sender,m.documentId,m.expectedBinding).then(value=>respond({ok:true,value}),()=>respond({ok:false,code:'CENTER_STORE_UNAVAILABLE'}));return true;});
 async function invoke(op,value){
  if(root.Cor3CenterBinding)return dispatch(op,value);
  const ui=root.Cor3CenterUi,expectedBinding=ui?await ui.pinnedBinding():undefined;
  const r=await api.runtime.sendMessage({type:'cor3-center-store',op,value,documentId:root.Cor3CenterIdentity?.snapshot()?.documentId||root.Cor3Automation?.contentDocumentId,expectedBinding});
  if(ui)await ui.binding();
  if(!r?.ok)throw Error('CENTER_STORE_UNAVAILABLE');
  return r.value;
 }
 function readOnly(op,value){
  const request=invoke(op,value);
  if(root.Cor3CenterBinding)return request;
  let timer;
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('CENTER_STORE_TIMEOUT')),10000);});
  return Promise.race([request,deadline]).finally(()=>clearTimeout(timer));
 }
 let revision=0;const reads=new Map(),listeners=new Set();
 const copy=value=>value===undefined?value:typeof root.structuredClone==='function'?root.structuredClone(value):JSON.parse(JSON.stringify(value));
 const context=()=>{const s=root.Cor3CenterBinding?.snapshot()||root.Cor3CenterIdentity?.snapshot();return JSON.stringify([s?.id,s?.accountId,s?.documentId,s?.epoch,root.Cor3Automation?.contentDocumentId]);};
 function call(op,value,callback){
  let p;
  if(op==='get'&&(typeof value==='string'||Array.isArray(value)&&value.every(k=>typeof k==='string'))){const key=context()+':'+revision+':'+(typeof value==='string'?'string':'array')+':'+JSON.stringify([...new Set(typeof value==='string'?[value]:value)].sort());let shared=reads.get(key);if(!shared){shared=readOnly(op,value);reads.set(key,shared);shared.finally(()=>{if(reads.get(key)===shared)reads.delete(key);}).catch(()=>{});}p=shared.then(copy);}
  else if(op==='get')p=readOnly(op,value);
  else{++revision;reads.clear();p=invoke(op,value);}
  p.catch(()=>{});if(typeof callback==='function')p.then(callback,()=>callback(op==='get'?{}:undefined)).catch(()=>{});return p;
 }
 function changeViews(mapped){
  const immediate={},deferred=[];
  for(const [key,change] of Object.entries(mapped)){
   if(!marketKeys.includes(key)&&key!==consoleKey&&key!==errorKey){
    immediate[key]=solverStatusKeys.has(key)
     ?Object.fromEntries(Object.entries(change).map(([name,value])=>[name,scrubStored(key,value)])):change;
    continue;
   }
   // Retain the key's order without cloning its large value for listeners that ignore it.
   immediate[key]=null;
   let clean;
   deferred.push([key,()=>{
    if(key===consoleKey){
     clean??={oldValue:redactConsoleRows(change?.oldValue),newValue:redactConsoleRows(change?.newValue)};
     return {oldValue:copy(clean.oldValue),newValue:copy(clean.newValue)};
    }
    if(key===errorKey)clean??=Object.fromEntries(Object.entries(change).map(([name,value])=>[name,scrubStored(key,value)]));
    return copy(key===errorKey?clean:change);
   }]);
  }
  return ()=>{
   const view=copy(immediate);
   for(const [key,read] of deferred){
    const replace=value=>Object.defineProperty(view,key,{enumerable:true,configurable:true,writable:true,value});
    Object.defineProperty(view,key,{enumerable:true,configurable:true,get(){
     const value=read();replace(value);return value;
    },set:replace});
   }
   return view;
  };
 }
 // Share only an outstanding event proof for this context. Never cache an authorization result.
 let eventProof=null;
 function proveEventScope(stamp){
  if(eventProof?.stamp===stamp)return eventProof.promise;
  const promise=readOnly('scope');
  eventProof={stamp,promise};
  promise.finally(()=>{if(eventProof?.promise===promise)eventProof=null;}).catch(()=>{});
  return promise;
 }
 const events={addListener(fn){if(typeof fn==='function')listeners.add(fn);},removeListener(fn){listeners.delete(fn);}};
 api.storage.onChanged.addListener(async(changes,area)=>{
  if(area!=='local')return;
  const keys=Object.keys(changes), localScope=root.Cor3CenterBinding?.snapshot()||root.Cor3CenterIdentity?.snapshot();
  if(!keys.some(k=>k===helper||k.startsWith(localScope?.accountId?'center:'+localScope.accountId+':':'center:')))return;
  ++revision;reads.clear();invalidateLegacySummaries(keys);if(!listeners.size)return;
  const stamp=context();let mapped={};
  try{const scope=await proveEventScope(stamp);if(stamp!==context())return;const prefix='center:'+scope.accountId+':';for(const[k,v]of Object.entries(changes))if(k.startsWith(prefix)){const localKey=k.slice(prefix.length);if(!scope.child||childReadable.has(localKey))mapped[localKey]=v;}else if(k===helper&&!scope.child)mapped[k]=v;}
  catch{if(stamp!==context())return;if(changes[helper])mapped[helper]=changes[helper];}
  if(!Object.keys(mapped).length)return;
  const subscriberChanges=changeViews(mapped);
  for(const fn of [...listeners])if(listeners.has(fn))try{fn(subscriberChanges(),'local');}catch{}
 });
 root.Cor3CenterStore=Object.freeze({get:(v,cb)=>call('get',v,cb),set:(v,cb)=>call('set',v,cb),update:(key,patch,cb)=>call('update',{key,patch},cb),updateDroneAtLocation:(patch,expectedDroneLocationId)=>call('update',{key:'autoDrone',patch,expectedDroneLocationId}),remove:(v,cb)=>call('remove',v,cb),rewardSaleIntent:v=>call('rewardSaleIntent',v),reconcileStashSort:v=>call('reconcileStashSort',v),appendConsole:v=>call('appendConsole',v),appendError:v=>call('appendError',v),daily:v=>call('daily',v),recordMarketJobs:v=>call('recordMarketJobs',v),reconcileJobs:v=>call('reconcileJobs',v),marketJobRun:v=>call('marketJobRun',v),onChanged:events});
})(globalThis);





