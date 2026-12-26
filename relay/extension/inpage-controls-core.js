/* Isolated-world page controls. No MAIN-world command bridge or credential projection. */
(function(root){'use strict';
 const KEYS=Object.freeze(['selectedTheme','pageAutoReloadEnabled','autoSellForExpeditionRewards','expeditionRewardKeepRules','expeditionRewardSaleTiers','expeditionRewardSalePriceLimits','expeditionMailNotice','expeditionLaunchError','autoRunMarketJobsEnabled','helperMode','autoUpdateMarkets','autoDailyHackEnabled','autoSendMerc','mercLaunchDecisionV1','autoDrone','loadoutData','loadoutUpdatedAt','loadoutError','loadoutErrorAction','loadoutAction','loadoutPresetsV1','mercenariesData','mercenariesUpdatedAt','usolMercenariesData','usolMercenariesUpdatedAt','expeditionConfigData','usolExpeditionConfigData','expeditionsData','expeditionsDataUpdatedAt','droneData','droneDataUpdatedAt','droneOptionsReadError','droneWarning','marketDataUpdatedAt','darkMarketDataUpdatedAt','soyuzMarketDataUpdatedAt','usolMarketDataUpdatedAt','dailyOpsData','dailyOpsUpdatedAt','automationRunLogs','autoJobsTrackerUpdatedAt','autoJobsRunning','autoFinishAllJobTypes','autoJobsTracker',...Object.values(root.Cor3JobBatchFactory?.markets||{}).map(m=>m.key+'SummaryV1')]);
 const REFRESH=Object.freeze({
  markets:['refreshAllMarketsSeq'],loadout:['requestLoadout'],
  'quote:home':['requestMarket'],'quote:dark':['requestDarkMarket'],
  'quote:soyuz':['requestSoyuzMarket'],'quote:usol':['requestUsolMarket'],
  expeditions:['requestExpeditions','requestMercenaries','requestUsolMercenaries','requestExpeditionConfig'],
  drone:['requestDroneOptions'],daily:['fetchDailyOps']
 });
 const error=code=>Object.assign(Error(code),{code});
 const same=(a,b)=>a&&b&&a.accountId===b.accountId&&a.documentId===b.documentId;
 const clean=x=>String(x??'').slice(0,160),id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x),CACHE_MS=5*60*1000;
 const CACHE_POLICY=Object.freeze({loadout:CACHE_MS,expeditions:60000,drone:60000,daily:CACHE_MS,markets:CACHE_MS});
 const identified=row=>typeof row?.id==='string'&&row.id.length>0;
 const identifiedRows=rows=>Array.isArray(rows)?rows.filter(identified):[];
 const decisionNumbers={lootWeight:[-99,99],riskWeight:[-99,99]};
 const mercBooleans=['enabled','autoClaim','autoDecide','decideWhenManual','hasInsurance','autoInsurance','autoChooseUsolFirst','autoChooseMerc','ignoreEliteMerc',
  'decisionWeightsEnabled','getRidOfVeterans','applyMercCostLimiter','pauseBelowCredits','smartBudgetEnabled'];
 const mercBudgets=[['applyMercCostLimiter','maxMercCost',999999],['pauseBelowCredits','minCredits',999999999]];
 const mercSettings=[...mercBooleans,...Object.keys(decisionNumbers),...mercBudgets.map(([,key])=>key),
  'checkIntervalMinutes','mercenaryId','locationConfigId','goal'];
 const droneBooleans=['enabled','paused','autoClaim','autoDecide','decideWhenManual','autoChooseLocation','fullChargeOnly','repairEnabled',
  'repairOnLowBattery','pauseOnRepairFail','decisionWeightsEnabled'];
 const droneNumbers={repairDurabilityThreshold:[1,99],repairTarget:[2,100],lowBatteryThreshold:[1,99],...decisionNumbers};
 const droneChoices=['locationConfigId','missionId'];
 const droneSettings=[...droneBooleans,...Object.keys(droneNumbers),...droneChoices,'goal'];
 const droneOptions=options=>identifiedRows(options?.locations).filter(row=>id(row.id));
 function droneStatus(options){
  if(!options||typeof options!=='object'||Array.isArray(options)||!Object.hasOwn(options,'drone'))return 'unread';
  const drone=options.drone;
  return drone===null?'none':drone&&typeof drone==='object'&&!Array.isArray(drone)?'ready':'unread';
 }
 function observedAmount(value){
  if(typeof value!=='number'&&!(typeof value==='string'&&/^\d+(?:\.\d+)?$/.test(value.trim())))return null;
  const amount=Number(value);
  return Number.isFinite(amount)&&amount>=0?amount:null;
 }
 const hasMercList=raw=>Array.isArray(raw)||Array.isArray(raw?.mercenaries);
 function mercList(raw){if(!hasMercList(raw))return null;const list=Array.isArray(raw)?raw:raw.mercenaries;return [...new Map([...list,...(Array.isArray(raw?.eliteSlots)?raw.eliteSlots.map(x=>x?.mercenary):[])].filter(x=>x?.id).map(x=>[x.id,x])).values()];}
 function items(data,kind){
  if(kind==='hardware'){const installed=Object.entries(data?.equippedHardware||{}).filter(([,item])=>item?.id).map(([slot,item])=>({...item,category:item.category||slot.toUpperCase()})),all=[...installed,...(Array.isArray(data?.ownedHardware)?data.ownedHardware:[])],unique=new Map();for(const item of all)if(item?.id&&!unique.has(item.id))unique.set(item.id,item);return [...unique.values()];}
  const installed=identifiedRows(data?.equippedSoftware),owned=identifiedRows(data?.ownedSoftware),ids=new Set(installed.map(x=>x.id));
  return [...installed.map(x=>({...x,installed:true})),...owned.filter(x=>!ids.has(x.id)).map(x=>({...x,installed:false}))];
 }
 function equipped(data,kind,moduleId){
  if(kind==='hardware')return Object.values(data?.equippedHardware||{}).some(x=>x?.id===moduleId);
  const installed=data?.equippedSoftware;
  if(!Array.isArray(installed))return null;
  if(installed.some(x=>x?.id===moduleId))return true;
  // Absence alone is not an uninstall receipt. A valid equipped list and
  // the selected item still present in owned software prove the change.
  if(!installed.every(identified)||!identifiedRows(data.ownedSoftware).some(x=>x.id===moduleId))return null;
  return false;
 }
 function equipmentRows(loadout,kind){
  const details=root.Cor3LoadoutDetails,owned=kind==='hardware'?loadout?.ownedHardware:loadout?.ownedSoftware;
  const images=new Map();
  if(details&&Array.isArray(owned))for(const item of owned){const image=details.imageUrl(item?.image);if(item?.id&&image)images.set(item.id,image);}
  return items(loadout,kind).map(item=>{
   const info=details?.project(item,kind)||{stats:[],functions:[],demands:[],manufacturer:'',version:''};
   const slot=kind==='hardware'?{category:clean(item.category).toUpperCase()}:{};
   return {id:clean(item.id),name:clean(item.name),...slot,installed:kind==='hardware'?equipped(loadout,kind,item.id):item.installed===true,...info,image:info.image||images.get(item.id)||null};
  });
 }
 const queueView=net=>net?{active:clean(net.active),queued:Array.isArray(net.queued)?net.queued.map(clean):[],blocked:clean(net.blocked),owner:clean(net.lease?.owner),pageWait:root.Cor3PageWaitFor?.(net)||null}:null;
 function create({identity=root.Cor3CenterIdentity,admit,store=root.Cor3CenterStore,allowed=()=>root.Cor3Automation?.allowed()===true,dispatch,enqueue,queue=()=>root.Cor3NetworkRuntime?.snapshot(),version='2.5.6',now=()=>Date.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms)),observeMs=35000}={}){
  let lastOperation=null,sequence=0,pending=null,readSequence=0,autoBatch=null,autoFlight=null;
  let cachedScope=null,equipmentView=null,cacheReadSequence=0;
  const heavyFields=Object.freeze({
   loadoutData:'loadoutUpdatedAt',
   loadoutPresetsV1:null,
   mercenariesData:'mercenariesUpdatedAt',
   usolMercenariesData:'usolMercenariesUpdatedAt',
   expeditionConfigData:null,
   usolExpeditionConfigData:null,
   droneData:'droneDataUpdatedAt',
   dailyOpsData:'dailyOpsUpdatedAt',
   expeditionsData:'expeditionsDataUpdatedAt',
  });
  const freshnessKeys={loadout:['loadoutUpdatedAt'],expeditions:['expeditionsDataUpdatedAt'],drone:['droneDataUpdatedAt'],daily:['dailyOpsUpdatedAt'],markets:['marketDataUpdatedAt','darkMarketDataUpdatedAt','soyuzMarketDataUpdatedAt','usolMarketDataUpdatedAt']};
  const autoKeys=['loadoutData','loadoutError','expeditionsData','mercenariesData','usolMercenariesData','expeditionConfigData',
   'mercenariesUpdatedAt','usolMercenariesUpdatedAt','droneData','dailyOpsData',...Object.values(freshnessKeys).flat(),
   ...Object.values(root.Cor3JobBatchFactory?.markets||{}).map(m=>m.key+'SummaryV1')];
  const fieldGroups=keys=>({keys,heavy:keys.filter(k=>Object.hasOwn(heavyFields,k)),light:keys.filter(k=>!Object.hasOwn(heavyFields,k))});
  const panelFields=fieldGroups(KEYS),freshnessFields=fieldGroups(autoKeys);
  const cachedFields=new Map(),revisions=new Map();
  const loadoutObservation=Symbol('loadout-observation');
  const revision=key=>revisions.get(key)||0;
  const canObserve=typeof store.onChanged?.addListener==='function';
  store.onChanged?.addListener(changes=>{
   for(const [key,stamp] of Object.entries(heavyFields)){
    if(!Object.hasOwn(changes,key)&&!(stamp&&Object.hasOwn(changes,stamp))&&!(key==='loadoutData'&&Object.hasOwn(changes,'loadoutError')))continue;
    revisions.set(key,revision(key)+1);
    cachedFields.delete(key);
   }
  });
  async function viewData(scope,serial,fields=panelFields){
   const {keys,heavy,light}=fields;
   const get=async keys=>{
    const data=await store.get(keys);
    if(!same(identity.snapshot(),scope))throw error('PAGE_CHANGED');
    if(serial!==undefined&&serial!==readSequence)throw error('PAGE_READ_SUPERSEDED');
    return data;
   };
   if(!canObserve)return get(keys);
   if(!same(cachedScope,scope)){
    cachedScope=scope;
    cachedFields.clear();
    equipmentView=null;
   }
   const cacheSerial=++cacheReadSequence,initial=new Map(cachedFields);
   const observed=new Map(heavy.map(key=>[key,revision(key)]));
   const missing=new Set(heavy.filter(key=>!initial.has(key)));
   const data=await get([...light,...missing]);
   const reread=new Set(heavy.filter(key=>{
    if(revision(key)!==observed.get(key))return true;
    if(missing.has(key))return false;
    const stamp=heavyFields[key];
    return stamp&&initial.get(key)?.stamp!==data[stamp];
   }));
   if(reread.size){
    for(const key of reread)observed.set(key,revision(key));
    const recheck=reread.has('loadoutData')?[...reread,'loadoutUpdatedAt','loadoutError']:[...reread];
    const values=await get(recheck);
    for(const key of recheck){
     delete data[key];
     if(Object.hasOwn(values,key))data[key]=values[key];
    }
   }
   for(const key of heavy){
    const stamp=heavyFields[key]?data[heavyFields[key]]:undefined;
    const cached=initial.get(key);
    if(!missing.has(key)&&!reread.has(key)&&cached&&observed.get(key)===revision(key)){
     if(cached.present)data[key]=cached.value;
     continue;
    }
    // A newer notification owns this field. Preserve its invalidation for the next view.
    if(cacheSerial===cacheReadSequence&&observed.get(key)===revision(key)){
     cachedFields.set(key,{stamp,present:Object.hasOwn(data,key),value:data[key]});
    }
   }
   data[loadoutObservation]=observed.get('loadoutData');
   return data;
  }
  const autoAttempts=new Map(),autoKinds=['loadout','expeditions','drone','daily','markets'];
  const jobBatch=root.Cor3JobBatchFactory?.create({check:s=>check(s,true),read:k=>store.get(k),send,queue,now,sleep,
   canObserve:scope=>same(identity?.snapshot(),scope)&&identity?.status?.().code==='CENTER_CONNECTED'&&allowed(),
   busy:()=>root.Cor3PageBusy?.()===true});
  const autoMarket=root.Cor3AutoMarketFactory?.create({scope:()=>identity?.snapshot(),check:s=>check(s,true),read:k=>store.get(k),claim:async(p,s)=>{await check(s,true);await store.update('autoMarketJobsSeenV1',p);await check(s,true);},begin:(s,f)=>jobBatch.beginAfterRefresh(s,f),batch:s=>jobBatch.status(s),queue,allowed,busy:()=>root.Cor3PageBusy?.()===true,now,log:(code,_phase,info)=>root.Cor3RuntimeLog?.log(code,root.Cor3UiLanguage?.logText?.(code,'Automatic market tasks','en')||'Automatic market tasks',info)});
  const autoMarketWatchKeys=new Set([...(root.Cor3JobBatchFactory?.keys||[]),'autoRunMarketJobsEnabled']);
  store.onChanged?.addListener(changes=>{if(Object.keys(changes).some(k=>autoMarketWatchKeys.has(k)))autoMarket?.wake();});
  jobBatch?.subscribe(()=>autoMarket?.wake());
  async function saveAutoMarket(enabled,selection,expected){const scope=await check(expected,true);if(typeof enabled!=='boolean'||!Array.isArray(selection)||selection.some(x=>!root.Cor3JobBatchFactory.types.includes(x)))throw error('PAGE_SETTING_INVALID');const types=root.Cor3JobBatchFactory.resolveTypes(selection);if(enabled&&!types.length)throw error('PAGE_JOB_TYPES_EMPTY');await store.set({autoRunMarketJobsEnabled:enabled,autoFinishAllJobTypes:types});await check(scope,true);const data=await store.get(['autoRunMarketJobsEnabled','autoFinishAllJobTypes']);await check(scope,true);if(data.autoRunMarketJobsEnabled!==enabled||JSON.stringify(data.autoFinishAllJobTypes)!==JSON.stringify(types))throw error('PAGE_SAVE_UNCONFIRMED');autoMarket?.wake();return {phase:'saved'};}
  const freshAt=(value,at,maxAge)=>Number.isFinite(value)&&value>0&&value<=at+1000&&at-value<maxAge;
  function freshData(kind,data,at){
   const fresh=value=>freshAt(value,at,CACHE_POLICY[kind]);
   if(kind==='loadout')return !!data.loadoutData&&!data.loadoutError&&fresh(data.loadoutUpdatedAt);
   if(kind==='expeditions')return Array.isArray(data.expeditionsData)&&hasMercList(data.mercenariesData)&&hasMercList(data.usolMercenariesData)&&!!data.expeditionConfigData&&fresh(data.expeditionsDataUpdatedAt);
   if(kind==='drone')return droneStatus(data.droneData)!=='unread'&&fresh(data.droneDataUpdatedAt);
   if(kind==='daily')return data.dailyOpsData!=null&&fresh(data.dailyOpsUpdatedAt);
   return ['marketDataUpdatedAt','darkMarketDataUpdatedAt','soyuzMarketDataUpdatedAt','usolMarketDataUpdatedAt'].every(k=>fresh(data[k]))&&Object.values(root.Cor3JobBatchFactory?.markets||{}).every(m=>{const reset=Date.parse((data[m.key+'SummaryV1']||data[m.key])?.nextJobsResetAt);return !Number.isFinite(reset)||reset>at;});
  }
  async function autoReadStep(expected,session,retryKinds){
   const local=identity?.snapshot(),localQueue=queue();
   if(local&&allowed()&&(!expected||same(expected,local))&&localQueue&&same(localQueue,local)&&(localQueue.active||localQueue.queued?.length||localQueue.blocked)){for(const item of autoAttempts.values())if(same(item.scope,local)&&!item.done)item.waitAt=now();return {phase:'waiting',owner:clean(localQueue.blocked||localQueue.active||'queue')};}
   const scope=await check(expected,true);
   if(!autoBatch||autoBatch.session!==session||!same(autoBatch.scope,scope))autoBatch={scope,session,remaining:Array.isArray(retryKinds)?autoKinds.filter(k=>retryKinds.includes(k)):[...autoKinds],failed:[]};
   const live=queue();if(live&&!same(live,scope))throw error('PAGE_CHANGED');if(live&&(live.active||live.queued?.length||live.blocked)){for(const item of autoAttempts.values())if(same(item.scope,scope)&&!item.done)item.waitAt=now();return {phase:'waiting',owner:clean(live.blocked||live.active||'queue')};}
   const batch=autoBatch,data=await viewData(scope,undefined,freshnessFields);await check(scope,true);const at=now();batch.failed=batch.failed.filter(kind=>!freshData(kind,data,at));
   batch.remaining=batch.remaining.filter(kind=>{if(!freshData(kind,data,at))return true;const previous=autoAttempts.get(kind);if(previous&&same(previous.scope,scope)){previous.done=true;previous.succeeded=true;}return false;});
   while(batch.remaining.length){const kind=batch.remaining[0],previous=autoAttempts.get(kind);
    const net=queue();if(net&&!same(net,scope))throw error('PAGE_CHANGED');
    if(net&&(net.active||net.queued?.length||net.blocked)){if(previous&&same(previous.scope,scope)&&!previous.done)previous.waitAt=at;return {phase:'waiting',owner:clean(net.active||net.blocked||'queue')};}
    if(previous&&same(previous.scope,scope)&&(!previous.done||!previous.succeeded&&at-previous.at<30000)){
     if(!previous.done&&at-previous.waitAt<(kind==='loadout'?35000:15000))return {phase:'loading',kind};
     previous.done=true;batch.failed.push(kind);batch.remaining.shift();continue;
    }
    autoAttempts.set(kind,{scope,at,waitAt:at,done:false});
    try{await refresh(kind,scope,true);}catch(e){if(!same(identity.snapshot(),scope)||!allowed())throw e;const attempt=autoAttempts.get(kind);if(attempt&&same(attempt.scope,scope)){attempt.done=true;attempt.succeeded=false;}batch.failed.push(kind);batch.remaining.shift();return {phase:'loading',kind:batch.remaining[0]||kind};}
    return {phase:'loading',kind};
   }
   const expiries=autoKinds.filter(kind=>freshData(kind,data,at)).flatMap(kind=>freshnessKeys[kind].map(key=>data[key]+CACHE_POLICY[kind]));
   for(const m of Object.values(root.Cor3JobBatchFactory?.markets||{})){const reset=Date.parse((data[m.key+'SummaryV1']||data[m.key])?.nextJobsResetAt);if(Number.isFinite(reset)&&reset>at)expiries.push(reset);}
   return {phase:batch.failed.length?'partial':'complete',failed:[...new Set(batch.failed)],freshUntil:expiries.length?Math.min(...expiries):null};
  }
  function autoRead(expected,session=0,retryKinds=null){
   if(autoFlight)return autoFlight;
   const flight=autoReadStep(expected,session,retryKinds);autoFlight=flight;
   return flight.finally(()=>{if(autoFlight===flight)autoFlight=null;});
  }
  async function check(expected,write=false){const local=identity?.snapshot();if(!local||!/^FREEL_[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}$/.test(local.accountId)||!local.documentId)throw error('PAGE_ACCOUNT_UNAVAILABLE');if(expected&&!same(expected,local))throw error('PAGE_CHANGED');
   let proof;try{proof=await admit(local.documentId);}catch{throw error('PAGE_BINDING_UNAVAILABLE');}const after=identity.snapshot();if(after&&!same(local,after))throw error('PAGE_CHANGED');if(proof?.allowed!==true||!same(local,after)||!same(local,proof.snapshot))throw error('PAGE_BINDING_UNAVAILABLE');if(write&&!allowed())throw error('PAGE_AUTOMATION_PAUSED');return Object.freeze({accountId:local.accountId,documentId:local.documentId});
  }
  // Read only the current document's in-memory state. Cached storage and dispatch are not involved.
  function readStatus(){
   const scope=identity?.snapshot(),connection=identity?.status?.().code||'CENTER_ACCOUNT_NOT_READY';
   const empty={at:now(),connection,scope:null,queue:null,batch:null,allowed:false};
   if(!scope||connection!=='CENTER_CONNECTED')return empty;
   const net=queue();
   if(!same(scope,identity.snapshot()))return {...empty,connection:'CENTER_BINDING_REVOKED'};
   if(!same(net,scope))return {...empty,scope,allowed:allowed()};
   let batch=null;
   try{batch=jobBatch?.status(scope)||null;}catch(e){if(e.code==='PAGE_QUEUE_UNREAD')return {...empty,scope,allowed:allowed()};throw e;}
   return {...empty,scope,queue:queueView(net),batch,allowed:allowed()};
  }
  function dispatchEvidence(data,scope,drone,droneError){
   // The account store can contain observations from a previous document.
   // Use fresh readings for availability and this document's receipt for an unlisted launch.
   const observedAt=now(),fresh=at=>Number.isFinite(at)&&at>0&&observedAt>=at&&observedAt-at<=CACHE_POLICY.drone;
   const options=data.droneData, hasOptions=!droneError&&fresh(data.droneDataUpdatedAt);
   // The runtime clears a warning only when it can reconcile the pending action.
   // An idle, mismatched or newer options read does not change that proof.
   const receipt=data.droneWarning,ours=receipt?.documentId===scope.documentId&&Number.isFinite(receipt.at)&&
    receipt.at>0&&receipt.at<=observedAt;
   const droneState={confirmed:ours&&receipt.code==='drone-launch-confirmed'&&!!id(receipt.missionId),unconfirmed:ours&&receipt.code==='drone-outcome-unconfirmed'};
   if(hasOptions){
    const current=observedAmount(options?.battery?.current),max=observedAmount(options?.battery?.max);
    const battery=current!==null&&max!==null&&max>0&&current<=max?{current,max}:null;
    const durability=observedAmount(options?.drone?.durability);
    droneState.flight=id(options?.activeMissionId)||id(options?.activeMission?.id);
    droneState.none=droneStatus(options)==='none';
    droneState.repair=options?.drone?.isRepairing===true||durability===0||(durability!==null&&drone.repairEnabled===true&&
     root.Cor3ExpeditionPriority?.droneNeedsRepair?.(options.drone,battery,drone)===true);
    const target=battery&&!drone.fullChargeOnly&&!droneState.flight&&!droneState.none&&!droneState.repair
     ?root.Cor3ExpeditionPriority?.droneChargeTarget?.(options,drone):null;
    droneState.charging=drone.fullChargeOnly===true&&battery&&current<max?battery:
     Number.isFinite(target)?{current,max,target}:null;
   }
   const mercFlight=fresh(data.expeditionsDataUpdatedAt)&&Array.isArray(data.expeditionsData)&&
    data.expeditionsData.some(row=>id(row?.id)&&['PREPARING','IN_PROGRESS','RUNNING'].includes(row.status));
   return {mercFlight,drone:droneState};
  }
  function jobsView(data,scope,live){
   const factory=root.Cor3JobBatchFactory;
   if(!factory)return null;
   const tracker=Array.isArray(data.autoJobsTracker)?data.autoJobsTracker:[];
   const rows=tracker.slice(-50).filter(x=>x&&typeof x==='object').map(x=>({
    jobId:clean(x.jobId),name:root.Cor3RunLog?.text(x.name||x.type||'').slice(0,100)||'',
    status:factory.resultStatus(x.status),...factory.resultDelay?.(x),error:root.Cor3RunLog?.text(x.error||'').slice(0,320)||''
   }));
   return {
    autoEnabled:data.autoRunMarketJobsEnabled!==false,autoStatus:autoMarket?.status()||null,
    types:factory.resolveTypes(data.autoFinishAllJobTypes),batch:same(live,scope)?jobBatch.status(scope,data.autoJobsRunning?null:tracker,data.autoJobsTrackerUpdatedAt):null,
    executor:factory.executorStatus(live,scope,data.autoJobsRunning),reportedRunning:data.autoJobsRunning===true,
    recent:{at:Number(data.autoJobsTrackerUpdatedAt)||null,rows,
     unconfirmed:tracker.some(x=>x?.status==='running'||x?.status==='pending')},
    resets:Object.fromEntries(Object.entries(factory.markets).map(([k,m])=>[k,(data[m.key+'SummaryV1']||data[m.key])?.nextJobsResetAt||null])),
    marketReputation:Object.fromEntries(Object.entries(factory.markets).map(([k,m])=>[k,data[m.key+'SummaryV1']?.reputation??null]))
   };
  }
  async function read(expected){const serial=++readSequence,scope=await check(expected);const data=await viewData(scope,serial);await check(scope);if(serial!==readSequence)throw error('PAGE_READ_SUPERSEDED');
   if(pending&&same(pending.scope,scope))await reconcile(data);
   const own=x=>same(x,scope),sample=queue(),live=own(sample)?sample:null;
   const loadout=data.loadoutData,loadoutPresets=root.Cor3LoadoutPresets?.readLibrary(data.loadoutPresetsV1);
   const loadoutRevision=data[loadoutObservation]??revision('loadoutData'),loadoutCurrent=loadoutRevision===revision('loadoutData');
   let equipment=canObserve&&equipmentView&&equipmentView.data===loadout&&
    equipmentView.revision===loadoutRevision?equipmentView:null;
   if(!equipment){equipment={data:loadout,revision:loadoutRevision,hardware:equipmentRows(loadout,'hardware'),software:equipmentRows(loadout,'software'),resources:root.Cor3LoadoutDetails?.projectResources?.(loadout?.resources)||[],suggestionRoles:root.Cor3LoadoutPresets?.suggestionRoles?.(loadout,root.Cor3LoadoutAlgorithms)||[]};if(canObserve&&loadoutCurrent)equipmentView=equipment;}
   const {hardware,software}=equipment;
   const logs=own(data.automationRunLogs)&&Array.isArray(data.automationRunLogs.entries)?data.automationRunLogs.entries.slice(-10).filter(x=>typeof x?.message==='string').map(x=>{
    const entry={at:Number(x.at)||0,code:clean(x.code),message:root.Cor3RunLog?.text(x.message).slice(0,240)||clean(x.message)};
    if(entry.code==='expedition-mail.state'){
     const mailCounts={};
     for(const name of ['pending','eligible']){
      const count=x.data?.[name];
      if(Number.isSafeInteger(count)&&count>=0)mailCounts[name]=count;
     }
     if(Object.keys(mailCounts).length)entry.mailCounts=mailCounts;
    }
    return entry;
   }):[];
   const coreMercs=mercList(data.mercenariesData),usolMercs=mercList(data.usolMercenariesData),mercs=[...(coreMercs||[]),...(usolMercs||[])];
   const locations=[data.expeditionConfigData,data.usolExpeditionConfigData].flatMap(x=>identifiedRows(x?.locations));
   const project=(x,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(x||{},k)).map(k=>[k,x[k]]));
   const merc=project(data.autoSendMerc,mercSettings);
   const drone=project(data.autoDrone,droneSettings);
   const droneLocations=droneOptions(data.droneData).map(location=>({
    id:location.id,name:clean(location.name||location.id),
    missions:identifiedRows(location.missions).filter(row=>id(row.id)).map(mission=>({id:mission.id,name:clean(mission.name||mission.id)}))
   }));
   const droneError=data.droneOptionsReadError?.documentId===scope.documentId&&Number(data.droneOptionsReadError.at)>=Number(data.droneDataUpdatedAt||0)?clean(data.droneOptionsReadError.code):null;
   const readStatus={coreMercenaries:coreMercs===null?'unread':coreMercs.length?'ready':'empty',usolMercenaries:usolMercs===null?'unread':usolMercs.length?'ready':'empty',drone:droneError?'error':droneStatus(data.droneData),droneError};
   const retainedSettings={merc:project(data.autoSendMerc,['hasInsurance','autoInsurance','applyMercCostLimiter','pauseBelowCredits','maxMercCost','minCredits','smartBudgetEnabled']),drone:project(data.autoDrone,['repairEnabled','pauseOnRepairFail'])};
   return {scope,version,selectedTheme:clean(data.selectedTheme),mercDecision:project(data.mercLaunchDecisionV1,['at','cover','premium','cap','total','method','reason','estimated']),autoReload:data.pageAutoReloadEnabled!==false,autoSellRewardSpace:data.autoSellForExpeditionRewards===true,
    rewardSaleTiers:root.Cor3StashSpace?.readSaleTiers(data.expeditionRewardSaleTiers)??null,
    rewardSalePriceLimits:root.Cor3StashSpace?.readSalePriceLimits(data.expeditionRewardSalePriceLimits)??null,
    rewardKeepRules:data.expeditionRewardKeepRules===undefined?[]:root.Cor3StashSpace?.readKeepRules(data.expeditionRewardKeepRules)??null,
    expeditionMailNotice:data.expeditionMailNotice,mercRetryAt:data.expeditionLaunchError?.reason==='insufficient_credits'?data.expeditionLaunchError?.retryAt||null:null,
    dispatch:dispatchEvidence(data,scope,drone,droneError),
    dailyClaim:typeof data.dailyOpsData?.hasClaimedToday==='boolean'?data.dailyOpsData.hasClaimedToday:null,jobs:jobsView(data,scope,live),readStatus,retainedSettings,allowed:allowed(),helperMode:data.helperMode===true,defaults:{markets:data.autoUpdateMarkets,daily:data.autoDailyHackEnabled},merc,drone,droneLocations,droneAvailable:droneStatus(data.droneData)==='ready',loadout:{available:!!loadout,at:Number(data.loadoutUpdatedAt)||null,hardware,software,resources:equipment.resources,suggestionRoles:equipment.suggestionRoles,suggestionReady:loadoutCurrent&&!!loadout&&recentPresetLoadout(data),suggestionRevision:equipment.revision,presets:presetMetadata(loadoutPresets),canRestore:!!loadoutPresets?.previous,restoreRevision:loadoutPresets?.previous?JSON.stringify(loadoutPresets.previous):null,equippedHardware:Object.entries(loadout?.equippedHardware||{}).map(([category,x])=>({category:clean(category),name:clean(x?.name)}))},mercenaries:mercs.map(x=>({id:clean(x.id),name:clean(x.callsign||x.name)})),locations:locations.map(x=>({id:clean(x.id),name:clean(x.name)})),queue:queueView(live),logs,operation:same(lastOperation,scope)?{...lastOperation}:null,cache:Object.fromEntries(['marketDataUpdatedAt','darkMarketDataUpdatedAt','soyuzMarketDataUpdatedAt','usolMarketDataUpdatedAt','expeditionsDataUpdatedAt','droneDataUpdatedAt','dailyOpsUpdatedAt'].map(k=>[k,Number.isFinite(data[k])?data[k]:null]))};
  }
  async function send(action,scope,extra={},task=null){await check(scope,true);if(task&&!task.valid())throw error('PAGE_CHANGED');const result=await dispatch({action,...extra,centerIdentityDocumentId:scope.documentId});await check(scope,true);if(!result||result.success===false||result.ok===false||result.error)throw error('PAGE_ACTION_REJECTED');return result;}
  async function refresh(kind,expected,rosterOnly=false){if(!Object.hasOwn(REFRESH,kind))throw error('PAGE_ACTION_UNSUPPORTED');const scope=await check(expected,true),responses=[];for(const action of REFRESH[kind])responses.push(await send(action,scope,rosterOnly&&['requestMercenaries','requestUsolMercenaries'].includes(action)?{rosterOnly:true}:{}));return {phase:responses.some(x=>x.queued==='queued'||x.queued==='already-queued')?'queued':'requested'};}
  function bools(input,keys){const out={};for(const k of keys)if(Object.hasOwn(input,k)){if(typeof input[k]!=='boolean')throw error('PAGE_SETTING_INVALID');out[k]=input[k];}return out;}
  const validBudget=(value,max)=>Number.isSafeInteger(value)&&value>=0&&value<=max;
  function applyNumberSettings(input,patch,ranges){
   for(const [name,[min,max]] of Object.entries(ranges))if(Object.hasOwn(input,name)){
    const value=input[name];
    if(!Number.isInteger(value)||value<min||value>max)throw error('PAGE_SETTING_INVALID');
    patch[name]=value;
   }
  }
  async function save(kind,input,expected,expectedDroneLocationId){if(!input||typeof input!=='object'||Array.isArray(input))throw error('PAGE_SETTING_INVALID');const scope=await check(expected,true),key=kind==='merc'?'autoSendMerc':kind==='drone'?'autoDrone':null;if(!key)throw error('PAGE_SETTING_INVALID');
   const keys=kind==='merc'?mercSettings:droneSettings;
   if(Object.keys(input).some(k=>!keys.includes(k)))throw error('PAGE_SETTING_UNSUPPORTED');
   const patch=bools(input,kind==='merc'?mercBooleans:droneBooleans);
   applyNumberSettings(input,patch,kind==='merc'?decisionNumbers:droneNumbers);
   if(Object.hasOwn(input,'goal')){
    const selected=input.goal;
    if(typeof selected!=='string'||(!(kind==='merc'&&['market-highest','value'].includes(selected))&&root.Cor3ExpeditionGoals?.normalize(selected)!==selected))throw error('PAGE_SETTING_INVALID');
    patch.goal=selected;
   }
   if(!Object.keys(input).length)return {phase:'saved'};
   const reads=[key];
   if(kind==='drone'&&(patch.enabled===true||droneChoices.some(name=>Object.hasOwn(input,name)&&input[name]!==null)))reads.push('droneData');
   if(kind==='merc'){
    if(Object.hasOwn(input,'mercenaryId')&&input.mercenaryId!==null)reads.push('mercenariesData','usolMercenariesData');
    if(Object.hasOwn(input,'locationConfigId')&&input.locationConfigId!==null)reads.push('expeditionConfigData','usolExpeditionConfigData');
   }
   const raw=await store.get(reads);
   await check(scope,true);
   let missionLocation;
   if(kind==='merc'){
    if(Object.hasOwn(input,'checkIntervalMinutes')){
     const n=input.checkIntervalMinutes;if(!Number.isInteger(n)||n<5||n>1440)throw error('PAGE_SETTING_INVALID');patch.checkIntervalMinutes=n;
    }
    const mercs=[...(mercList(raw.mercenariesData)||[]),...(mercList(raw.usolMercenariesData)||[])];
    const locations=[raw.expeditionConfigData,raw.usolExpeditionConfigData].flatMap(x=>identifiedRows(x?.locations));
    for(const [k,list]of [['mercenaryId',mercs],['locationConfigId',locations]])if(Object.hasOwn(input,k)){const value=input[k];if(value!==null&&(!id(value)||!list.some(x=>x.id===value)))throw error('PAGE_SELECTION_UNAVAILABLE');patch[k]=value;}
    if(Object.hasOwn(patch,'mercenaryId')){
     const chosen=mercs.find(row=>row.id===patch.mercenaryId);
     patch.mercenaryName=clean(chosen?.callsign||chosen?.name).slice(0,80);
    }
    const prior=raw[key]||{},enabling=patch.enabled===true&&prior.enabled!==true;
    for(const [guard,amount,max] of mercBudgets){
     if(Object.hasOwn(input,amount)){
      if(!validBudget(input[amount],max))throw error('PAGE_BUDGET_INVALID');
      patch[amount]=input[amount];
     }
     const enabled=patch[guard]??prior[guard];
     if(enabling&&typeof enabled!=='boolean')throw error('PAGE_BUDGET_REQUIRED');
     if(enabled===true&&(enabling||Object.hasOwn(patch,guard))&&!validBudget(patch[amount]??prior[amount],max))throw error('PAGE_BUDGET_REQUIRED');
    }
   }else{
    if(Object.hasOwn(patch,'repairTarget')||Object.hasOwn(patch,'repairDurabilityThreshold')){
     const previous=root.Cor3ExpeditionPriority?.normalizeDronePriority?.(raw[key])??raw[key]??{};
     if((patch.repairTarget??previous.repairTarget??100)<=(patch.repairDurabilityThreshold??previous.repairDurabilityThreshold??60))throw error('PAGE_SETTING_INVALID');
    }
    if(patch.enabled&&droneStatus(raw.droneData)!=='ready')throw error('PAGE_DRONE_UNAVAILABLE');
    if(droneChoices.some(name=>Object.hasOwn(input,name))){
     const previous=raw[key]||{},locations=droneOptions(raw.droneData);
     const destination=Object.hasOwn(input,'locationConfigId')?input.locationConfigId:previous.locationConfigId;
     const location=locations.find(row=>row.id===destination);
     if(Object.hasOwn(input,'locationConfigId')){
      if(destination!==null&&!location)throw error('PAGE_SELECTION_UNAVAILABLE');
      patch.locationConfigId=destination;
      if(destination!==previous.locationConfigId)patch.missionId=null;
     }
     if(Object.hasOwn(input,'missionId')){
      if(!Object.hasOwn(input,'locationConfigId')){
       missionLocation=id(destination)?destination:null;
       if(expectedDroneLocationId!==undefined&&expectedDroneLocationId!==missionLocation)
        throw error('PAGE_DRONE_LOCATION_CHANGED');
      }
      const mission=input.missionId;
      if(mission!==null&&(!id(mission)||!identifiedRows(location?.missions).some(row=>row.id===mission)))
       throw error('PAGE_SELECTION_UNAVAILABLE');
      patch.missionId=mission;
     }
    }
   }
   await check(scope,true);
   if(missionLocation===undefined)await store.update(key,patch);
   else{
    const result=await store.updateDroneAtLocation(patch,missionLocation);
    if(result?.updated!==true)throw error(result?.reason==='mission-unavailable'?'PAGE_SELECTION_UNAVAILABLE':'PAGE_DRONE_LOCATION_CHANGED');
   }
   await check(scope,true);
   const saved=(await store.get(key))[key];await check(scope,true);
   if(!Object.entries(patch).every(([k,v])=>saved?.[k]===v))throw error('PAGE_SAVE_UNCONFIRMED');
   return {phase:'saved'};
  }
  function operation(scope,id,phase,details){
   if(!same(identity.snapshot(),scope))return;
   const previous=same(lastOperation,scope)?lastOperation:null;
   if(previous&&(Number(previous.id)>Number(id)||previous.id===id&&
     (phase==='queued'||previous.phase===phase&&previous.details===details)))return;
   lastOperation={...scope,id,phase,at:now(),details};
   // Presentation state must not hold the equipment queue or delay receipt handling.
   void store.set({inPageOperationState:{...lastOperation}}).catch(()=>{});
  }
  function matches(data,intent){return equipped(data.loadoutData,intent.kind,intent.moduleId)===intent.install;}
  const receiptKey='equipmentReceiptV1';
  let recoveredScope=null;
  const resumable=record=>record?.phase==='pending'&&id(record.moduleId)&&Number.isFinite(record.sentAt)&&
   typeof record.token==='string'&&typeof record.install==='boolean'&&['hardware','software'].includes(record.kind);
  const hasOptions=data=>data.loadoutAction==='get.options'||!Object.hasOwn(data,'loadoutAction');
  const fullKit=data=>root.Cor3LoadoutPresets?.capture(data.loadoutData);
  const actionFor=(kind,install)=>kind==='hardware'?'equip.hardware':install?'equip.software':'unequip.software';
  async function reserveEquipment(p){
   await check(p.scope,true);
   if(!p.task.valid())throw error('PAGE_CHANGED');
   const {sentAt,kind,moduleId,install,priorStamp}=p;
   const token=[p.scope.documentId,p.id,sentAt,p.index||0].join(':');
   const value={phase:'pending',token,documentId:p.scope.documentId,sentAt,kind,moduleId,install,priorStamp,
    ...(p.preset?{preset:true,slot:p.slot||null,target:p.target,before:p.before,restore:p.restore,prior:p.prior,index:p.index}:{} )};
   await store.set({[receiptKey]:value});
   await check(p.scope,true);
   if(!p.task.valid())throw error('PAGE_CHANGED');
   p.token=token;
   recoveredScope=p.scope;
  }
  async function settleEquipment(p,data,failed){
   const model=root.Cor3LoadoutPresets;
   const current=failed?p.before:fullKit(data);
   const done=!!(p.preset&&model?.equal(current,p.target));
   const progress=p.preset&&!done&&current&&p.restore&&!model.equal(current,p.restore);
   const record=progress?{phase:'resume',token:p.token,checkpoint:current,target:p.target,restore:p.restore}:
    {phase:'closed',token:p.token};
   // Keep the old restore point if the first change was explicitly rejected.
   if(failed&&p.preset&&!p.index&&p.restore&&model.equal(p.before,p.restore)){
    await writePresets(p.scope,presetKey,library=>model.equal(library.previous,p.restore)?{...library,previous:p.prior||null}:library);
   }
   await check(p.scope,true);
   await store.set({[receiptKey]:record});
   return done;
  }
  function matches(data,intent){return equipped(data.loadoutData,intent.kind,intent.moduleId)===intent.install;}
  async function reconcile(data){
   const p=pending;
   if(!p?.task.valid()||!same(identity.snapshot(),p.scope)||!Number.isFinite(data.loadoutUpdatedAt)||
      data.loadoutUpdatedAt<p.sentAt||data.loadoutUpdatedAt<=p.priorStamp)return;
   if(p.settling)return p.settling;
   const failed=!!data.loadoutError&&data.loadoutErrorAction===p.errorAction&&!p.recovered;
   const evidence=!data.loadoutError&&(hasOptions(data)||!p.recovered&&data.loadoutAction===p.errorAction);
   const verified=evidence&&(p.preset?root.Cor3LoadoutPresets.verifiesStep(data.loadoutData,p):matches(data,p));
   let unchanged=false;
   if(!failed&&!verified){
    if(!p.abandoned||!evidence||data.loadoutAction!=='get.options'||data.loadoutUpdatedAt<p.sentAt+3000)return;
    const sameBaseline=p.preset?root.Cor3LoadoutPresets.equal(fullKit(data),p.before):
     equipped(data.loadoutData,p.kind,p.moduleId)===!p.install;
    if(!sameBaseline)return;
    p.unchangedAt??=data.loadoutUpdatedAt;
    unchanged=data.loadoutUpdatedAt-p.unchangedAt>=3500&&data.loadoutUpdatedAt>=p.sentAt+12000;
    if(!unchanged)return;
   }
   p.settling=(async()=>{
    const done=await settleEquipment(p,data,failed||unchanged);
    if(pending!==p||!p.task.valid())return;
    pending=null;
    p.receipt={data,failed:failed||unchanged};
    if(p.preset&&!p.abandoned)return;
    if(unchanged)operation(p.scope,p.id,p.preset&&p.index?'partial':'failed','PAGE_EQUIPMENT_NOT_APPLIED');
    else if(p.preset&&!done)operation(p.scope,p.id,failed&&!p.index?'failed':'partial',failed?'配装方案已停止，游戏拒绝了上一步':'配装方案已停止，上一步已确认');
    else operation(p.scope,p.id,failed?'failed':'observed',failed?'游戏返回配装错误':p.preset?'游戏已确认方案配装':'游戏配装已确认');
    p.task.finish();
   })();
   try{await p.settling;}finally{p.settling=null;}
  }
  // Only the observation is restored after navigation. A fresh page never replays an old write.
  async function recoverEquipment(scope,receipt){
   if(!same(scope,identity.snapshot())||pending?.task.valid()||!allowed())return;
   if(!resumable(receipt)){recoveredScope=scope;return;}
   const live=queue();
   if(!same(scope,live)||live.active||live.blocked||live.queued?.length)return;
   const opId=String(++sequence);
   enqueue('page-equip',async task=>{
    try{
     const saved=(await store.get(receiptKey))[receiptKey];
     if(!task.valid()||!same(scope,identity.snapshot())||!resumable(saved)||saved.token!==receipt.token){task.finish();return;}
     await check(scope,true);
     if(!task.valid())return;
     pending={...saved,scope,id:opId,task,abandoned:true,recovered:true,errorAction:actionFor(saved.kind,saved.install),
      priorStamp:Math.max(saved.sentAt,now()-1)};
     recoveredScope=scope;
     operation(scope,opId,'unconfirmed','配装结果未确认，保留端点占用；读取配装后再次核对');
     task.fail('equipment-unconfirmed');
     await send('requestLoadout',scope,{},task);
    }catch{if(pending?.task!==task)task.finish();}
   });
  }
  async function ensureEquipmentFree(scope,data){
   if(pending?.task.valid())throw error('PAGE_EQUIPMENT_PENDING');
   if(resumable(data[receiptKey])){
    await recoverEquipment(scope,data[receiptKey]);
    throw error('PAGE_EQUIPMENT_PENDING');
   }
  }
  let equipmentReadBusy=false;
  store.onChanged?.addListener(changes=>{
   if(pending && lastOperation?.phase==='unconfirmed' && ('loadoutUpdatedAt' in changes || 'loadoutError' in changes)){
    const original=pending;
    store.get(equipmentObservationKeys).then(data=>{
     if(pending===original && same(identity.snapshot(),original.scope))return reconcile(data);
    }).catch(()=>{});
   }
  });
  async function recheckEquipment(){
   if(equipmentReadBusy)return;
   const scope=identity.snapshot(),p=pending;
   if(!p?.task.valid()){
    if(scope&&allowed()&&!same(scope,recoveredScope)){
     equipmentReadBusy=true;
     try{await check(scope,true);await recoverEquipment(scope,(await store.get(receiptKey))[receiptKey]);}
     finally{equipmentReadBusy=false;}
    }
    return;
   }
   if(lastOperation?.phase!=='unconfirmed'||!same(scope,p.scope))return;
   if(now()<(p.nextCheck||0))return;
   equipmentReadBusy=true;
   try{
    await check(p.scope,true);
    if(pending!==p||!p.task.valid())return;
    const observed=await store.get(equipmentObservationKeys);
    if(pending!==p||!p.task.valid()||!same(identity.snapshot(),p.scope))return;
    await reconcile(observed);
    if(pending!==p||!p.task.valid())return;
    if((p.attempts||0)>=3){p.nextCheck=now()+60000;return;}
    p.nextCheck=now()+[8000,18000,40000][p.attempts||0];
    p.attempts=(p.attempts||0)+1;
    await send('requestLoadout',p.scope);
    if(pending===p)p.checks=(p.checks||0)+1;
   }finally{equipmentReadBusy=false;}
  }
  async function equip(kind,moduleId,install,expected){if(!['hardware','software'].includes(kind)||!id(moduleId)||typeof install!=='boolean'||(kind==='hardware'&&!install))throw error('PAGE_EQUIPMENT_INVALID');const scope=await check(expected,true),opId=String(++sequence);
   if(pending?.task.valid())throw error('PAGE_EQUIPMENT_PENDING');
   const snapshot=await store.get(['loadoutData',receiptKey]);await check(scope,true);
   await ensureEquipmentFree(scope,snapshot);
   if(!items(snapshot.loadoutData,kind).some(x=>x.id===moduleId))throw error('PAGE_EQUIPMENT_NOT_OWNED');
   const outcome=enqueue('page-equip',async task=>{
    let submitted=false;try{
     await check(scope,true);if(!task.valid())return;
     const before=await store.get(['loadoutUpdatedAt',receiptKey]);
     if(resumable(before[receiptKey]))throw error('PAGE_EQUIPMENT_PENDING');
     const fresh=await readFreshPresetLoadout(scope,task,Number(before.loadoutUpdatedAt)||0,'PAGE_LOADOUT_UNAVAILABLE');
     if(!task.valid())return;
     if(!items(fresh.loadoutData,kind).some(x=>x.id===moduleId))throw error('PAGE_EQUIPMENT_NOT_OWNED');
     const installed=equipped(fresh.loadoutData,kind,moduleId);
     if(installed===null)throw error('PAGE_LOADOUT_UNAVAILABLE');
     if(installed===install){operation(scope,opId,'observed','当前配装已满足选择');task.finish();return;}
     const action=kind==='hardware'?'equipHardware':install?'equipSoftware':'unequipSoftware';
     const step={scope,id:opId,task,kind,moduleId,install,sentAt:now(),priorStamp:fresh.loadoutUpdatedAt,errorAction:actionFor(kind,install)};
     await reserveEquipment(step);
     submitted=true;pending=step;
     await send(action,scope,{moduleConfigId:moduleId},task);
     operation(scope,opId,'requested','配装请求已发出，等待游戏确认');
     await send('requestLoadout',scope,{},task);
     await observeEquipment(scope,task,now()+observeMs,async data=>{
      await reconcile(data);return pending!==step;
     });
     if(task.valid()&&pending?.id===opId){step.abandoned=true;operation(scope,opId,'unconfirmed','配装结果未确认，保留端点占用；读取配装后再次核对');task.fail('equipment-unconfirmed');}
    }catch(e){if(!task.valid())return;if(submitted&&pending?.id===opId)pending.abandoned=true;
     operation(scope,opId,submitted?'unconfirmed':'failed',submitted?'配装结果未确认，端点仍被占用':e.code||'PAGE_ACTION_FAILED');if(submitted)task.fail('equipment-unconfirmed');else task.finish();}
   });
   if(outcome==='master-paused')throw error('PAGE_AUTOMATION_PAUSED');if(outcome==='already-running'||outcome==='already-queued')throw error('PAGE_EQUIPMENT_PENDING');
   operation(scope,opId,'queued','配装操作已排队');
   return {phase:outcome==='started'?'requested':'queued',id:opId};
  }
  const presetKey='loadoutPresetsV1';
  const equipmentObservationKeys=['loadoutData','loadoutUpdatedAt','loadoutError','loadoutErrorAction','loadoutAction'];
  const presetReadKeys=[presetKey,receiptKey,...equipmentObservationKeys];
  const presetMetadata=library=>library?.presets.map(({name,updatedAt})=>({name,updatedAt}))??[];
  let presetWrites=Promise.resolve();
  function presetsModel(){
   if(!root.Cor3LoadoutPresets)throw error('PAGE_PRESET_LOADOUT_INCOMPLETE');
   return root.Cor3LoadoutPresets;
  }
  function presetName(input){
   const name=presetsModel().presetName(input);
   if(!name)throw error('PAGE_PRESET_NAME_INVALID');
   return name;
  }
  function recentPresetLoadout(data){
   const stamp=data.loadoutUpdatedAt,at=now();
   return !data.loadoutError&&Number.isFinite(stamp)&&stamp>0&&stamp<=at&&at-stamp<=CACHE_MS;
  }
  function captureRecent(data){
   if(!recentPresetLoadout(data))throw error('PAGE_PRESET_LOADOUT_STALE');
   const captured=presetsModel().capture(data.loadoutData);
   if(!captured)throw error('PAGE_PRESET_LOADOUT_INCOMPLETE');
   return captured;
  }
  function writePresets(expected,keys,edit){
   const next=presetWrites.then(async()=>{
    const scope=await check(expected,true),data=await store.get(keys),library=presetsModel().readLibrary(data[presetKey]);
    await check(scope,true);
    const value=edit(library,data);
    await store.set({[presetKey]:value});
    await check(scope,true);
    const confirmed=await store.get(presetKey);
    await check(scope,true);
    if(JSON.stringify(presetsModel().readLibrary(confirmed[presetKey]))!==JSON.stringify(value))throw error('PAGE_SAVE_UNCONFIRMED');
    return {phase:'saved'};
   });
   presetWrites=next.catch(()=>{});
   return next;
  }
  async function listLoadoutPresets(expected){
   const scope=await check(expected),data=await store.get(presetKey);
   await check(scope);
   return presetMetadata(presetsModel().readLibrary(data[presetKey]));
  }
  async function saveLoadoutPreset(input,expected,allowOverwrite=false){
   const name=presetName(input);
   return writePresets(expected,presetReadKeys,(library,data)=>{
    const kit=captureRecent(data),index=library.presets.findIndex(row=>row.name===name);
    if(index<0&&library.presets.length>=presetsModel().limit)throw error('PAGE_PRESET_LIMIT');
    if(index>=0&&allowOverwrite!==true)throw error('PAGE_PRESET_NAME_TAKEN');
    const entry={name,updatedAt:Math.max(now(),Math.min((library.presets[index]?.updatedAt||0)+1,Number.MAX_SAFE_INTEGER)),kit};
    if(index<0)library.presets.push(entry);
    else library.presets[index]=entry;
    return library;
   });
  }
  async function deleteLoadoutPreset(input,expected){
   const name=presetName(input);
   return writePresets(expected,presetKey,library=>{
    if(!library.presets.some(row=>row.name===name))throw error('PAGE_PRESET_NOT_FOUND');
    return {...library,presets:library.presets.filter(row=>row.name!==name)};
   });
  }
  function resolvePreset(data,name){
   const library=presetsModel().readLibrary(data[presetKey]);
   const target=name===null?library.previous:library.presets.find(row=>row.name===name)?.kit;
   if(!target)throw error(name===null?'PAGE_PRESET_RESTORE_UNAVAILABLE':'PAGE_PRESET_NOT_FOUND');
   return target;
  }
  function presetStamp(current,target,plan){
   return JSON.stringify([current,target,plan.steps.map(({kind,moduleId,install})=>[kind,moduleId,install])]);
  }
  async function previewPreset(name,expected){
   const scope=await check(expected),data=await store.get(presetReadKeys);
   await check(scope);
   const target=resolvePreset(data,name),current=captureRecent(data);
   const plan=presetsModel().makePlan(data.loadoutData,target);
   return {name,steps:plan.steps.map(({kind,name,install})=>({kind,name,install})),blocked:plan.blocked,stamp:plan.blocked?undefined:presetStamp(current,target,plan)};
  }
  // Fetch the selected kit's markets on demand. Large lot arrays stay out of the regular C3 poll.
  async function inspectBuild(role,expected,forShop=false){
   const scope=await check(expected,forShop);
   const model=presetsModel(),markets=root.Cor3JobBatchFactory?.markets||{};
   const catalog=model.blueprints?.find(entry=>entry.id===role?.build);
   if(!catalog||!catalog.goals.some(g=>g.ability===role.ability&&g.target===role.target))throw error('PAGE_PRESET_SUGGEST_UNAVAILABLE');
   const keys=model.inspectBuild({},markets,role,now()).parts.map(p=>markets[p.market]?.key).filter(Boolean);
   const stamp=revision('loadoutData'),data=await store.get([...equipmentObservationKeys,'loadoutPurchaseCheckV1','darkMarketAvailable','usolMarketAvailable','soyuzMarketAvailable',...new Set(keys.flatMap(key=>[key,key+'QuoteInvalidAt']))]);
   await check(scope,forShop);
   if(stamp!==revision('loadoutData'))throw error('PAGE_PRESET_CHANGED');
   const report=model.inspectBuild(data,markets,role,now());
   if(forShop){
    captureRecent(data);
    const live=queue();
    if(!same(live,scope)||pending?.task.valid()||live.active||live.blocked||live.queued?.length)throw error('PAGE_EQUIPMENT_PENDING');
   }
   return {...report,at:data.loadoutUpdatedAt,read:data.loadoutAction==='get.options',revision:stamp,ready:recentPresetLoadout(data)&&!!model.capture(data.loadoutData)};
  }
  async function markShopReview(role,row,expected){
   const scope=await check(expected);
   const part=presetsModel().inspectBuild({},root.Cor3JobBatchFactory?.markets||{},role,now())?.parts.find(p=>p.name===row?.name);
   if(!part||!id(row.lotId)||!Number.isSafeInteger(row.price)||row.price<=0||!Number.isSafeInteger(row.balance)||row.balance<row.price)
    throw error('PAGE_PRESET_CHANGED');
   await store.update('loadoutPurchaseCheckV1',{[part.name]:{at:now(),lotId:row.lotId,price:row.price,balance:row.balance}});
   await check(scope);
  }
  let lastSuggestion=null,suggestionGeneration=0;
  async function suggestLoadout(role,expected,seenAt,seenRevision){
   lastSuggestion=null;
   const generation=++suggestionGeneration;
   const scope=await check(expected),data=await store.get(equipmentObservationKeys);
   await check(scope);
   captureRecent(data);
   if(data.loadoutUpdatedAt!==seenAt||(seenRevision!==undefined&&revision('loadoutData')!==seenRevision))throw error('PAGE_PRESET_CHANGED');
   const {kit,...suggestion}=presetsModel().suggestOwnedLoadout(data.loadoutData,role,root.Cor3LoadoutAlgorithms);
   if(generation!==suggestionGeneration)throw error('PAGE_PRESET_CHANGED');
   if(kit&&suggestion.steps.length)lastSuggestion={scope,seenAt,generation,role:{...suggestion.role},
    revision:revision('loadoutData'),stamp:presetStamp(captureRecent(data),kit,suggestion),kit,power:suggestion.power};
   return {...suggestion,token:lastSuggestion?.generation,steps:suggestion.steps.map(({kind,name,install})=>({kind,name,install}))};
  }
  async function applyLoadoutSuggestion(token,scope){
   const approved=lastSuggestion;
   if(!approved||!same(scope,approved.scope)||approved.generation!==token)throw error('PAGE_PRESET_CHANGED');
   lastSuggestion=null;
   return applyPreset(null,scope,approved.stamp,approved);
  }
  async function observeEquipment(scope,task,deadline,accept){
   let lastRevision=-1,lastRead=-Infinity;
   while(task.valid()&&now()<deadline){
    const at=now(),nextRevision=revision('loadoutData');
    if(nextRevision!==lastRevision||at-lastRead>=(canObserve?1600:400)||deadline-at<=400){
     lastRevision=nextRevision;
     lastRead=at;
     await check(scope,true);
     if(!task.valid())return;
     const data=await store.get(equipmentObservationKeys);
     if(!task.valid())return;
     if(await accept(data))return data;
    }
    await sleep(Math.min(400,Math.max(0,deadline-now())));
   }
  }
  async function readFreshPresetLoadout(scope,task,priorStamp,reason='PAGE_PRESET_LOADOUT_STALE'){
   const started=now(),deadline=started+observeMs;
   const isFresh=data=>data.loadoutUpdatedAt>priorStamp&&data.loadoutUpdatedAt>=started&&!data.loadoutError&&hasOptions(data);
   for(const until of [started+Math.floor(observeMs/2),deadline]){
    if(!task.valid()||now()>=deadline)break;
    await check(scope,true);
    try{await send('requestLoadout',scope,{},task);}
    catch(e){if(e.code!=='PAGE_ACTION_REJECTED')throw e;}
    const fresh=await observeEquipment(scope,task,until,isFresh);
    if(fresh)return fresh;
   }
   throw error(reason);
  }
  async function applyPreset(name,expected,previewStamp,suggestion=null){
   const scope=await check(expected,true),model=presetsModel(),opId=String(++sequence);
   if(pending?.task.valid())throw error('PAGE_EQUIPMENT_PENDING');
   const request=await store.get(presetReadKeys);
   await check(scope,true);
   await ensureEquipmentFree(scope,request);
   if(suggestion&&(suggestion.seenAt!==request.loadoutUpdatedAt||suggestion.revision!==revision('loadoutData')))throw error('PAGE_PRESET_CHANGED');
   const target=suggestion?suggestion.kit:resolvePreset(request,name),baseline=captureRecent(request),preview=model.makePlan(request.loadoutData,target);
   if(preview.blocked)throw error(preview.blocked);
   const stamp=presetStamp(baseline,target,preview);
   if(previewStamp!==undefined&&previewStamp!==stamp)throw error('PAGE_PRESET_CHANGED');
   const outcome=enqueue('page-equip',async task=>{
    let step=null,completed=0;
    try{
     if(!task.valid())return;
     let data=await readFreshPresetLoadout(scope,task,Number(request.loadoutUpdatedAt)||0);
     await check(scope,true);
     // Re-plan from the fresh equipment reply. Never apply a changed recommendation silently.
     let currentTarget;
     if(suggestion){
      const fresh=model.suggestOwnedLoadout(data.loadoutData,suggestion.role,root.Cor3LoadoutAlgorithms);
      if(!fresh.kit||fresh.blocked||fresh.power!==suggestion.power)throw error('PAGE_PRESET_CHANGED');
      currentTarget=fresh.kit;
     }else currentTarget=resolvePreset(await store.get(presetKey),name);
     let current=model.capture(data.loadoutData);
     if(!model.equal(baseline,current)||!model.equal(target,currentTarget))throw error('PAGE_PRESET_CHANGED');
     const plan=model.makePlan(data.loadoutData,target);
     if(plan.blocked)throw error(plan.blocked);
     if(presetStamp(current,target,plan)!==stamp)throw error('PAGE_PRESET_CHANGED');
     const history=request[receiptKey];
     const resume=history?.phase==='resume'&&model.equal(history.target,target)&&model.equal(history.checkpoint,current);
     const restore=resume?history.restore:current;
     let prior=null;
     if(plan.steps.length&&(name!==null||suggestion))await writePresets(scope,presetKey,library=>{
      const selected=suggestion?suggestion.kit:library.presets.find(row=>row.name===name)?.kit||null;
      if(!model.equal(target,selected))throw error('PAGE_PRESET_CHANGED');
      prior=library.previous;
      return {...library,previous:restore};
     });
     const total=plan.steps.length;
     for(const change of plan.steps){
      const beforeStep=await store.get(equipmentObservationKeys);
      await check(scope,true);
      if(beforeStep.loadoutError||!model.equal(current,model.capture(beforeStep.loadoutData)))throw error('PAGE_PRESET_CHANGED');
      data=beforeStep;
      if(!task.valid())return;
      if(task.renew?.()===false)throw error('PAGE_PRESET_CHANGED');
      const action=change.kind==='hardware'?'equipHardware':change.install?'equipSoftware':'unequipSoftware';
      const errorAction=change.kind==='hardware'?'equip.hardware':change.install?'equip.software':'unequip.software';
      const next=model.afterStep(current,change);
      step={...change,scope,id:opId,task,preset:true,errorAction,sentAt:now(),priorStamp:data.loadoutUpdatedAt,
       before:current,target,restore:name!==null||suggestion?restore:null,prior,index:completed};
      try{await reserveEquipment(step);}catch(e){step=null;throw e;}
      pending=step;
      await send(action,scope,{moduleConfigId:change.moduleId},task);
      operation(scope,opId,'requested','等待游戏确认方案配装步骤');
      await reconcile(await store.get(equipmentObservationKeys));
      if(!step.receipt)await send('requestLoadout',scope,{},task);
      if(!step.receipt)await observeEquipment(scope,task,now()+observeMs,async observed=>{
       await reconcile(observed);
       return !!step.receipt;
      });
      if(!task.valid())return;
      if(!step.receipt)throw error('PAGE_EQUIPMENT_PENDING');
      if(step.receipt.failed)throw error('PAGE_PRESET_GAME_REJECTED');
      data=step.receipt.data;
      step=null;
      completed++;
      current=model.capture(data.loadoutData);
      if(!model.equal(current,next))throw error('PAGE_PRESET_CHANGED');
     }
     operation(scope,opId,'observed',total?'游戏已确认方案配装':'当前配装已满足方案');
     task.finish();
    }catch(e){
     if(!task.valid())return;
     if(step&&!step.receipt){
      step.abandoned=true;
      task.fail('equipment-unconfirmed');
      operation(scope,opId,'unconfirmed','配装方案已停止，等待上一步确认');
     }else{
      operation(scope,opId,completed||step?.receipt&&!step.receipt.failed?'partial':'failed',e.code||'PAGE_ACTION_FAILED');
      task.finish();
     }
    }
   });
   if(outcome==='master-paused')throw error('PAGE_AUTOMATION_PAUSED');
   if(outcome==='already-running'||outcome==='already-queued')throw error('PAGE_EQUIPMENT_PENDING');
   operation(scope,opId,'queued','方案切换已排队');
   return {phase:outcome==='started'?'requested':'queued',id:opId};
  }
  return Object.freeze({read,readStatus,refresh,autoRead,equip,
   listLoadoutPresets,saveLoadoutPreset,deleteLoadoutPreset,suggestLoadout,applyLoadoutSuggestion,inspectBuild,markShopReview,
   previewLoadoutPreset:async(input,scope)=>previewPreset(presetName(input),scope),
   applyLoadoutPreset:async(input,scope,stamp)=>applyPreset(presetName(input),scope,stamp),
   previewLoadoutRestore:scope=>previewPreset(null,scope),
   restoreLoadoutPreset:(scope,stamp)=>applyPreset(null,scope,stamp),
   verifyPage:s=>check(s,true), recheckEquipment,equipmentChecks:()=>pending?.checks||0,
   async saveRewardSpaceSale(value,expected){
    const scope=await check(expected,true);
    if(typeof value!=='boolean')throw error('PAGE_SETTING_INVALID');
    await store.set({autoSellForExpeditionRewards:value});
    await check(scope,true);
    const saved=await store.get('autoSellForExpeditionRewards');
    await check(scope,true);
    if(saved.autoSellForExpeditionRewards!==value)throw error('PAGE_SAVE_UNCONFIRMED');
    return {phase:'saved'};
   },
   async saveRewardSalePriceLimits(value,expected){
    const scope=await check(expected,true);
    const limits=value&&root.Cor3StashSpace?.readSalePriceLimits(value);
    if(!limits)throw error('PAGE_SETTING_INVALID');
    await store.set({expeditionRewardSalePriceLimits:limits});
    await check(scope,true);
    const saved=await store.get('expeditionRewardSalePriceLimits');
    await check(scope,true);
    const confirmed=root.Cor3StashSpace.readSalePriceLimits(saved.expeditionRewardSalePriceLimits);
    if(!Object.hasOwn(saved,'expeditionRewardSalePriceLimits')||
       JSON.stringify(confirmed)!==JSON.stringify(limits))throw error('PAGE_SAVE_UNCONFIRMED');
    return {phase:'saved'};
   },
   async saveRewardSaleTiers(value,expected){
    const scope=await check(expected,true);
    const tiers=Array.isArray(value)&&root.Cor3StashSpace?.readSaleTiers(value);
    if(!tiers)throw error('PAGE_SETTING_INVALID');
    await store.set({expeditionRewardSaleTiers:tiers});
    await check(scope,true);
    const saved=await store.get('expeditionRewardSaleTiers');
    await check(scope,true);
    if(!Object.hasOwn(saved,'expeditionRewardSaleTiers')||
       JSON.stringify(saved.expeditionRewardSaleTiers)!==JSON.stringify(tiers))throw error('PAGE_SAVE_UNCONFIRMED');
    return {phase:'saved'};
   },
   async saveRewardKeepRules(text,expected){
    const scope=await check(expected,true);
    const rules=root.Cor3StashSpace?.parseKeepRules(text);
    if(!rules)throw error('PAGE_REWARD_KEEP_INVALID');
    await store.set({expeditionRewardKeepRules:rules});
    await check(scope,true);
    const saved=await store.get('expeditionRewardKeepRules');
    await check(scope,true);
    if(JSON.stringify(root.Cor3StashSpace.readKeepRules(saved.expeditionRewardKeepRules))!==JSON.stringify(rules)||
       !Object.hasOwn(saved,'expeditionRewardKeepRules'))throw error('PAGE_SAVE_UNCONFIRMED');
    return {phase:'saved'};
   },
   async saveAutoReload(value,s){await check(s,true);if(typeof value!=='boolean')throw error('PAGE_SETTING_INVALID');await store.set({pageAutoReloadEnabled:value});await check(s,true);return {phase:'saved'};},
saveAutoMarket,startAutoMarket:()=>autoMarket?.start(),catchUpAutoMarket:()=>autoMarket?.catchUp?.(),wakeAutoMarket:delay=>autoMarket?.wake(delay),stopAutoMarket:()=>autoMarket?.stop(),onJobsState:fn=>{const off=jobBatch?.subscribe(fn),offQueue=root.Cor3NetworkRuntime?.subscribe?.(()=>jobBatch?.publish());return()=>{off?.();offQueue?.();};},runJobs:(selection,scope)=>{if(!jobBatch)throw error('PAGE_JOB_UNAVAILABLE');return jobBatch.begin(scope,selection);},stopJobs:scope=>{if(!jobBatch)throw error('PAGE_JOB_UNAVAILABLE');return jobBatch.stop(scope);},saveMerc:(x,s)=>save('merc',x,s),saveDrone:(x,s,location)=>save('drone',x,s,location)});
 }
 root.Cor3InPageControlsFactory=Object.freeze({create,keys:KEYS,cacheMs:CACHE_MS,cachePolicy:CACHE_POLICY});
})(globalThis);
