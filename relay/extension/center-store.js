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
 const marketNames=['home','dark','soyuz','usol'];
 const untouched=row=>row&&(row.status==='pending'||row.status==='not-started')&&row.executionStartedAt==null&&
  !row.alreadyTaken&&!row.takeConfirmed&&!row.canComplete;
 // The next batch replaces the tracker. Keep the minimal receipt evidence
 // independently so that a late list cannot reopen an already-started job.
 function holdEvidence(previous,held,ids,tracker,at){
  const keep=new Set(held),pending=new Map((Array.isArray(previous)?previous:[]).filter(x=>keep.has(x?.id)).map(x=>[x.id,x]));
  const byId=new Map((Array.isArray(tracker)?tracker:[]).map(row=>[row?.jobId,row]));
  for(const id of ids){
   const row=byId.get(id),prior=pending.get(id);
   pending.set(id,{id,at,market:marketNames.includes(row?.marketKey)?row.marketKey:prior?.market||null,
    started:prior?.started===true||!untouched(row),
    ...(prior?.claimPending||row?.receiptPending==='complete'?{claimPending:true}:{})});
  }
  return [...pending.values()].slice(-1000);
 }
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
  const jobServerIds=new Set();
  for(const rows of [value.jobs,value.recentJobs])if(Array.isArray(rows))for(const row of rows){
   if(!row||row.isExpired||row.isCompleted||row.canComplete||row.name==='File Decryption')continue;
   const id=row.relatedServers?.[0]?.id||row.serverId||row.conditions?.serverConfigId;
   if(typeof id==='string'&&id.length<=128&&jobServerIds.size<1000)jobServerIds.add(id);
  }
  return {
   jobServerIds:[...jobServerIds],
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
   if(existing)data[name]={...existing,
    ...(!Object.hasOwn(existing,'reputation')?{reputation:fallback?.reputation??null}:{}),
    jobServerIds:existing.jobServerIds??fallback?.jobServerIds??[]};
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
  const prefix='center:'+b.accountId+':',evidenceKey=prefix+'autoJobsReceiptHoldsV1';
  const activityKey=prefix+'activityHistoryV1';
  async function activity(change){
   const prior=(await raw.get(activityKey))[activityKey];
   if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
   const history=prefix+'autoJobsCompletedResults';
   const initial=prior===undefined?(await raw.get(history))[history]:undefined;
   if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
   return root.Cor3ActivityHistory.update(prior,initial,change);
  }
  const execute=()=>binding.guard(b.tabId,async()=>{await verifyChild();
   if(op==='get'){
    const keys=value===null||value===undefined?null:typeof value==='string'?[value]:Array.isArray(value)?value:Object.keys(value);
    if(keys&&(!keys.every(validKey)||keys.length>1000))throw Error('CENTER_STORE_KEYS');
    const data=await raw.get(keys===null?null:keys.map(k=>k===helper?helper:prefix+k));const result={};
    // The clock only needs the intersection with retained locks. Keep server
    // lists inside the store, off the normal popup and game panel read path.
    const lockRows=keys?.includes('marketRefreshClockV1')&&data[prefix+'autoJobsLockedJobs'];
    const servers=new Set(Array.isArray(lockRows)?lockRows.map(row=>row?.lockServerId).filter(Boolean):[]);
    // Old summaries may lack a newer field. This read does not migrate stored data.
    const needsSummary=(keys||[]).filter(k=>{
     if(!Object.hasOwn(summarySources,k))return false;
     const name=prefix+k,summary=data[name];
     return !Object.hasOwn(data,name)||(summary&&typeof summary==='object'&&
      (!Object.hasOwn(summary,'reputation')||servers.size&&!Array.isArray(summary.jobServerIds)));
    });
    if(needsSummary.length){
     if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
     await hydrateLegacySummaries(data,keys,[...new Set(needsSummary)],prefix,b);
    }
    for(const key of Object.keys(summarySources)){
     const name=prefix+key;
     if(!data[name]?.jobServerIds)continue;
     const {jobServerIds,...compact}=data[name];
     if(servers.size&&Array.isArray(jobServerIds)){
      const matched=jobServerIds.filter(id=>servers.has(id));
      if(matched.length)compact.jobServerIds=matched;
     }
     data[name]=compact;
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
    const market=value.market,marketName=marketNames[marketKeys.indexOf(value.key)];
    const owner=root.Cor3JobBatchFactory?.markets?.[marketName]?.id||market.market?.id;
    if(market.market?.id&&owner!==market.market.id)return {saved:false};
    const previous=state[proofKey]?.[marketName];
    if(previous?.documentId===b.documentId&&previous.jobsReadId>=value.jobsReadId)return {saved:false};
    const at=value.jobsReadId,now=Date.now();
    if(at>now+1000||now-at>45000)return {saved:false};
    const proof={status:'ok',at,documentId:b.documentId,jobsReadId:at,complete:value.hasRecentJobs===true};
    const patch={
     [key]:market,[key+'UpdatedAt']:at,[key+'SummaryV1']:summarize(market),
     [proofKey]:{...state[proofKey],[marketName]:proof}
    };
    if(marketName!=='home')patch[prefix+value.key.replace(/Data$/,'Available')]=true;
    const held=state[heldKey],reset=Date.parse(market.nextJobsResetAt),heldAt=state[observedKey];
    if(held?.length&&(state[dispatchKey]||state[runningKey]===true))proof.holdsDeferred=true;
    let reopened=0;
    // A complete later list can prove the job remained available. A conflicting
    // recent job, pending dispatch, or recorded result keeps its protection.
    if(value.hasRecentJobs===true&&reset>now&&Array.isArray(held)&&held.length&&
       !state[dispatchKey]&&state[runningKey]!==true){
     const related=await raw.get([seenKey,historyKey,trackerKey,evidenceKey]);
     if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
     const evidence=new Map((Array.isArray(related[evidenceKey])?related[evidenceKey]:[]).map(x=>[x?.id,x]));
     const candidates=new Set(held.filter(id=>{
      const item=evidence.get(id),since=item?.at??heldAt;
      return (!item?.market||item.market===marketName)&&(!Number.isFinite(since)||at-since>=interruptedJobHoldMs);
     }));
     const tracker=Array.isArray(related[trackerKey])?related[trackerKey]:[];
     const history=new Map((Array.isArray(related[historyKey])?related[historyKey]:[]).map(row=>[row?.jobId,row]));
     const tracked=new Map(tracker.map(row=>[row?.jobId,row]));
     const conflicts=new Set(),blocked=new Set(),terminal=new Map();
     const wrongMarket=row=>row?.marketKey&&row.marketKey!==marketName||row?.marketId&&row.marketId!==owner;
     for(const row of market.recentJobs){
      if(!candidates.has(row?.id))continue;
      blocked.add(row.id);
      const result=row.status==='COMPLETED'?'done':row.status==='FAILED'?'failed':null;
      if(wrongMarket(row)||!result||(terminal.has(row.id)&&terminal.get(row.id)!==result))conflicts.add(row.id);
      else terminal.set(row.id,result);
     }
     for(const row of market.jobs){
      if(!candidates.has(row?.id))continue;
      if(wrongMarket(row))conflicts.add(row.id);
      if(row.isCompleted||row.isExpired||(row.status!=null&&row.status!=='OPEN'&&row.status!=='AVAILABLE'))blocked.add(row.id);
      if(terminal.has(row.id)){
       const expected=terminal.get(row.id)==='done'?'COMPLETED':'FAILED';
       if(row.status!==expected&&!(row.status==null&&row.isCompleted===true&&expected==='COMPLETED'))conflicts.add(row.id);
      }
     }
     for(const id of candidates){
      const row=tracked.get(id),previous=history.get(id);
      if(wrongMarket(row)||wrongMarket(previous))conflicts.add(id);
      // The receipt log is bounded. Missing evidence after a tracker replacement
      // cannot prove a timed interruption left this offer untouched.
      if(row&&!untouched(row)||evidence.get(id)?.started||previous||
         Number.isFinite(heldAt)&&!row&&evidence.get(id)?.started!==false)blocked.add(id);
      for(const prior of [row,previous]){
       if((prior?.status==='done'||prior?.status==='failed')&&terminal.get(id)!==prior.status)conflicts.add(id);
      }
     }
     const open=new Set(market.jobs.filter(row=>{
      if(!row||!candidates.has(row.id)||blocked.has(row.id)||conflicts.has(row.id))return false;
      const deadline=new Date(row.expiresAt||row.deadline).getTime();
      return !Number.isFinite(deadline)||deadline>now;
     }).map(row=>row.id));
     // A second batch can have replaced the tracker while this receipt was in flight.
     // Only explicit terminal results may retire an older, already-started hold.
     const settled=new Set();
     for(const [id,status] of terminal){
      if(conflicts.has(id))continue;
      const row=tracked.get(id);
      if(!row&&!evidence.has(id))continue;
      settled.add(id);
      if(history.get(id)?.status!==status)history.set(id,{jobId:id,marketKey:marketName,status,
       name:row?.name||row?.type||'',type:row?.type||row?.name||'',serverName:row?.serverName||'',error:null,completedAt:at});
     }
     const updated=tracker.map(row=>{
      if(!row||!['pending','running','not-started','unconfirmed'].includes(row.status))return row;
      if(settled.has(row.jobId))return {...row,status:terminal.get(row.jobId),receiptPending:null,error:null,completedAt:at};
      if(open.has(row.jobId)&&row.status==='pending')return {...row,status:'not-started'};
      return row;
     });
     if(updated.some((row,i)=>row!==tracker[i])){
      patch[trackerKey]=updated;
      patch[prefix+'autoJobsTrackerUpdatedAt']=now;
     }
     if(settled.size){
      patch[heldKey]=held.filter(id=>!settled.has(id));
      patch[historyKey]=[...history.values()];
     }
     if(evidence.size&&(open.size||settled.size))patch[evidenceKey]=[...evidence.values()].filter(x=>x&&!open.has(x.id)&&!settled.has(x.id));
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
    const cooldownKey=prefix+'autoJobsCooldownsV1',locksKey=prefix+'autoJobsLockedJobs';
    const keys=action==='reconcile'?[runningKey,documentKey,dispatchKey,heldKey,prefix+'autoJobsUnconfirmedAt',evidenceKey]:
      action==='prune'?[dispatchKey,historyKey,trackerKey]:
      action==='results'?[dispatchKey,historyKey,heldKey,evidenceKey]:action==='finish'?[dispatchKey,heldKey,trackerKey,evidenceKey,cooldownKey,locksKey,...marketKeys.map(k=>prefix+k+'SummaryV1')]:[dispatchKey,heldKey,evidenceKey,cooldownKey,locksKey];
    const state=await raw.get(keys);
    if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
    const dispatch=state[dispatchKey];
    // Completed, explicitly deferred rows can precede a different job that
    // was interrupted. Preserve the same retry limits across a page replacement.
    function rememberDeferrals(patch,admitted,protect){
     const now=Date.now(),previous=Array.isArray(state[cooldownKey])?state[cooldownKey]:[];
     const deadlines=new Map(previous.filter(row=>row?.id&&Date.parse(row.reset)>now).map(row=>[row.id,row]));
     // A game lock is independent of a market cycle or its one allowed
     // resumption. Retain recent expiries to reject pre-expiry snapshots.
     const locks=new Map(),routes=new Map();
     const keepRoute=lock=>{
      const server=lock?.lockServerId,until=Date.parse(lock?.lockExpiresAt);
      if(typeof server!=='string'||!server||server.length>128||!(until>now-86400000))return;
      if(!(Date.parse(routes.get(server)?.lockExpiresAt)>=until))
       routes.set(server,{serverOnly:true,lockServerId:server,lockExpiresAt:new Date(until).toISOString()});
     };
     for(const item of Array.isArray(state[locksKey])?state[locksKey]:[]){
      if(item?.serverOnly===true)keepRoute(item);
      else if(item?.jobId&&Date.parse(item.lockExpiresAt)>now-86400000)locks.set(item.jobId,item);
     }
     const prior=new Set(deadlines.keys()),completed=new Set(dispatch.completedIds||[]);
     const held=new Set(Array.isArray(state[heldKey])?state[heldKey]:[]);
     for(const id of admitted)deadlines.delete(id);
     for(const row of Array.isArray(state[trackerKey])?state[trackerKey]:[]){
      if(!admitted.has(row?.jobId))continue;
      const taken=row.alreadyTaken===true||row.takeConfirmed===true;
      const existing=locks.get(row.jobId);
      if(taken&&existing&&existing.taken!==true)locks.set(row.jobId,{...existing,taken:true});
      if(row.canComplete)continue;
      if(Array.isArray(row.routeLocks))row.routeLocks.slice(0,8).forEach(keepRoute);
      if(row.status!=='skipped'||
         completed.has(row.jobId)||held.has(row.jobId)||protect.has(row.jobId))continue;
      const index=['home','dark','soyuz','usol'].indexOf(row.marketKey);
      if(index<0)continue;
      const reset=state[prefix+marketKeys[index]+'SummaryV1']?.nextJobsResetAt;
      const end=row.lockExpiresAt||row.maintenanceEndsAt,until=typeof end==='string'?Date.parse(end):NaN;
      if(row.lockExpiresAt){
       if(!taken&&!(row.lockBeforeTake===true&&!row.takeRequested&&row.lockServerId))continue;
       const server=row.lockServerId;
       if(until>now-86400000&&!(Date.parse(locks.get(row.jobId)?.lockExpiresAt)>until))
        locks.set(row.jobId,{jobId:row.jobId,market:row.marketKey,taken:taken||existing?.taken===true,lockExpiresAt:new Date(until).toISOString(),
         ...(typeof server==='string'&&server&&server.length<=128?{lockServerId:server}:{})});
      }
      // Never authorize a second automatic attempt or cross a reset.
      if(prior.has(row.jobId)||!(until>0&&until<Date.parse(reset)&&Date.parse(reset)>now))continue;
      deadlines.set(row.jobId,{id:row.jobId,market:row.marketKey,reset,taken,until});
     }
     if(previous.length||deadlines.size)patch[cooldownKey]=[...deadlines.values()].slice(-1000);
     if(locks.size||routes.size||state[locksKey]?.length)patch[locksKey]=[...routes.values(),...locks.values()]
      .sort((a,b)=>Date.parse(a.lockExpiresAt)-Date.parse(b.lockExpiresAt)).slice(-1000);
    }
    if(action==='reconcile'){
     // A reload can discard the delayed read while the recovery hold is in effect.
     // A document reload can lose the timer even when only the last active
     // job was interrupted. Re-arm once until its market has had a full read.
     const heldAt=state[prefix+'autoJobsUnconfirmedAt'];
     if(!dispatch&&state[runningKey]!==true&&Number.isFinite(heldAt)&&
        Array.isArray(state[heldKey])&&state[heldKey].length){
      const proofKey=prefix+'marketReadProofs',related=await raw.get([trackerKey,proofKey]);
      if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
      const held=new Set(state[heldKey]),rows=related[trackerKey],proofs=related[proofKey]||{};
      const pending=(Array.isArray(state[evidenceKey])?state[evidenceKey]:[]).filter(x=>held.has(x?.id));
      const waiting=pending.some(x=>{
       const reads=x.market?[proofs[x.market]]:Object.values(proofs);
       return !reads.some(p=>p?.documentId===b.documentId&&p.complete===true&&p.holdsDeferred!==true&&p.status==='ok'&&Number.isFinite(p.at)&&Number.isFinite(x.at)&&p.at>=x.at+interruptedJobHoldMs);
      });
      if(waiting||(!pending.length&&Array.isArray(rows)&&rows.some(row=>held.has(row?.jobId)&&(untouched(row)||row.status==='running'))))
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
      Object.assign(state,await raw.get([trackerKey,cooldownKey,locksKey,...marketKeys.map(k=>prefix+k+'SummaryV1')]));
      const tracker=state[trackerKey];
      if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
      if(Array.isArray(tracker))for(const row of tracker)
       if(['done','failed','skipped','bugged'].includes(row?.status))succeeded.add(row.jobId);
      const unresolved=dispatch.jobIds.filter(id=>!succeeded.has(id));
      rememberDeferrals(patch,new Set(dispatch.jobIds),new Set(unresolved));
      patch[heldKey]=[...new Set([...held,...unresolved])];
      if(unresolved.length){
       const interruptedAt=Date.now();
       patch[prefix+'autoJobsUnconfirmedAt']=interruptedAt;
       patch[evidenceKey]=holdEvidence(state[evidenceKey],held,unresolved,tracker,interruptedAt);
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
    if(action==='reserveResourceSearch'){
     const {jobId,marketKey,serverId}=value;
     const no={reserved:false},ix=marketNames.indexOf(marketKey);
     if(!matches||ix<0||!jobId||!serverId||!dispatch.jobIds?.includes(jobId)||dispatch.completedIds?.includes(jobId))return no;
     const key=prefix+'jobResourceSearchesV1',marketDataKey=prefix+marketKeys[ix],enabled=prefix+'autoJobServerRecoveryEnabled';
     const current=await raw.get([enabled,marketDataKey,key,prefix+'marketReadProofs']);
     const proof=current[prefix+'marketReadProofs']?.[marketKey],market=current[marketDataKey];
     const now=Date.now(),reset=Date.parse(market?.nextJobsResetAt);
     const owner=root.Cor3JobBatchFactory?.markets?.[marketKey]?.id||market?.market?.id;
     if(current[enabled]!==true||!market||proof?.documentId!==b.documentId||proof.status!=='ok'||
        !proof.complete||!Number.isSafeInteger(proof.jobsReadId)||proof.jobsReadId!==market.relayJobsReadId||
        !(reset>now)||!Array.isArray(market.jobs)||!Array.isArray(market.recentJobs)||
        market.market?.id&&market.market.id!==owner)return no;
     const rows=[...market.jobs,...market.recentJobs].filter(row=>row?.id===jobId);
     if(!rows.length||!rows.some(row=>(row.server?.id||row.serverId||row.conditions?.serverConfigId)===serverId)||
       rows.some(row=>row.isCompleted||row.isExpired||row.canComplete||row.marketKey&&row.marketKey!==marketKey||
         row.marketId&&row.marketId!==owner||row.status!=null&&!['OPEN','AVAILABLE','TAKEN','IN_PROGRESS'].includes(row.status)||
         (row.server?.id||row.serverId||row.conditions?.serverConfigId||serverId)!==serverId))return no;
     // Persist before sending. A reload or uncertain reply cannot spend SEARCH twice.
     const recent=Array.isArray(current[key])?current[key].filter(x=>x?.reset>now):[];
     if(recent.length>=2000||recent.some(x=>x.jobId===jobId&&x.marketKey===marketKey)||!binding.isCurrent(b))return no;
     await raw.set({[key]:[...recent,{jobId,marketKey,reset}]});
     return {reserved:binding.isCurrent(b)};
    }
    if(action==='reserve'){
     const jobIds=value.jobIds;
     if(!Array.isArray(jobIds)||!jobIds.length||jobIds.length>1000||
      jobIds.some(id=>typeof id!=='string'||!id.length||id.length>128))throw Error('CENTER_STORE_KEYS');
     if(dispatch)return {reserved:false};
     const held=new Set(Array.isArray(state[heldKey])?state[heldKey]:[]);
     const claimOnly=new Set(Array.isArray(value.claimOnlyIds)?value.claimOnlyIds:[]);
     const taken=new Set(Array.isArray(value.takenIds)?value.takenIds:[]);
     const now=Date.now(),delays=new Map((Array.isArray(state[cooldownKey])?state[cooldownKey]:[])
      .filter(row=>row?.id&&Date.parse(row.reset)>now).map(row=>[row.id,row]));
     const inDoubt=new Set((Array.isArray(state[evidenceKey])?state[evidenceKey]:[]).filter(x=>x?.claimPending).map(x=>x.id));
     const locked=new Set(),servers=new Set();
     for(const row of Array.isArray(state[locksKey])?state[locksKey]:[]){
      const until=Date.parse(row?.lockExpiresAt);
      if(row?.jobId&&row.taken===true&&!taken.has(row.jobId)&&until>now-86400000)locked.add(row.jobId);
      if(!(until>now))continue;
      if(row.jobId)locked.add(row.jobId);
      if(row.lockServerId)servers.add(row.lockServerId);
     }
     for(const row of Array.isArray(value.serverJobs)?value.serverJobs.slice(0,1000):[])
      if(servers.has(row?.serverId))locked.add(row.jobId);
     const admitted=[...new Set(jobIds)].filter(id=>{
      if(held.has(id)&&(!claimOnly.has(id)||inDoubt.has(id)))return false;
      if(!claimOnly.has(id)&&locked.has(id))return false;
      const delay=delays.get(id);
      if(!delay||claimOnly.has(id))return true;
      // A stale toolbar selection cannot spend another deposit on a taken job.
      return Number.isFinite(delay.until)&&now>=delay.until&&delay.taken===taken.has(id);
     });
     if(admitted.length){
      const patch={[dispatchKey]:{documentId:b.documentId,ticket,jobIds:admitted,completedIds:[]},[trackerKey]:[]};
      // Seed old results once, before the first incremental save in a newly loaded browser.
      if(root.Cor3ActivityHistory)patch[activityKey]=await activity({kind:'initialize'});
      await raw.set(patch);
     }
     return {reserved:true,jobIds:admitted};
    }
    if(action==='finish'){
     if(dispatch&&!matches)return {finished:false};
     const patch={[dispatchKey]:null,[runningKey]:false,[documentKey]:null};
     const admitted=new Set(matches&&Array.isArray(dispatch.jobIds)?dispatch.jobIds:[]);
     const protect=new Set(admitted.has(value.unknownId)&&!dispatch.completedIds?.includes(value.unknownId)?[value.unknownId]:[]);
     if(matches&&Array.isArray(state[trackerKey])){
      for(const row of state[trackerKey])if(row?.status==='unconfirmed'&&admitted.has(row.jobId)&&
       !dispatch.completedIds?.includes(row.jobId))protect.add(row.jobId);
     }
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
     if(matches)rememberDeferrals(patch,admitted,protect);
     let recheckAt;
     if(protect.size){
      const held=Array.isArray(state[heldKey])?state[heldKey]:[];
      patch[heldKey]=[...new Set([...held,...protect])];
      const at=Date.now();
      patch[prefix+'autoJobsUnconfirmedAt']=at;
      patch[evidenceKey]=holdEvidence(state[evidenceKey],held,protect,patch[trackerKey]||state[trackerKey],at);
      if(value.recoverPending===true)recheckAt=at+interruptedJobHoldMs;
     }
     if(matches&&!recheckAt&&state[heldKey]?.length){
      const proofKey=prefix+'marketReadProofs';
      const proofs=(await raw.get(proofKey))[proofKey];
      if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
      if(Object.values(proofs||{}).some(p=>p?.holdsDeferred&&p.documentId===b.documentId))recheckAt=Date.now()+5000;
     }
     if(matches&&root.Cor3ActivityHistory){
      const unknown=new Set(protect.has(value.unknownId)?[value.unknownId]:[]);
      if(Array.isArray(state[trackerKey]))for(const row of state[trackerKey])
       if(row?.status==='unconfirmed'&&protect.has(row.jobId))unknown.add(row.jobId);
      patch[activityKey]=await activity({tracker:state[trackerKey],admitted,unknown});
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
      if(Array.isArray(held)&&held.some(id=>completed.has(id))){
       patch[heldKey]=held.filter(id=>!completed.has(id));
       if(Array.isArray(state[evidenceKey]))patch[evidenceKey]=state[evidenceKey].filter(x=>!completed.has(x?.id));
      }
      await raw.set(patch);
     }
     return {saved:changed};
    }
    throw Error('CENTER_STORE_OPERATION');
   }
   if(op==='importPreferences'){
    const transfer=root.Cor3PreferenceTransfer;
    if(!ui||!transfer||!['popup.html','popup.html?mode=sidepanel','popup.html?mode=popout'].some(p=>sender.url===api.runtime.getURL(p)))throw Error('CENTER_STORE_OPERATION');
    const rows=await raw.get(transfer.keys.map(k=>prefix+k));
    if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
    const saved=Object.fromEntries(transfer.keys.filter(k=>Object.hasOwn(rows,prefix+k)||enabledDefaults.includes(k)).map(k=>[k,Object.hasOwn(rows,prefix+k)?rows[prefix+k]:true]));
    const changes=transfer.changes(value.settings,saved);
    if(JSON.stringify(transfer.serialize(saved,'1').settings)!==JSON.stringify(value.previous))throw Error('CENTER_STORE_CHANGED');
    const patch=transfer.merge(changes,saved);
    if(patch.autoDailyHackEnabled===false)patch.dailyHackNextCheckAt=null;
    if(!binding.isCurrent(b))throw Error('CENTER_STORE_UNBOUND');
    await raw.set(Object.fromEntries(Object.entries(patch).map(([k,v])=>[prefix+k,v])));
    return {saved:true};
   }
   if(op==='update'){
    if(!value||!validKey(value.key)||value.key==='activityHistoryV1'||value.key===helper||value.key===consoleKey||value.key===errorKey||solverStatusKeys.has(value.key)||!value.patch||typeof value.patch!=='object'||Array.isArray(value.patch)||Object.keys(value.patch).length>1000)throw Error('CENTER_STORE_KEYS');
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
    // Two panels may have edited opposite halves of the pair since their last read.
    if(value.key==='autoDrone'&&(Object.hasOwn(value.patch,'repairTarget')||Object.hasOwn(value.patch,'repairDurabilityThreshold'))){
     const threshold=next.repairDurabilityThreshold??60,target=next.repairTarget??100;
     if(!Number.isInteger(threshold)||threshold<1||threshold>99||!Number.isInteger(target)||target<=threshold||target>100)throw Error('CENTER_STORE_KEYS');
    }
    const patch = {[pk]:next};
    if (marketKeys.includes(value.key)) patch[pk+'SummaryV1'] = summarize(next);
    await raw.set(patch);return matchDroneLocation?{updated:true}:next;
   }
   if(op==='set'){
    if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length>1000||!Object.keys(value).every(k=>validKey(k)&&k!==helper&&k!==consoleKey))throw Error('CENTER_STORE_KEYS');
    if(Object.hasOwn(value,'activityHistoryV1'))throw Error('CENTER_STORE_KEYS');
    const values={...value};
    if(Object.hasOwn(values,'equipmentReceiptV1')){
     const key=prefix+'equipmentReceiptV1',previous=(await raw.get(key))[key],next=values.equipmentReceiptV1;
     if(!binding.isCurrent(b)||ui||child||typeof next?.token!=='string'||next.token.length>220||
        (next.phase==='pending'?previous?.phase==='pending'||next.documentId!==b.documentId:
         !['closed','resume'].includes(next.phase)||previous?.phase!=='pending'||previous.token!==next.token))
      throw Error('CENTER_STORE_CHANGED');
    }
    if(Object.hasOwn(values,errorKey))values[errorKey]=redactErrors(values[errorKey]);
    for(const key of solverStatusKeys)if(Object.hasOwn(values,key))values[key]=sanitizeSolverStatus(values[key]);
    if(root.Cor3ActivityHistory&&!ui&&!child){
     for(const key of ['decryptSolverStatus','iceWallSolverStatus','automationRunLogs']){
      if(!Object.hasOwn(values,key))continue;
      const result=values[key];
      if(key==='automationRunLogs'&&(result?.documentId!==b.documentId||result?.accountId!==b.accountId))continue;
      const kind=root.Cor3ActivityHistory.event(key,result);
      if(kind){values.activityHistoryV1=await activity({kind});break;}
     }
    }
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
 root.Cor3CenterStore=Object.freeze({get:(v,cb)=>call('get',v,cb),set:(v,cb)=>call('set',v,cb),update:(key,patch,cb)=>call('update',{key,patch},cb),updateDroneAtLocation:(patch,expectedDroneLocationId)=>call('update',{key:'autoDrone',patch,expectedDroneLocationId}),remove:(v,cb)=>call('remove',v,cb),importPreferences:v=>call('importPreferences',v),rewardSaleIntent:v=>call('rewardSaleIntent',v),reconcileStashSort:v=>call('reconcileStashSort',v),appendConsole:v=>call('appendConsole',v),appendError:v=>call('appendError',v),daily:v=>call('daily',v),recordMarketJobs:v=>call('recordMarketJobs',v),reconcileJobs:v=>call('reconcileJobs',v),marketJobRun:v=>call('marketJobRun',v),onChanged:events});
})(globalThis);





