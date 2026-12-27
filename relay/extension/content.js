(() => {
  function cor3AutomationAllowed() { return !!globalThis.Cor3Automation && Cor3Automation.allowed(); }
  function networkScope() { const id=globalThis.Cor3CenterIdentity?.snapshot(); return id ? {accountId:id.accountId,documentId:id.documentId}:null; }
  let dailySession = null;
  function dailyReadOptions(token) {
    return {headers:{Authorization:token}, signal:AbortSignal.timeout(15000)};
  }
  const dailyRetryClock = () => globalThis.performance?.now() ?? Date.now();
  function currentDailySession(session) {
    const scope = networkScope();
    return !!session && session === dailySession && cor3AutomationAllowed() && !!scope &&
      session.accountId === scope.accountId && session.documentId === scope.documentId;
  }
  function withDailyToken(callback) {
    const session = dailySession;
    const valid = () => currentDailySession(session) && session.ready;
    if (!valid()) { callback(null,valid); return; }
    Cor3CenterStore.get("sessionAuthDocumentId", result =>
      callback(valid() && result.sessionAuthDocumentId === session.documentId ? session.token : null, valid));
  }
  async function receiveDailySession(identity, token) {
    let session = dailySession;
    if (!currentDailySession(session) || session.token !== token) {
      session = {accountId:identity.accountId, documentId:identity.documentId, token, ready:false, pending:false, loaded:false, retryAfter:0};
      dailySession = session;
    }
    if (session.pending || session.loaded || dailyRetryClock() < session.retryAfter) return;
    session.pending = true;
    try {
      if (!session.ready) {
        await Cor3CenterStore.get("sessionAuthDocumentId");
        if (!currentDailySession(session)) return;
        await Cor3CenterStore.remove("bearerToken");
        if (!currentDailySession(session)) return;
        await Cor3CenterStore.set({sessionAuthDocumentId:identity.documentId, sessionAuthReadyAt:Date.now()});
        if (!currentDailySession(session)) return;
        session.ready = true;
        postDailyHackDiag("session.ready", "Current page session synchronized");
      }
      const response = await fetch("https://svc-corie.cor3.gg/api/user-daily-claim", dailyReadOptions(token));
      if (!response.ok) throw Error("DAILY_STATE_HTTP_" + response.status);
      const data = await response.json();
      if (!currentDailySession(session)) return;
      if (typeof data?.hasClaimedToday !== "boolean") throw Error("DAILY_STATE_INVALID");
      await Cor3CenterStore.set({dailyOpsData:data, dailyOpsUpdatedAt:Date.now(), dailyOpsError:null});
      session.loaded = true;
    } catch {
      if (currentDailySession(session)) {
        session.retryAfter = dailyRetryClock() + 60000;
        postDailyHackDiag("session.retry", "Session handoff or daily state read did not complete", null, "warn");
      }
    } finally { session.pending = false; }
  }
  const runtimeLog=globalThis.Cor3RunLog?.create({scope:networkScope,sink:payload=>Cor3CenterStore.set({automationRunLogs:payload})});
  globalThis.Cor3RuntimeLog=runtimeLog;
  function timedWindows(){return globalThis.Cor3PageLifetime.timedWindows();}
  function timedActivityRunning(){return timedWindows().length>0;}
  let networkCoordinator,jobBatchReceipt=null,activeJobRun=null,networkPumpTimer=null,networkPumpAt=null;
  let interruptedMarketTimer=null;
  const networkObservers=new Set();
  function scheduleNetworkPump() {
    const delay=networkCoordinator.nextPumpDelay();
    const at=delay===null?null:Date.now()+delay;
    if(networkPumpTimer!==null){
      if(at!==null&&networkPumpAt<=at)return;
      clearTimeout(networkPumpTimer);
    }
    networkPumpAt=at;
    networkPumpTimer=at===null?null:setTimeout(()=>{
      networkPumpTimer=null;networkPumpAt=null;
      networkCoordinator.pump();
      scheduleNetworkPump();
    },delay);
  }
  function network() {
    if(!networkCoordinator)networkCoordinator=Cor3NetworkCoordinator.create({scope:networkScope,allowed:cor3AutomationAllowed,
      blocked:()=>timedActivityRunning(),
      log:(...args)=>runtimeLog?.log(...args),onChange:status=>{
        scheduleNetworkPump();
        if(status.active||status.queued.length||status.blocked)disarmBackgroundRecovery();
        _automationActive=status.running;_automationQueue=status.waiting;
        if(cor3AutomationAllowed())Cor3CenterStore.set({automationQueueStatus:status,networkRuntimeStatus:status}).catch(()=>{});
        _postAutomationStatus(status);
        for(const fn of networkObservers)try{fn(status);}catch{}
      }});
    return networkCoordinator;
  }
  const stashRental=globalThis.Cor3StashRental?.create({
    allowed:cor3AutomationAllowed,blocked:()=>timedActivityRunning()||!!_sorting2,
    enqueue:run=>network().enqueue('stash-rental',run,24),
    get:keys=>Cor3CenterStore.get(keys),set:patch=>Cor3CenterStore.set(patch),
    post:message=>window.postMessage(message,location.origin)
  });
  async function recoverExpiredJobBatch(){
    const scope=networkScope(), task=autoJobTask, run=activeJobRun, execution=run?.execution;
    if(!scope||!task?.valid()||!sameRecoveryScope(scope,run?.scope)||execution?.ticket!==task.id||
        !Number.isFinite(execution.dispatchedAt))return;
    const eligible=()=>{
      const queue=network().snapshot();
      return task===autoJobTask && task.valid() && activeJobRun===run && !execution.recoveryRequested &&
        !execution.finishedAt && Date.now()-Math.max(execution.lastTrackerAt??execution.dispatchedAt,execution.lastProgressAt??0)>=60000 &&
        sameRecoveryScope(scope,networkScope()) && queue.lease?.id===task.id &&
        queue.lease.expired===true &&
        queue.blocked==='lease-expired' && !timedActivityRunning();
    };
    if(!eligible())return;
    // Preserve the unresolved write across documents before asking the executor to stop.
    const suspect=()=>execution.tracker
      ? (execution.lastStartedJobId?[execution.lastStartedJobId]:[])
      : execution.sentJobIds;
    const ids=suspect();
    if(!Array.isArray(ids))return;
    if(ids.length){
      const saved=await Cor3CenterStore.get('autoJobsUnconfirmedIds');
      if(!eligible())return;
      const previous=Array.isArray(saved.autoJobsUnconfirmedIds)?saved.autoJobsUnconfirmedIds:[];
      const held=[...new Set([...previous,...ids])];
      await Cor3CenterStore.set({autoJobsUnconfirmedIds:held,autoJobsUnconfirmedAt:Date.now()});
      if(!eligible()||suspect().some(id=>!held.includes(id)))return;
    }
    execution.recoveryRequested=true;
    runtimeLog?.log('jobs.watchdog.stop','市场批次长时间无进展，正在等待执行器停止回执',null,'warn');
    window.postMessage({type:'COR3_AUTOJOB_STOP',runTicket:task.id,recovery:true},location.origin);
  }
  globalThis.Cor3PageBusy=()=>timedActivityRunning();
  globalThis.Cor3RequestBootstrap=()=>queueMarketRefresh({type:'COR3_INITIAL_FETCH_RUN'},'initial-fetch');
  globalThis.Cor3NetworkRuntime=Object.freeze({snapshot:()=>network().snapshot(),recheckMarkets:()=>checkMarketRefreshClock(),batchReceipt:()=>jobBatchReceipt?structuredClone(jobBatchReceipt):null,subscribe:fn=>{networkObservers.add(fn);return()=>networkObservers.delete(fn);}});
  const pageOpenedAt=dailyRetryClock(), recoveryMonitor=globalThis.Cor3PageLifetime?.monitor();
  let hiddenSince=globalThis.document?.hidden?pageOpenedAt:null;
  window.addEventListener('visibilitychange',()=>{
    hiddenSince=document.hidden?dailyRetryClock():null;
    disarmBackgroundRecovery();
  },{capture:true});
  let lastInputAt=pageOpenedAt, recoveryChecking=false, disabledRecoveryScope=null;
  let recoveryPort=null, recoveryIdleArmed=false;
  const sameRecoveryScope=(a,b)=>!!a && !!b && a.accountId===b.accountId && a.documentId===b.documentId;
  function disarmBackgroundRecovery(){
    if(!recoveryIdleArmed)return;
    recoveryIdleArmed=false;
    try{recoveryPort?.postMessage({type:'unsafe'});}catch{}
  }
  for(const name of ['pointerdown','keydown','input','wheel'])window.addEventListener(name,e=>{
    if(!e.isTrusted)return;
    lastInputAt=dailyRetryClock();
    disarmBackgroundRecovery();
  },{capture:true,passive:true});
  window.addEventListener('pagehide',disarmBackgroundRecovery);
  window.addEventListener('offline',()=>{lastPageWait=null;recoveryMonitor?.reset();disarmBackgroundRecovery();});
  Cor3CenterStore.onChanged?.addListener(changes=>{
    if(changes.pageAutoReloadEnabled){
      disabledRecoveryScope=changes.pageAutoReloadEnabled.newValue===false?networkScope():null;
      recoveryMonitor?.reset();
      disarmBackgroundRecovery();
    }
  });
  let lastPageWait=null;
  globalThis.Cor3PageWaitFor=scope=>{
    if(!scope || !lastPageWait || lastPageWait.account!==scope.accountId || lastPageWait.documentId!==scope.documentId ||
        dailyRetryClock()-lastPageWait.at>95000)return null;
    return lastPageWait.code;
  };
  if(window.top===window&&globalThis.chrome?.runtime){
    chrome.runtime.onConnect?.addListener(port=>{
      if(port.name!=='cor3-background-page-recovery'||port.sender?.id!==chrome.runtime.id||port.sender.tab)return;
      const scope=networkScope();
      if(!scope)return;
      disarmBackgroundRecovery();
      recoveryPort=port;
      port.onDisconnect.addListener(()=>{
        if(recoveryPort!==port)return;
        recoveryPort=null;recoveryIdleArmed=false;
      });
      try{port.postMessage({type:'ready',...scope});}catch{recoveryPort=null;}
    });
    chrome.runtime.onMessage.addListener((request,sender,respond)=>{
      if(request?.type!=='cor3-background-page-recovery-probe'||sender.id!==chrome.runtime.id||sender.tab)return;
      const scope=networkScope(), hidden=document.hidden===true;
      if(!scope||scope.documentId!==request.documentId)return;
      let idle=false;
      if(hidden&&recoveryPort&&navigator.onLine&&dailyRetryClock()-lastInputAt>=120000){
        const status=globalThis.Cor3InPageControls?.readStatus();
        const queue=status?.queue,batch=status?.batch;
        const formOpen=document.activeElement?.matches?.('textarea,input:not([type]),input[type=text],[contenteditable=true]')||
          [...document.querySelectorAll('dialog[open],[aria-modal="true"],[data-component-name*="Captcha"]')].some(node=>node.getClientRects().length>0);
        idle=!!(status?.allowed&&sameRecoveryScope(scope,status.scope)&&queue&&!queue.active&&!queue.owner&&
          !queue.queued.length&&!queue.blocked&&(!batch||['complete','cancelled'].includes(batch.phase)&&batch.ready)&&
          !globalThis.Cor3ControlDraftOpen?.()&&!formOpen);
      }
      recoveryIdleArmed=idle;
      respond({...scope,hidden,idle});
    });
  }
  function recoveryObservation(){
    const scope=networkScope(),windows=timedWindows(),q=network().snapshot(windows.length>0);
    const emptyIce=windows.length===1 && globalThis.Cor3PageLifetime.emptyIce(windows[0]) ? (windows[0].closest?.('[data-component-name="ApplicationWindow"]') || windows[0]) : null;
    const terminal=windows.length===1 && !emptyIce ? globalThis.Cor3PageLifetime.terminalWait(windows[0]) : null;
    const partition=windows.length===1 && !emptyIce && !terminal ? globalThis.Cor3PageLifetime.partitionWait?.(windows[0]) : null;
    const connection=emptyIce||terminal||partition;
    const stalledRead=q.lease?.expired && q.blocked==='lease-expired' && globalThis.Cor3PageLifetime.readRecovery(q.active);
    const execution=activeJobRun?.execution;
    const jobStopPending=q.active==='auto-jobs'&&q.blocked==='lease-expired'&&
      sameRecoveryScope(scope,activeJobRun?.scope)&&execution?.ticket===q.lease?.id&&
      execution?.recoveryRequested===true&&!execution.finishedAt;
    const client=globalThis.Cor3InPageControls, status=client?.readStatus();
    const batch=status?.batch;
    // Heartbeats and queue bookkeeping can continue even with a frozen window.
    const batchProgress=connection && batch ? JSON.stringify([batch.id,batch.startedAt,batch.processed,batch.done,
      batch.results?.find(row=>row.status==='running')?.jobId,batch.current]) : null;
    return {account:scope?.accountId||'',documentId:scope?.documentId||'',now:dailyRetryClock(),
      age:hiddenSince===null?0:dailyRetryClock()-hiddenSince,quiet:dailyRetryClock()-lastInputAt,hidden:document.hidden,online:navigator.onLine,
      permitted:cor3AutomationAllowed()&&status?.allowed===true&&!!status.queue&&!sameRecoveryScope(scope,disabledRecoveryScope),
      busy:!!document.activeElement?.matches?.('textarea,input:not([type]),input[type=text],[contenteditable=true]') || !!globalThis.Cor3ControlDraftOpen?.(!!connection) || (windows.length>0&&!connection),emptyIce,terminal,partition,batchProgress,active:q.active,ticket:q.lease?.id||null,expired:q.lease?.expired===true,fault:q.blocked,
      queued:q.queued.some(owner=>jobStopPending ? !['initial-fetch','auto-update-markets','auto-send','auto-drone'].includes(owner) :
        ((!connection && !stalledRead) || !['initial-fetch','auto-update-markets'].includes(owner))),jobStopPending,
      batchBusy:!!status?.batch && !['complete','cancelled'].includes(status.batch.phase) && !(Number.isFinite(status.batch.finishedAt) && ['blocked','unconfirmed'].includes(status.batch.phase) && !q.active),equipmentChecks:client?.equipmentChecks?.()||0};
  }
  async function recoverySettingsAllow(scope,mayInterruptStalledJob){
    const keys=['pageAutoReloadEnabled','valuableSearchRunning','valuableSellerRunning','forceMaintenanceInProgress','dailyHackRunLock','autoJobsRunning'];
    const state=await Cor3CenterStore.get(keys);
    if(!sameRecoveryScope(scope,networkScope()))return false;
    if(state.pageAutoReloadEnabled===false){disabledRecoveryScope=scope;recoveryMonitor.reset();return false;}
    return !(state.valuableSearchRunning || state.valuableSellerRunning || state.forceMaintenanceInProgress ||
      (!mayInterruptStalledJob && state.autoJobsRunning) ||
      (state.dailyHackRunLock && Date.now()-state.dailyHackRunLock.startedAt<600000));
  }
  async function checkPageRecovery(){
    if(recoveryChecking||!recoveryMonitor||window.top!==window)return;
    if(!networkScope()||!cor3AutomationAllowed()){lastPageWait=null;recoveryMonitor.reset();return;}
    recoveryChecking=true;
    try {
      const client=globalThis.Cor3InPageControls;
      // Equipment reconciliation has its own in-flight guard and confirmation count.
      // Its read or acknowledgement can outlive this sample.
      if(client?.recheckEquipment)Promise.resolve().then(()=>client.recheckEquipment()).catch(()=>{});
      await recoverExpiredJobBatch();
      const first=recoveryObservation(),reason=recoveryMonitor(first);
      const wait=first.terminal?'terminal':first.emptyIce?'ice':first.partition?'partition':
        first.expired && first.fault==='lease-expired' && Cor3PageLifetime.readRecovery(first.active)==='roster-read'?'roster':null;
      const expiredRead=first.ticket && first.expired && first.fault==='lease-expired' && Cor3PageLifetime.readRecovery(first.active);
      const protectedTask=first.busy || first.queued || first.batchBusy || (first.active && (first.partition || !expiredRead));
      if(wait && first.online){
        const source=first.terminal||first.emptyIce||first.partition||first.ticket, previous=lastPageWait;
        const continuous=previous && previous.account===first.account && previous.documentId===first.documentId &&
          previous.source===source && first.now>=previous.at && first.now-previous.at<=95000;
        const since=continuous?previous.since:first.now;
        const held=(wait==='roster'||wait==='partition') && protectedTask;
        const prolonged=held && first.now-since>=180000;
        const recoveryDisabled=sameRecoveryScope(disabledRecoveryScope,{accountId:first.account,documentId:first.documentId});
        const code=wait+(recoveryDisabled?'-off':prolonged?'-held-long':held?'-held':'-observing');
        lastPageWait={account:first.account,documentId:first.documentId,at:first.now,since,source,
          code,warned:!!(continuous && previous.warned)};
        if(prolonged && !lastPageWait.warned && !recoveryDisabled){
          lastPageWait.warned=true;
          const message=wait==='partition'?'Data Partition 连接持续超时，已保留当前操作或排队任务':'远征名单读取持续超时，已保留当前操作或排队任务';
          globalThis.Cor3RuntimeLog?.log('page.wait.held',message,{reason:wait,owner:first.active},'warn');
        }
      }else lastPageWait=null;
      if(!reason)return;
      const scope={accountId:first.account,documentId:first.documentId};
      const key='cor3.relay.reload.'+scope.accountId;
      const readHistory=()=>JSON.parse(sessionStorage.getItem(key)||'[]');
      const readLast=()=>JSON.parse(sessionStorage.getItem(key+'.last')||'null');
      if(!Cor3PageLifetime.canReload(readHistory(),Date.now(),reason,readLast()))return;
      const mayInterruptStalledJob=reason==='terminal-connect'||reason==='ice-empty'||reason==='job-executor-stalled';
      if(!await recoverySettingsAllow(scope,mayInterruptStalledJob))return;
      await client.verifyPage(scope);
      // Permission verification can span the start of an activity or a preference change.
      if(!await recoverySettingsAllow(scope,mayInterruptStalledJob))return;
      const final=recoveryObservation();
      if(final.account!==first.account||final.documentId!==first.documentId||recoveryMonitor(final)!==reason)return;
      const history=readHistory();
      const refreshedAt=Date.now();
      if(!Cor3PageLifetime.canReload(history,refreshedAt,reason,readLast()))return;
      // Store the reason before navigation. The next document starts a new observation.
      sessionStorage.setItem(key,JSON.stringify([...history.filter(t=>t>refreshedAt-21600000).slice(-1),refreshedAt]));
      sessionStorage.setItem(key+'.last',JSON.stringify({reason,at:refreshedAt,documentId:scope.documentId}));
      recoveryMonitor.reset();
      window.location.reload();
    }catch{/* A missing proof or unreadable tab storage defers refresh. */}finally{recoveryChecking=false;}
  }
  setInterval(()=>void checkPageRecovery(),30000);
  const expeditionRules = globalThis.Cor3ExpeditionPriority;
  const expeditionLog = code => globalThis.Cor3ExpeditionDiagnostics?.log(code);
  // Balance observed on this page. Do not use another session's cached balance to authorize dispatch.
  let observedCredits;
  let mercCreditHold=null, mercConnectionRetry=null, lastMercConnectionProbe=null;
  const MERC_CONNECTION_RECHECK_MS=60000;
  let mercCheckAt=0, mercCheckScope=null, mercIntervalMs=1800000, mercProbePending=false;
  let mercClaim=null, mercClaimReadAt=0;
  function mercInterval(settings){
    const n=settings?.checkIntervalMinutes;
    return (Number.isInteger(n)&&n>=5&&n<=1440?n:30)*60000;
  }
  function rememberMercInterval(settings){
    mercIntervalMs=mercInterval(settings);
    mercCheckAt=Date.now()+mercIntervalMs;
  }
  function deferMercCredits(message){
    const at=Date.now();
    mercCheckAt=at+mercIntervalMs;
    mercCreditHold={...networkScope(),until:mercCheckAt};
    return Cor3CenterStore.set({expeditionLaunchError:{code:'insufficient_credits',error:message,timestamp:at,retryAt:mercCheckAt,retryAfter:Math.ceil(mercIntervalMs/1000),reason:'insufficient_credits'}});
  }
  function currentMercConnectionRetry(scope){
    return sameRecoveryScope(mercConnectionRetry?.scope,scope)?mercConnectionRetry:null;
  }
  function clearMercConnectionRetry(){
    mercConnectionRetry=null;
    lastMercConnectionProbe=null;
  }
  function deferMercConnectionRetry(data,attempted){
    if(attempted || data.confirmedNotSent!==true ||
        !['EXPEDITION_CONFIGURE_UNCONFIRMED','EXPEDITION_ENDPOINT_UNCONFIRMED','EXPEDITION_QUOTE_EXPIRED'].includes(data.error)) return;
    const scope=networkScope();
    if(!scope || currentMercConnectionRetry(scope)) return;
    const earlyAt=Date.now()+MERC_CONNECTION_RECHECK_MS;
    // A responsive list with a repeatedly failing connection/configure step still gets only one early probe per normal interval.
    const intervalAt=sameRecoveryScope(lastMercConnectionProbe?.scope,scope)?lastMercConnectionProbe.at+mercIntervalMs:0;
    mercConnectionRetry={scope,dueAt:Math.max(earlyAt,intervalAt),requestedAt:null};
  }
  function confirmMercConnectionRead(scope,authoritative,at){
    const retry=currentMercConnectionRetry(scope);
    if(authoritative && retry?.requestedAt!=null && at>=retry.requestedAt) mercConnectionRetry=null;
  }
  async function checkMercDeadline(){
    const scope=networkScope();
    if(!scope||!cor3AutomationAllowed()||mercProbePending)return;
    const scopeKey=scope.accountId+'|'+scope.documentId;
    const now=Date.now();
    const connectionRetry=currentMercConnectionRetry(scope);
    if(mercCheckScope===scopeKey&&now<mercCheckAt&&(!mercClaimReadAt||now<mercClaimReadAt)&&
        (!connectionRetry||now<connectionRetry.dueAt))return;
    const newDocument=mercCheckScope!==scopeKey;
    mercProbePending=true;
    try {
      const state=await Cor3CenterStore.get(['autoSendMerc','expeditionLaunchError','expeditionsDataUpdatedAt','expeditionContainerAttempt']);
      if(!cor3AutomationAllowed()||networkScope()?.documentId!==scope.documentId||networkScope()?.accountId!==scope.accountId)return;
      const now=Date.now();
      mercCheckScope=scopeKey;
      rememberMercInterval(state.autoSendMerc);
      if(!state.autoSendMerc?.enabled){
        mercClaimReadAt=0;
        clearMercConnectionRetry();
        if(state.autoSendMerc?.decideWhenManual===true&&state.autoSendMerc.autoDecide!==false){
          mercCheckAt=now+60000;
          const q=network().snapshot();
          if(!q.active&&!q.queued.length&&!timedActivityRunning()&&
             (newDocument||!(now>=state.expeditionsDataUpdatedAt&&now-state.expeditionsDataUpdatedAt<60000)))
            window.postMessage({type:'COR3_REQUEST_EXPEDITIONS',requireSnapshot:true},location.origin);
        }
        return;
      }
      const retryAt=state.expeditionLaunchError?.retryAt;
      if(mercClaimReadAt&&now>=mercClaimReadAt){
        const q=network().snapshot();
        if(q.active||q.queued.length||timedActivityRunning()){mercClaimReadAt=now+60000;return;}
        mercClaimReadAt=0;
        window.postMessage({type:'COR3_REQUEST_EXPEDITIONS',requireSnapshot:true},location.origin);
        return;
      }
      const retry=currentMercConnectionRetry(scope);
      if(Number.isFinite(retryAt)&&retryAt>now){
        mercCheckAt=retryAt;
        if(retry) retry.dueAt=Math.max(retry.dueAt,retryAt);
        return;
      }
      if(retry){
        if(now<retry.dueAt)return;
        const q=network().snapshot();
        if(q.active||q.queued.length||timedActivityRunning()){
          retry.dueAt=now+MERC_CONNECTION_RECHECK_MS;
          return;
        }
        retry.requestedAt=now;
        retry.dueAt=now+mercIntervalMs;
        lastMercConnectionProbe={scope,at:now};
        window.postMessage({type:'COR3_REQUEST_EXPEDITIONS',requireSnapshot:true},location.origin);
        return;
      }
      if(!Number.isFinite(retryAt)&&!state.expeditionContainerAttempt&&
          (newDocument||now-state.expeditionsDataUpdatedAt<mercIntervalMs))return;
      const q=network().snapshot();
      if(q.active||q.queued.length||timedActivityRunning()){mercCheckAt=now+60000;return;}
      // This request only fetches the current list. Its receiver applies the saved dispatch policy.
      window.postMessage({type:'COR3_REQUEST_EXPEDITIONS',requireSnapshot:!!state.expeditionContainerAttempt},location.origin);
    }catch{mercCheckAt=Date.now()+60000;}finally{mercProbePending=false;}
  }
  setInterval(()=>void checkMercDeadline(),60000);
  function reconsiderAfterCreditIncrease() {
    if (autoSendInProgress || !cor3AutomationAllowed()) return;
    Cor3CenterStore.get(["autoSendMerc", "expeditionsData"], data => {
      const merc = data.autoSendMerc;
      if (merc?.enabled && (merc.pauseBelowCredits === true || merc.smartBudgetEnabled === true)) checkAutoSendOnExpeditionData(data.expeditionsData);
    });
  }
  function creditFloorBlocks(rules) {
    const budget = expeditionRules.mercLaunchBudget(rules, observedCredits);
    if (!budget?.reason) return false;
    expeditionLog(budget.reason);
    return true;
  }
  const lifecycleScheduler = globalThis.Cor3ObservableScheduler;
  const solverPreferenceRevision = {decrypt:0,ice:0,simple:0};
  function dailyEpoch() { return lifecycleScheduler.capture('daily'); }
  function dailyValid(epoch) { return lifecycleScheduler.valid('daily', epoch); }
  function dailyLater(fn, ms) { const epoch = dailyEpoch(); return setTimeout(() => { if (dailyValid(epoch)) fn(); }, ms); }
  var __defProp = Object.defineProperty;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __esm = (fn, res) => function __init() {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  };
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // src/content/auto-send.js
  var auto_send_exports = {};
  __export(auto_send_exports, {
    MAX_MERC_RETRIES: () => MAX_MERC_RETRIES,
    _autoSendMercRetryCount: () => _autoSendMercRetryCount,
    _initialFetchDone: () => _initialFetchDone,
    autoSendDeferredWaiting: () => autoSendDeferredWaiting,
    autoSendExpeditionBlocked: () => autoSendExpeditionBlocked,
    autoSendExpeditionId: () => autoSendExpeditionId,
    autoSendInProgress: () => autoSendInProgress,
    checkAutoSendOnExpeditionData: () => checkAutoSendOnExpeditionData,
    initialMercsReady: () => initialMercsReady,
    isTransientBusyMessage: () => isTransientBusyMessage,
    onExpeditionCollected: () => onExpeditionCollected,
    proceedWithMerc: () => proceedWithMerc,
    setAutoSendDeferredWaiting: () => setAutoSendDeferredWaiting,
    setAutoSendExpeditionBlocked: () => setAutoSendExpeditionBlocked,
    setAutoSendExpeditionId: () => setAutoSendExpeditionId,
    setAutoSendInProgress: () => setAutoSendInProgress,
    setAutoSendMercRetryCount: () => setAutoSendMercRetryCount,
    setInitialFetchDone: () => setInitialFetchDone,
    setInitialMercsReady: () => setInitialMercsReady
  });
  function isTransientBusyMessage(msg) {
    const m = String(msg || "").toLowerCase();
    const keys = [
      "already",
      "in progress",
      "in-progress",
      "processing",
      "busy",
      "operation",
      "pending",
      "cooldown",
      "\u6B63\u5728",
      "\u5DF2\u5728",
      "\u64CD\u4F5C\u4E2D",
      "\u8FDB\u884C\u4E2D",
      "\u5904\u7406\u4E2D",
      "\u51B7\u5374"
    ];
    return keys.some((k) => m.indexOf(k) !== -1);
  }
  function currentMercClaim(claim, phase) {
    return !!claim && mercClaim === claim && claim.task.valid() && claim.phase === phase;
  }
  function finishMercClaim(claim, retryRead = false) {
    if (mercClaim !== claim) return;
    if (retryRead) mercClaimReadAt = Date.now() + 60000;
    claim.task.finish();
  }
  function waitForMercMail(claim) {
    if (!currentMercClaim(claim, 'payment')) return;
    claim.phase = 'mail';
    window.postMessage({type:'COR3_CHECK_MAIL', source:'EXPEDITION', sourceId:claim.id}, location.origin);
  }
  async function clearMercPayment(id) {
    const scope = networkScope();
    const state = await Cor3CenterStore.get('expeditionContainerAttempt');
    if (sameRecoveryScope(scope, networkScope()) && state.expeditionContainerAttempt === id)
      await Cor3CenterStore.remove('expeditionContainerAttempt');
  }
  async function openMercReward(claim) {
    try {
      const {autoSendMerc, expeditionContainerAttempt} = await Cor3CenterStore.get(['autoSendMerc','expeditionContainerAttempt']);
      if (!currentMercClaim(claim, 'waiting')) return;
      if (!autoSendMerc?.enabled || autoSendMerc.autoClaim === false || timedActivityRunning() || expeditionContainerAttempt) {
        finishMercClaim(claim, timedActivityRunning());
        return;
      }
      // Write the hold before a possibly chargeable operation. A new document must reconcile the outcome, too.
      await Cor3CenterStore.set({expeditionContainerAttempt:claim.id});
      const {autoSendMerc:latest} = await Cor3CenterStore.get('autoSendMerc');
      if (!currentMercClaim(claim, 'waiting')) {
        if (sameRecoveryScope(claim.scope, networkScope())) await clearMercPayment(claim.id);
        return;
      }
      if (!latest?.enabled || latest.autoClaim === false || timedActivityRunning()) {
        await clearMercPayment(claim.id);
        finishMercClaim(claim, timedActivityRunning());
        return;
      }
      claim.phase = 'payment';
      window.postMessage({type:'COR3_OPEN_CONTAINER', expeditionId:claim.id, claimTicket:claim.task.id}, location.origin);
    } catch {
      if (currentMercClaim(claim, 'waiting')) {
        await clearMercPayment(claim.id).catch(()=>{});
        finishMercClaim(claim, true);
      }
    }
  }
  function beginMercClaim(expedition, task) {
    const claim = {id:expedition.id, task, scope:networkScope(), phase:expedition.containerOpenedAt ? 'payment' : 'waiting'};
    mercClaim = claim;
    autoSendInProgress = true;
    autoSendExpeditionId = claim.id;
    const deadline = setTimeout(() => {
      if (!claim.task.valid() || mercClaim !== claim) return;
      expeditionLog(claim.phase === 'mail' ? 'mercenary-mail-unconfirmed' : 'mercenary-payment-unconfirmed');
      finishMercClaim(claim, true);
    }, 45000);
    task.onRelease(() => {
      clearTimeout(deadline);
      if (mercClaim !== claim) return;
      mercClaim = null;
      autoSendInProgress = false;
      autoSendExpeditionId = null;
    });
    expeditionLog('mercenary-claim');
    if (expedition.containerOpenedAt) waitForMercMail(claim);
    else setTimeout(() => void openMercReward(claim), 10000 + Math.floor(Math.random() * 500));
  }
  async function onExpeditionCollected(collectedId) {
    const claim = mercClaim;
    const scope = networkScope();
    if (!cor3AutomationAllowed() || !scope || !collectedId || _collectedExpeditionIds.has(collectedId)) return;
    const matching = claim?.id === collectedId && (currentMercClaim(claim, 'mail') || currentMercClaim(claim, 'payment'));
    if (matching) claim.phase = 'collected';
    try {
      const {expeditionsData, expeditionContainerAttempt} = await Cor3CenterStore.get(['expeditionsData','expeditionContainerAttempt']);
      if (!sameRecoveryScope(scope, networkScope()) || _collectedExpeditionIds.has(collectedId)) return;
      if (!matching && expeditionContainerAttempt !== collectedId && !expeditionsData?.some(exp => exp?.id === collectedId && exp.containerOpenedAt)) return;
      _collectedExpeditionIds.add(collectedId);
      if (_collectedExpeditionIds.size > 100) _collectedExpeditionIds.delete(_collectedExpeditionIds.values().next().value);
      const remaining = (expeditionsData || []).filter(expedition => expedition?.id !== collectedId);
      await Cor3CenterStore.set({expeditionsData:remaining, expeditionsDataUpdatedAt:Date.now()});
      if (!sameRecoveryScope(scope, networkScope())) return;
      await clearMercPayment(collectedId);
      mercClaimReadAt = 0;
      if (matching) finishMercClaim(claim);
      if (sameRecoveryScope(scope, networkScope())) checkAutoSendOnExpeditionData(remaining);
    } catch {
      // A confirmed reward stays collected even if its local reconciliation failed.
      if (sameRecoveryScope(scope, networkScope()) && _collectedExpeditionIds.has(collectedId))
        mercClaimReadAt = Date.now() + 60000;
      if (matching) finishMercClaim(claim, true);
    }
  }
  async function observeMercExpeditions(expeditions, authoritative, partial, at) {
    const scope = networkScope();
    if (!cor3AutomationAllowed() || !scope || !Array.isArray(expeditions)) return;
    const claim = mercClaim;
    if (currentMercClaim(claim, 'payment') && expeditions.some(exp => exp?.id === claim.id && exp.containerOpenedAt)) waitForMercMail(claim);
    try {
      if (partial) {
        const {expeditionsData} = await Cor3CenterStore.get('expeditionsData');
        if (!sameRecoveryScope(scope, networkScope())) return;
        const merged = new Map((expeditionsData || []).filter(row=>row?.id).map(row=>[row.id,row]));
        for (const row of expeditions) if (row?.id) merged.set(row.id,{...merged.get(row.id),...row});
        expeditions = [...merged.values()];
        if (!expeditions.length) return;
      }
      await Cor3CenterStore.set({expeditionsData:expeditions, expeditionsDataUpdatedAt:at});
      if (!sameRecoveryScope(scope, networkScope())) return;
      if (authoritative && !partial) {
        const {expeditionContainerAttempt} = await Cor3CenterStore.get('expeditionContainerAttempt');
        if (!sameRecoveryScope(scope, networkScope())) return;
        if (expeditionContainerAttempt && mercClaim?.id !== expeditionContainerAttempt) {
          const attempted = expeditions.find(exp => exp?.id === expeditionContainerAttempt);
          if (_collectedExpeditionIds.has(expeditionContainerAttempt) || !attempted || mercExpeditionStatus(attempted) === 'closed')
            await clearMercPayment(expeditionContainerAttempt);
        }
      }
      if (sameRecoveryScope(scope, networkScope())) {
        if (authoritative && !partial) {
          confirmMercConnectionRead(scope,true,at);
          confirmMercLaunchFromExpeditions(expeditions,at);
        }
        checkAutoSendOnExpeditionData(expeditions);
      }
    } catch {
      expeditionLog('mercenary-read-unconfirmed');
    }
  }
  function mercExpeditionStatus(entry) {
    const status = typeof entry?.status === 'string' ? entry.status.trim().toUpperCase().replace(/[ -]+/g, '_') : '';
    switch (status) {
      case 'EVENT': return 'occupied';
      case 'FAILED': case 'FAILURE': case 'EXPIRED': case 'DEATH': case 'DEAD': case 'LOST':
      case 'ABANDONED': case 'CANCELED': case 'CANCELLED': case 'ARCHIVED':
        return 'closed';
      case 'COMPLETED': case 'COMPLETE': case 'FINISHED': case 'SUCCESS': case 'FULL_SUCCESS':
      case 'SUCCEEDED': case 'PARTIAL_SUCCESS': case 'PARTIALLY_SUCCESSFUL':
        return 'ready';
      default:
        return 'occupied';
    }
  }
  function verifyEmptyMercSlot(task,merc) {
    let settled=false;
    function close(){
      settled=true;
      window.removeEventListener('message',receive);
      clearTimeout(timer);
    }
    function finish(empty){
      if(settled)return;
      close();
      if(!task.valid()||!autoSendInProgress)return;
      if(empty&&cor3AutomationAllowed()&&!timedActivityRunning()){
        requestCoreMercQuotes(task,merc);
        return;
      }
      mercClaimReadAt=Date.now()+60000;
      expeditionLog('mercenary-read-unconfirmed');
      finishMercQuoteRound(task);
    }
    function receive(event){
      if(event.origin!==location.origin||event.source!==window||event.data?.type!=='COR3_WS_EXPEDITIONS')return;
      const {expeditions,authoritative,partial}=event.data;
      if(!Array.isArray(expeditions))return;
      if(expeditions.some(entry=>mercExpeditionStatus(entry)!=='closed'&&!_collectedExpeditionIds.has(entry?.id))){
        close();
        if(task.valid()&&autoSendInProgress)finishMercQuoteRound(task);
        return;
      }
      if(authoritative===true&&partial===false)finish(true);
    }
    const timer=setTimeout(()=>finish(false),10000);
    window.addEventListener('message',receive);
    task.onRelease(()=>{
      close();
      if(mercLaunchTask===task)mercLaunchTask=null;
    });
    window.postMessage({type:'COR3_REQUEST_EXPEDITIONS',requireSnapshot:true},location.origin);
  }
  function setInitialFetchDone(v) {
    _initialFetchDone = v;
  }
  function setAutoSendInProgress(v) {
    autoSendInProgress = v;
  }
  function setAutoSendExpeditionId(v) {
    autoSendExpeditionId = v;
  }
  function setInitialMercsReady(v) {
    initialMercsReady = v;
  }
  function setAutoSendDeferredWaiting(v) {
    autoSendDeferredWaiting = v;
  }
  function setAutoSendExpeditionBlocked(v) {
    autoSendExpeditionBlocked = v;
  }
  function setAutoSendMercRetryCount(v) {
    _autoSendMercRetryCount = v;
  }
  function checkAutoSendOnExpeditionData(expeditions) {
    if(!cor3AutomationAllowed()||!Array.isArray(expeditions)||autoSendInProgress)return;
    _automationEnqueue("auto-send",task=>{
      Cor3CenterStore.get(["autoSendMerc","expeditionsData","expeditionLaunchError"],data=>{
        if(!task.valid())return;
        const scope=networkScope(),held=mercCreditHold && scope?.documentId===mercCreditHold.documentId && scope?.accountId===mercCreditHold.accountId && mercCreditHold.until>Date.now();
        if(!data.autoSendMerc?.enabled||!Array.isArray(data.expeditionsData)){task.finish();return;}
        checkAutoSendExclusive(data.expeditionsData,task,held||data.expeditionLaunchError?.retryAt>Date.now()||
          !!currentMercConnectionRetry(scope));
      });
    });
  }
  function checkAutoSendExclusive(expeditions,task,spendingHeld=false) {
    if (!cor3AutomationAllowed()) return;
    if (!expeditions || !Array.isArray(expeditions) || autoSendInProgress) { _automationFinish("auto-send",task.id);return; }
    if (!_initialFetchDone) {
      console.log("[COR3 Helper] Auto-send: deferred \u2014 initial data fetch still in progress");
      _automationFinish("auto-send",task.id);return;
    }
    // An unfamiliar state in the active list still holds the single expedition slot.
    const occupiedExpeditions = expeditions.filter(entry => mercExpeditionStatus(entry) !== 'closed' && !_collectedExpeditionIds.has(entry?.id));
    if (autoSendExpeditionBlocked) {
      const hasActive = occupiedExpeditions.some(entry => mercExpeditionStatus(entry) === 'occupied');
      if (hasActive) {
        console.log("[COR3 Helper] Auto-send: still blocked \u2014 active expedition in progress");
        _automationFinish("auto-send",task.id);return;
      }
      console.log("[COR3 Helper] Auto-send: active expedition finished \u2014 unblocking");
      autoSendExpeditionBlocked = false;
      Cor3CenterStore.remove("autoSendExpeditionBlocked");
    }
    Cor3CenterStore.get(["autoSendMerc", "expeditionContainerAttempt"], (settings) => {
      if(!task.valid())return;
      try {
      const merc = settings.autoSendMerc || {};
      if (!cor3AutomationAllowed() || !merc.enabled) return;
      const hasActiveExpeditions = occupiedExpeditions.length > 0;
      if (!hasActiveExpeditions) {
        if (spendingHeld || settings.expeditionContainerAttempt || creditFloorBlocks(merc)) return;
        if (!initialMercsReady) {
          let onInitialMercsDone = function(evt) {
            if (evt.data && evt.data.type === "COR3_USOL_MERCS_DONE") {
              window.removeEventListener("message", onInitialMercsDone);
              clearTimeout(deferTimeout);
              autoSendDeferredWaiting = false;
              console.log("[COR3 Helper] Auto-send: Initial mercs now ready \u2014 re-checking expeditions");
              initialMercsReady = true;
              Cor3CenterStore.get("expeditionsData", (result) => {
                if (result.expeditionsData) {
                  checkAutoSendOnExpeditionData(result.expeditionsData);
                }
              });
            }
          };
          if (autoSendDeferredWaiting) {
            console.log("[COR3 Helper] Auto-send: Already waiting for initial mercs \u2014 skipping duplicate deferral");
            return;
          }
          autoSendDeferredWaiting = true;
          console.log("[COR3 Helper] Auto-send: No active expeditions but initial mercs not ready \u2014 deferring");
          window.addEventListener("message", onInitialMercsDone);
          var deferTimeout = setTimeout(() => {
            window.removeEventListener("message", onInitialMercsDone);
            autoSendDeferredWaiting = false;
            initialMercsReady = true;
            console.log("[COR3 Helper] Auto-send: Deferred merc wait timed out \u2014 proceeding");
            Cor3CenterStore.get("expeditionsData", (result) => {
              if (result.expeditionsData) {
                checkAutoSendOnExpeditionData(result.expeditionsData);
              }
            });
          }, 6e4);
          return;
        }
        console.log("[COR3 Helper] Auto-send: No active expeditions, refreshing mercs (CORE + USOL) before launch");
        autoSendInProgress = true;
        mercLaunchTask = task;
        task.onRelease(() => {
          if (mercLaunchTask === task) mercLaunchTask = null;
        });
        if (!getAutomationActive()) setAutomationActive({ type: "auto-send", startedAt: Date.now() });
        _broadcastQueueStatus();
        autoSendExpeditionId = null;
        var mercDelay = 2500 + Math.floor(Math.random() * 1e3);
        setTimeout(() => {
          if (!task.valid() || !autoSendInProgress) {
            console.log("[COR3 Helper] Auto-send: merc refresh skipped (no longer active or another automation took over)");
            return;
          }
          verifyEmptyMercSlot(task,merc);
        }, mercDelay);
        return;
      }
      if (merc.autoClaim === false) return;
      for (const exp of occupiedExpeditions) {
        if (mercExpeditionStatus(exp) !== 'ready' || typeof exp.id !== 'string' || !exp.id) continue;
        if (_collectedExpeditionIds.has(exp.id)) continue;
        if (!exp.containerOpenedAt && (spendingHeld || settings.expeditionContainerAttempt)) continue;
        beginMercClaim(exp, task);
        return;
      }
      } finally { if(!autoSendInProgress)_automationFinish("auto-send",task.id); }
    });
  }
  function currentMercDispatch(ticket) {
    return !!ticket?.id && ticket.type === 'auto-send' && getAutomationActive()?.id === ticket.id &&
      autoSendInProgress && !mercClaim && cor3AutomationAllowed();
  }
  let mercLaunchTask=null, mercLaunchAttempt=null, mercLaunchAttemptSerial=0;
  function postMercAutoLaunch(ticket,config,settings) {
    if(!currentMercDispatch(ticket))return;
    const id=ticket.id+':'+(++mercLaunchAttemptSerial);
    mercLaunchAttempt={id,ticketId:ticket.id,config,settings:JSON.stringify(settings),attemptedAt:null,uncertain:false};
    window.postMessage({type:'COR3_LAUNCH_EXPEDITION',config,mercDispatchId:id},location.origin);
  }
  function cancelMercAutoLaunch(settings) {
    const attempt=mercLaunchAttempt;
    if(!attempt||attempt.attemptedAt!=null||attempt.settings===JSON.stringify(settings))return;
    window.postMessage({type:'COR3_CANCEL_AUTO_MERC_LAUNCH',mercDispatchId:attempt.id},location.origin);
  }
  function matchesMercLaunch(event,ticket) {
    const attempt=mercLaunchAttempt;
    if(event.origin!==location.origin||!attempt||!currentMercDispatch(ticket)||attempt.ticketId!==ticket.id)return false;
    const data=event.data;
    if(data.mercDispatchId!=null)return data.mercDispatchId===attempt.id;
    if(typeof data.requestId==='string'&&data.requestId.startsWith('relay-merc-'))return data.requestId==='relay-merc-'+attempt.id;
    if(attempt.attemptedAt==null)return false;
    if(attempt.uncertain)return mercLaunchMatchesObservation(attempt.config,data.data);
    const receipt=data.data;
    const mercenaryId=data.mercenaryId??receipt?.mercenaryId??receipt?.mercenary?.id;
    return (mercenaryId==null||mercenaryId===attempt.config.mercenaryId)&&
      (receipt?.marketId==null||receipt.marketId===attempt.config.marketId);
  }
  function mercLaunchMatchesObservation(config,entry) {
    if(entry?.mercenaryId!=null&&entry.mercenary?.id!=null&&entry.mercenaryId!==entry.mercenary.id)return false;
    if(entry?.goalConfigId!=null){
      if(entry.goalId!=null&&entry.goalId!==entry.goalConfigId)return false;
      entry={...entry,goalId:entry.goalConfigId};
    }
    const mercenaryId=entry?.mercenaryId??entry?.mercenary?.id;
    if(typeof entry?.id!=='string'||!entry.id||typeof entry.status!=='string'||!entry.status||
        mercenaryId!==config.mercenaryId)return false;
    const destination=['locationConfigId','zoneConfigId','goalId'];
    if((entry.marketId!==undefined&&entry.marketId!==config.marketId)||
        destination.some(key=>entry[key]!==undefined&&entry[key]!==config[key]))return false;
    return (typeof entry.marketId==='string'&&entry.marketId===config.marketId)||
      destination.every(key=>typeof config[key]==='string'&&entry[key]===config[key]);
  }
  // A silent socket can leave the launch lease waiting indefinitely. Use
  // the existing ticket to read active expeditions, never to launch again.
  function recheckMercLaunch(attempt) {
    if(!attempt||attempt.checking||attempt.attemptedAt==null)return;
    const scope=networkScope();
    if(!scope)return;
    attempt.checking=true;
    const delays=[5000,15000,45000,120000];
    const next=index=>{
      if(index>=delays.length)return;
      setTimeout(()=>{
        const ticket=getAutomationActive();
        if(mercLaunchAttempt!==attempt||!sameRecoveryScope(scope,networkScope())||
           !currentMercDispatch(ticket)||ticket.id!==attempt.ticketId)return;
        if(!timedActivityRunning())window.postMessage({type:'COR3_REQUEST_EXPEDITIONS',requireSnapshot:true},location.origin);
        next(index+1);
      },delays[index]);
    };
    next(0);
  }
  function holdUnconfirmedMercLaunch(result) {
    const attempt=mercLaunchAttempt;
    if(attempt?.attemptedAt==null||result.error!=='EXPEDITION_LAUNCH_UNCONFIRMED'||result.confirmedNotSent===true)return false;
    if(!attempt.uncertain){
      attempt.uncertain=true;
      recheckMercLaunch(attempt);
      if(mercLaunchTask?.id===attempt.ticketId)mercLaunchTask.fail('mercenary-launch-unconfirmed');
      expeditionLog('mercenary-launch-unconfirmed');
    }
    return true;
  }
  function finishConfirmedMercLaunch(ticket,fromSnapshot=false) {
    mercLaunchAttempt=null;
    clearMercConnectionRetry();
    expeditionLog(fromSnapshot?'mercenary-launch-reconciled':'mercenary-launched');
    setAutoSendInProgress(false);
    _automationFinish('auto-send',ticket.id);
    setAutoSendMercRetryCount(0);
    Cor3CenterStore.remove('mercWarning');
  }
  function confirmMercLaunchFromExpeditions(expeditions,at) {
    const attempt=mercLaunchAttempt,ticket=getAutomationActive();
    if(attempt?.attemptedAt==null||!Number.isFinite(at)||at<attempt.attemptedAt||!currentMercDispatch(ticket)||attempt.ticketId!==ticket.id)return;
    if(expeditions.some(entry=>['PREPARING','IN_PROGRESS','RUNNING'].includes(entry?.status)&&mercLaunchMatchesObservation(attempt.config,entry)))
      finishConfirmedMercLaunch(ticket,true);
  }
  async function retryMercEliteRejection(ticket,attempt) {
    const launch=attempt.config;
    const configKey=launch.marketId==='019e4065-6ae8-760d-8724-58ab4f2cf7d7'?'usolExpeditionConfigData':'expeditionConfigData';
    const allowsFallback=rules=>rules?.enabled&&JSON.stringify(rules)===attempt.settings&&
      !expeditionRules.hasDispatchConstraints(rules);
    try {
      const state=await Cor3CenterStore.get(['autoSendMerc',configKey]);
      if(!currentMercDispatch(ticket)||!allowsFallback(state.autoSendMerc))return;
      const locations=state[configKey]?.locations;
      if(!Array.isArray(locations))return;
      const defaults=['Skylift Remains','Koute Mining and Reprocessing Outpost'];
      const loc=locations.find(row=>defaults.includes(row?.name))??locations[0];
      const zone=loc?.zones?.[0],goal=zone?.goals?.[0];
      if(![loc?.id,zone?.id,goal?.id].every(id=>typeof id==='string'&&id.length)||loc.id===launch.locationConfigId)return;
      const retryConfig={...launch,locationConfigId:loc.id,zoneConfigId:zone.id,goalId:goal.id};
      await new Promise(resolve=>setTimeout(resolve,2000+Math.floor(Math.random()*1000)));
      const {autoSendMerc}=await Cor3CenterStore.get('autoSendMerc');
      if(!currentMercDispatch(ticket)||!allowsFallback(autoSendMerc)||timedActivityRunning())return;
      Cor3CenterStore.set({lastExpeditionLaunchData:retryConfig}).catch(()=>{});
      postMercAutoLaunch(ticket,retryConfig,autoSendMerc);
    } catch {
      // The preceding launch was explicitly refused. An unavailable fallback needs no endpoint hold.
    } finally {
      if(currentMercDispatch(ticket)&&!mercLaunchAttempt){
        expeditionLog('mercenary-launch-error');
        finishMercQuoteRound(ticket);
      }
    }
  }
  let mercQuoteRound = null, mercQuoteRoundSerial = 0;
  function mercQuotePolicy(rules) {
    const locationConfigId = typeof rules?.locationConfigId === 'string' ? rules.locationConfigId.trim() || null : null;
    return rules?.autoInsurance===true?{locationConfigId,hasInsurance:false,autoInsurance:true}:
      {locationConfigId,hasInsurance:!!rules?.hasInsurance};
  }
  function sameMercQuotePolicy(left,right) {
    return left.locationConfigId===right.locationConfigId && left.hasInsurance===right.hasInsurance && !!left.autoInsurance===!!right.autoInsurance;
  }
  function requestCoreMercQuotes(ticket,rules) {
    clearMercQuoteRound();
    const mercQuote = {roundId:ticket.id+':'+(++mercQuoteRoundSerial),...mercQuotePolicy(rules)};
    mercQuoteRound = {ticketId:ticket.id,mercQuote,core:null,stage:'core',timeout:null};
    const captured=mercQuoteRound;
    captured.timeout=setTimeout(()=>{
      if(mercQuoteRound!==captured||!currentMercDispatch(ticket))return;
      expeditionLog('mercenary-read-unconfirmed');
      finishMercQuoteRound(ticket);
    },60000);
    window.postMessage({type:'COR3_REQUEST_MERCENARIES',mercDispatchTicket:ticket.id,mercQuote},location.origin);
  }
  function clearMercQuoteRound() {
    if (mercQuoteRound?.timeout!=null) clearTimeout(mercQuoteRound.timeout);
    mercQuoteRound = null;
  }
  function finishMercQuoteRound(ticket) {
    clearMercQuoteRound();
    setAutoSendInProgress(false);
    _automationFinish('auto-send',ticket.id);
  }
  function refreshMercQuoteRound(ticket) {
    finishMercQuoteRound(ticket);
    Cor3CenterStore.get('expeditionsData',data=>checkAutoSendOnExpeditionData(data.expeditionsData));
  }
  function validMercQuoteBatch(batch,policy) {
    if (!Array.isArray(batch?.rows)) return false;
    const config = batch.selection;
    if (config===null) return batch.rows.length===0;
    return !!config && ['marketId','locationConfigId','zoneConfigId','goalId'].every(key=>typeof config[key]==='string'&&config[key].length>0) &&
      config.hasInsurance===policy.hasInsurance && (!policy.locationConfigId || config.locationConfigId===policy.locationConfigId);
  }
  function receiveMercQuoteBatch(event,market) {
    const round = mercQuoteRound, ticket = getAutomationActive();
    const result = event.data;
    if (event.origin!==location.origin || !round || round.stage!==market || !currentMercDispatch(ticket) ||
        round.ticketId!==ticket.id || result.mercDispatchTicket!==ticket.id || result.mercQuoteRoundId!==round.mercQuote.roundId) return;
    const terminalUsolFailure=market==='usol' && ['partial','unavailable'].includes(result.status);
    if (result.status==='ok' ? !validMercQuoteBatch(result.quoteBatch,round.mercQuote) : !terminalUsolFailure) {
      expeditionLog('mercenary-read-unconfirmed');finishMercQuoteRound(ticket);return;
    }
    if (market==='core') {
      clearTimeout(round.timeout);
      round.core=result.quoteBatch;
      round.stage='usol';
      round.timeout=setTimeout(()=>{
        if (mercQuoteRound!==round || !currentMercDispatch(ticket)) return;
        expeditionLog('mercenary-read-unconfirmed');finishMercQuoteRound(ticket);
      },60000);
      setTimeout(()=>{
        if (mercQuoteRound===round && currentMercDispatch(ticket))
          window.postMessage({type:'COR3_REQUEST_USOL_MERCENARIES',mercDispatchTicket:ticket.id,mercQuote:round.mercQuote},location.origin);
      },500);
      return;
    }
    clearTimeout(round.timeout);
    round.timeout=null;
    round.stage='ranking';
    const usol=result.status==='ok'?result.quoteBatch:null;
    Cor3CenterStore.get('autoSendMerc',settings=>{
      if (mercQuoteRound!==round || !currentMercDispatch(ticket)) return;
      const rules=settings.autoSendMerc;
      if (!rules?.enabled || creditFloorBlocks(rules)) {finishMercQuoteRound(ticket);return;}
      if (!sameMercQuotePolicy(mercQuotePolicy(rules),round.mercQuote)) {refreshMercQuoteRound(ticket);return;}
      const candidates=[], quotes=Object.create(null), selections=new Map();
      for (const [pool,batch] of [['core',round.core],['usol',usol]]) {
        if (!batch?.selection) continue;
        for (const row of batch.rows) {
          const {merc,quote}=row||{};
          if (typeof merc?.id!=='string'||!merc.id||merc.status!=='AVAILABLE'||!quote||typeof quote!=='object'||Array.isArray(quote)) continue;
          const quoteKey=pool+':'+merc.id;
          if (selections.has(quoteKey)) continue;
          candidates.push({...merc,_market:pool,_quoteKey:quoteKey});
          quotes[quoteKey]=quote;
          selections.set(quoteKey,batch.selection);
        }
      }
      const choice=expeditionRules.selectMercenary(candidates,quotes,rules,observedCredits);
      if (choice.warning) expeditionLog('mercenary-fallback');
      if (!choice.merc) {
        expeditionLog('no-mercenary');
        Cor3CenterStore.set({mercWarning:{code:'merc-no-quoted-candidate'}});
        setAutoSendMercRetryCount(0);
        finishMercQuoteRound(ticket);
        return;
      }
      if (choice.warning) Cor3CenterStore.set({mercWarning:{code:'merc-pinned-unavailable'}});
      else Cor3CenterStore.remove('mercWarning');
      clearMercQuoteRound();
      proceedWithMerc(choice.merc,settings,selections.get(choice.merc._quoteKey),choice.quotedTotal,quotes[choice.merc._quoteKey],choice.method);
    });
  }
  function proceedWithMerc(merc, settings, selection, quotedTotal, quote, method) {
    const ticket = getAutomationActive();
    if (!currentMercDispatch(ticket)) return;
    if (!selection || !settings.autoSendMerc?.enabled || creditFloorBlocks(settings.autoSendMerc)) {
      finishMercQuoteRound(ticket);
      return;
    }
    const chosenBudget = expeditionRules.mercLaunchBudget(settings.autoSendMerc, observedCredits);
    const launchConfig = {
      mercenaryId: merc.id,
      marketId: selection.marketId,
      locationConfigId: selection.locationConfigId,
      zoneConfigId: selection.zoneConfigId,
      goalId: selection.goalId,
      hasInsurance: selection.hasInsurance,
      ...(settings.autoSendMerc.applyMercCostLimiter?{maxTotalCost:Number(settings.autoSendMerc.maxMercCost)}:{})
    };
    const autoCover=settings.autoSendMerc.autoInsurance===true;
    const valueGoal=settings.autoSendMerc.goal==='value';
    if(autoCover||valueGoal){
      const knownCredits=Number.isSafeInteger(observedCredits)&&observedCredits>=0;
      if(valueGoal){
        const expected=globalThis.Cor3MercenaryValue?.metrics(quote);
        if(!expected||expected.failure===100){finishMercQuoteRound(ticket);return;}
        launchConfig.valuePlan={method:method||'manual',failure:expected.failure,risk:expected.risk,seconds:expected.seconds};
      }
      if(autoCover){
        const plan=globalThis.Cor3MercenaryValue?.baseline(quote);
        if(!plan||selection.hasInsurance){finishMercQuoteRound(ticket);return;}
        launchConfig.insurancePlan={...plan,eligible:plan.eligible&&knownCredits};
        launchConfig.maxTotalCost=Math.min(launchConfig.maxTotalCost??Infinity,knownCredits?observedCredits:plan.total);
      }
      if(knownCredits){
        launchConfig.maxTotalCost=Math.min(launchConfig.maxTotalCost??Infinity,observedCredits);
        if(!chosenBudget){launchConfig.minCreditsAfterLaunch=0;launchConfig.reserveBudgetMode='fixed';}
      }
    }
    if (!autoCover && Number.isFinite(quotedTotal) && quotedTotal >= 0) {
      launchConfig.maxTotalCost = Math.min(launchConfig.maxTotalCost ?? Infinity, quotedTotal);
    }
    console.log("[COR3 Helper] Auto-send: launching expedition with mercenary:", merc.callsign, "(" + merc._market + ")");
    setTimeout(async () => {
      if (!currentMercDispatch(ticket)) return;
      const { autoSendMerc } = await Cor3CenterStore.get("autoSendMerc").catch(() => ({}));
      if (!currentMercDispatch(ticket)) return;
      if (autoSendMerc?.enabled && !timedActivityRunning() &&
          !sameMercQuotePolicy(mercQuotePolicy(autoSendMerc),mercQuotePolicy(settings.autoSendMerc))) {
        refreshMercQuoteRound(ticket);
        return;
      }
      if (!autoSendMerc?.enabled || JSON.stringify(autoSendMerc) !== JSON.stringify(settings.autoSendMerc) || creditFloorBlocks(autoSendMerc) || timedActivityRunning()) {
        if (timedActivityRunning()) mercClaimReadAt = Date.now() + 60000;
        setAutoSendInProgress(false);
        _automationFinish("auto-send",ticket.id);
        return;
      }
      if (chosenBudget) {
        const currentBudget = expeditionRules.mercLaunchBudget(autoSendMerc, observedCredits);
        launchConfig.maxTotalCost = Math.min(launchConfig.maxTotalCost ?? Infinity,chosenBudget.maxTotalCost,currentBudget.maxTotalCost);
        launchConfig.minCreditsAfterLaunch = currentBudget.reserve;
        if (autoSendMerc.smartBudgetEnabled !== true) launchConfig.reserveBudgetMode = 'fixed';
      }
      expeditionLog("mercenary-dispatch");
      Cor3CenterStore.set({ lastExpeditionLaunchData: launchConfig });
      postMercAutoLaunch(ticket,launchConfig,autoSendMerc);
      autoSendExpeditionBlocked = true;
      Cor3CenterStore.set({ autoSendExpeditionBlocked: true });
      autoSendInProgress = true;
    }, 1500 + Math.floor(Math.random() * 500));
  }
  var _initialFetchDone, autoSendInProgress, autoSendExpeditionId, initialMercsReady, autoSendDeferredWaiting, autoSendExpeditionBlocked, _autoSendMercRetryCount, MAX_MERC_RETRIES, _collectedExpeditionIds;
  var init_auto_send = __esm({
    "src/content/auto-send.js"() {
      init_helpers();
      _initialFetchDone = true;
      autoSendInProgress = false;
      autoSendExpeditionId = null;
      initialMercsReady = false;
      autoSendDeferredWaiting = false;
      autoSendExpeditionBlocked = false;
      _autoSendMercRetryCount = 0;
      MAX_MERC_RETRIES = 3;
      _collectedExpeditionIds = /* @__PURE__ */ new Set();
    }
  });

  // src/content/helpers.js
  var helpers_exports = {};
  __export(helpers_exports, {
    _automationEnqueue: () => _automationEnqueue,
    _automationFinish: () => _automationFinish,
    _automationProcessNext: () => _automationProcessNext,
    _automationQueueStatus: () => _automationQueueStatus,
    _broadcastQueueStatus: () => _broadcastQueueStatus,
    getAutomationActive: () => getAutomationActive,
    getAutomationQueue: () => getAutomationQueue,
    isContextValid: () => isContextValid,
    setAutomationActive: () => setAutomationActive,
    setAutomationQueue: () => setAutomationQueue
  });
  function isContextValid() {
    try {
      return !!chrome.runtime.id;
    } catch (e) {
      return false;
    }
  }
  function _automationQueueStatus() { return network().snapshot(); }
  function getAutomationActive() { return network().current(); }
  function setAutomationActive(v) { _automationActive=v; }
  function getAutomationQueue() { return network().snapshot().waiting; }
  function setAutomationQueue(v) { network().keepWaiting(v.map(x=>x.type)); }
  function _postAutomationStatus(status) { try { window.postMessage({type:"COR3_AUTOMATION_STATUS",status},"*"); } catch {} }
  function _broadcastQueueStatus() { const status=network().snapshot(); if(cor3AutomationAllowed())Cor3CenterStore.set({automationQueueStatus:status,networkRuntimeStatus:status}).catch(()=>{});_postAutomationStatus(status); }
  function _automationFinish(type,ticket) { const current=network().current();return network().finish(type,ticket??current?.id); }
  function _automationProcessNext() { network().pump(); }
  function _automationEnqueue(type,runFn) { return network().enqueue(type,runFn); }
  var _automationQueue, _automationActive;
  var init_helpers = __esm({
    "src/content/helpers.js"() {
      _automationQueue = [];
      _automationActive = null;
      _postAutomationStatus(_automationQueueStatus());
    }
  });

  function queueMarketRefresh(message,owner="manual-market:"+message.type,onDone,onStart) {
    return _automationEnqueue(owner,task=>{
      _marketRefreshInProgress=true;
      const done=event=>{
        if(event.source!==window||event.origin!==location.origin||event.data?.type!=="COR3_NETWORK_DONE"||event.data.networkTicket!==task.id)return;
        if(!task.valid())return;
        try { onDone?.(task); }
        finally {
          task.finish();
          globalThis.Cor3InPageControls?.wakeAutoMarket?.(0);
        }
      };
      task.onRelease(()=>{
        window.removeEventListener("message",done);
        _marketRefreshInProgress=false;
        setSeqRefreshRunning(false);
      });
      try {
        onStart?.(task);
        window.addEventListener("message",done);
        window.postMessage({...message,networkTicket:task.id},location.origin);
      } catch(error) {
        // No message was dispatched when postMessage threw synchronously.
        task.finish();
        throw error;
      }
    });
  }
  function recheckInterruptedMarketJobs(runToken,scope,recheckAt,attempt=0) {
    if(!scope||!Number.isFinite(recheckAt))return;
    clearTimeout(interruptedMarketTimer);
    const valid=()=>Cor3Automation.validRun(runToken)&&sameRecoveryScope(scope,networkScope());
    const timer=interruptedMarketTimer=setTimeout(async()=>{
      if(interruptedMarketTimer!==timer||!valid())return;
      const retry=()=>{
        if(valid()&&interruptedMarketTimer===timer&&attempt<2)
          recheckInterruptedMarketJobs(runToken,scope,Date.now()+60000*(attempt+1),attempt+1);
      };
      try{
        const data=await Cor3CenterStore.get(['autoJobsUnconfirmedIds','autoUpdateMarkets','autoRunMarketJobsEnabled','autoJobsReceiptHoldsV1','marketReadProofs']);
        if(interruptedMarketTimer!==timer||!valid()||!data.autoJobsUnconfirmedIds?.length||data.autoUpdateMarkets!==true||data.autoRunMarketJobsEnabled===false)return;
        const held=new Set(data.autoJobsUnconfirmedIds),proofs=data.marketReadProofs||{};
        const evidence=(Array.isArray(data.autoJobsReceiptHoldsV1)?data.autoJobsReceiptHoldsV1:[]).filter(x=>held.has(x?.id));
        const missing=evidence.filter(x=>{
          const proof=x.market&&proofs[x.market];
          return !proof||proof.documentId!==scope.documentId||proof.status!=='ok'||proof.complete!==true||proof.holdsDeferred===true||!Number.isFinite(proof.at)||!Number.isFinite(x.at)||proof.at<x.at+60000;
        });
        if(!missing.length&&evidence.length===held.size)return;
        // Retry a missing read only. The queue and the store still own all writes.
        const order=missing.length&&evidence.length===held.size&&missing.every(x=>x.market)
          ?[...new Set(missing.map(x=>x.market))]:null;
        const queued=queueMarketRefresh({type:'COR3_REFRESH_ALL_MARKETS_SEQ',skipLots:true,...(order?{order}:{})},'auto-update-markets',retry);
        if(!['queued','started'].includes(queued))retry();
      }catch(error){
        if(valid())runtimeLog?.log('jobs.recovery.read-unconfirmed','委托恢复读取未确认',null,'warn');
        retry();
      }
    },Math.max(0,recheckAt-Date.now()));
  }
  // src/content/auto-update-markets.js
  var auto_update_markets_exports = {};
  __export(auto_update_markets_exports, {
    _autoJobsActive: () => _autoJobsActive,
    _autoUpdateMarkets: () => _autoUpdateMarkets,
    _autoUpdateMarketsLastRefresh: () => _autoUpdateMarketsLastRefresh,
    _initAutoUpdateMarketsTimer: () => _initAutoUpdateMarketsTimer,
    _marketRefreshInProgress: () => _marketRefreshInProgress,
    _seqRefreshRunning: () => _seqRefreshRunning,
    setAutoJobsActive: () => setAutoJobsActive,
    setAutoUpdateMarkets: () => setAutoUpdateMarkets,
    setAutoUpdateMarketsLastRefresh: () => setAutoUpdateMarketsLastRefresh,
    setMarketRefreshInProgress: () => setMarketRefreshInProgress,
    setSeqRefreshRunning: () => setSeqRefreshRunning
  });
  function setMarketRefreshInProgress(v) {
    _marketRefreshInProgress = v;
  }
  function setAutoUpdateMarketsLastRefresh(v) {
    _autoUpdateMarketsLastRefresh = v;
  }
  function setSeqRefreshRunning(v) {
    _seqRefreshRunning = v;
  }
  function setAutoJobsActive(v) {
    _autoJobsActive = v;
  }
  function setAutoUpdateMarkets(v) {
    _autoUpdateMarkets = v;
    syncMarketPolling();
  }
  let marketRefreshClock=null;
  function checkMarketRefreshClock(){
    if(!_autoUpdateMarkets||_autoJobsActive||!cor3AutomationAllowed()||!isContextValid())return;
    if(!marketRefreshClock)marketRefreshClock=Cor3MarketClockFactory.create({
      read:keys=>Cor3CenterStore.get(keys),scope:networkScope,allowed:()=>_autoUpdateMarkets&&cor3AutomationAllowed(),
      write:async(state,scope)=>{const current=networkScope();if(current?.accountId!==scope.accountId||current?.documentId!==scope.documentId||!cor3AutomationAllowed())return;await Cor3CenterStore.set({marketRefreshClockV1:state});},
      busy:()=>{
        if(!_initialFetchDone||_marketRefreshInProgress||_seqRefreshRunning||_autoJobsActive)return true;
        const q=network().snapshot();
        return !!q.active||!!q.blocked||q.queued?.length>0;
      },
      enqueue:({markets})=>queueMarketRefresh({type:'COR3_REFRESH_ALL_MARKETS_SEQ',order:markets},'auto-update-markets'),
      log:(...args)=>runtimeLog?.log(...args)
    });
    return marketRefreshClock.tick();
  }
  function _initAutoUpdateMarketsTimer(){void checkMarketRefreshClock();}
  for(const event of ['pageshow','focus'])window.addEventListener(event,()=>void checkMarketRefreshClock());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void checkMarketRefreshClock();});
  var _autoUpdateMarkets, _marketRefreshInProgress, _autoUpdateMarketsLastRefresh, _seqRefreshRunning, _autoJobsActive, _AUTO_UPDATE_MARKETS_INTERVAL;
  var init_auto_update_markets = __esm({
    "src/content/auto-update-markets.js"() {
      init_helpers();
      _autoUpdateMarkets = false;
      _marketRefreshInProgress = false;
      _autoUpdateMarketsLastRefresh = 0;
      _seqRefreshRunning = false;
      _autoJobsActive = false;
      _AUTO_UPDATE_MARKETS_INTERVAL = 10 * 60 * 1e3;
      try {
        Cor3CenterStore.get("autoUpdateMarkets", (data) => {
          if (data.autoUpdateMarkets !== void 0) setAutoUpdateMarkets(data.autoUpdateMarkets);
          if (_autoUpdateMarkets) _initAutoUpdateMarketsTimer();
        });
      } catch (e) {
      }
    }
  });

  // src/content/index.js
  init_helpers();
  init_auto_update_markets();

  // src/shared/decision-policy.js
  function optionLoot(opt) {
    if (!opt) return 0;
    const v = opt.lootModifier ?? opt.lootDelta ?? opt.effect?.lootDelta ?? 0;
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  function optionRisk(opt) {
    if (!opt) return 0;
    const v = opt.riskModifier ?? opt.riskDelta ?? opt.effect?.riskDelta ?? 0;
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  function decisionRisk(options, ...reported) {
    for (const risk of reported) if (Number.isFinite(risk)) return risk;
    for (const opt of options) {
      if (Number.isFinite(opt?.risk)) return opt.risk - optionRisk(opt);
    }
    return 0;
  }
  function scoreOption(opt, overrides) {
    if (!opt) return -Infinity;
    const cfg = overrides || {};
    const lw = Number.isFinite(Number(cfg.lootWeight)) ? Number(cfg.lootWeight) : 1;
    const rw = Number.isFinite(Number(cfg.riskWeight)) ? Number(cfg.riskWeight) : -5;
    const rs = Number.isFinite(Number(cfg.expeditionRiskScore)) ? Number(cfg.expeditionRiskScore) : 0;
    const loot = optionLoot(opt);
    const risk = optionRisk(opt);
    const factor = (rs + Math.abs(risk)) / 10 || 1;
    return Math.round(loot * lw + risk * rw * factor);
  }
  function pickBestOption(options, aggressive, overrides) {
    if (!Array.isArray(options) || options.length === 0) return null;
    if (overrides && overrides.enabled) {
      let weightedBest = null;
      let weightedScore = -Infinity;
      for (const opt of options) {
        if (!opt) continue;
        const score = scoreOption(opt, overrides);
        if (score > weightedScore) {
          weightedScore = score;
          weightedBest = opt;
        }
      }
      return weightedBest;
    }
    let best = null;
    let bestLoot = 0;
    let bestRisk = 0;
    for (const opt of options) {
      if (!opt) continue;
      const loot = optionLoot(opt);
      const risk = optionRisk(opt);
      if (!best) {
        best = opt;
        bestLoot = loot;
        bestRisk = risk;
        continue;
      }
      let better = false;
      if (aggressive) {
        if (loot !== bestLoot) better = loot > bestLoot;
        else if (risk !== bestRisk) better = risk < bestRisk;
      } else {
        if (risk !== bestRisk) better = risk < bestRisk;
        else if (loot !== bestLoot) better = loot > bestLoot;
      }
      if (better) {
        best = opt;
        bestLoot = loot;
        bestRisk = risk;
      }
    }
    return best;
  }

  // src/content/auto-choose.js
  var contentAutoChosenDecisions = /* @__PURE__ */ new Set();
  let mercDecisionRevision = 0;
  function checkAutoChooseFromContent(decisions, observedAt = Date.now()) {
    const scope = networkScope(), revision = mercDecisionRevision;
    if (!scope || !cor3AutomationAllowed() || !Array.isArray(decisions) || !decisions.length) return;
    Cor3CenterStore.get(["autoSendMerc", "expeditionsData"], (result) => {
      const merc = result.autoSendMerc || {};
      const age = Date.now() - observedAt;
      if (!cor3AutomationAllowed() || !sameRecoveryScope(scope, networkScope()) || revision !== mercDecisionRevision ||
          !Number.isFinite(age) || age < 0 || age >= 15000 || merc.autoDecide === false ||
          (!merc.enabled && merc.decideWhenManual !== true)) return;
      for (const d of decisions) {
        if (!d?.messageId || !d.expeditionId || d.isResolved || d.isAutoResolved || d.selectedOption || !Array.isArray(d.decisionOptions)) continue;
        const decisionKey = JSON.stringify([scope.accountId,scope.documentId,d.expeditionId,d.messageId]);
        if (contentAutoChosenDecisions.has(decisionKey)) continue;
        if (d.decisionDeadline != null && !(new Date(d.decisionDeadline).getTime() > Date.now())) continue;
        const expedition = (Array.isArray(result.expeditionsData) ? result.expeditionsData : []).find(exp => exp?.id === d.expeditionId);
        if (/COMPLETED|FAILED|ARCHIVED|CANCELLED|DEATH/i.test(d.expeditionStatus || expedition?.status || "")) continue;
        const choices = d.decisionOptions.filter(o => o?.id != null && o.id !== "" && o.disabled !== true && o.available !== false);
        if (!choices.length) continue;
        const veteran = String(expedition?.mercenary?.rank || "").toUpperCase() === "VETERAN";
        const risk = decisionRisk(d.decisionOptions, d.riskScore, expedition?.riskScore);
        const best = pickBestOption(choices, true, expeditionRules.resolveDecisionOverrides(merc, risk, veteran));
        if (!best) continue;
        if (contentAutoChosenDecisions.size >= 128) contentAutoChosenDecisions.delete(contentAutoChosenDecisions.values().next().value);
        contentAutoChosenDecisions.add(decisionKey);
        expeditionLog("mercenary-decision");
        console.log("[COR3 Helper] Auto-resolve decision:", best.label, "(aggressive)");
        window.postMessage({
          type: "COR3_RESPOND_DECISION",
          expeditionId: d.expeditionId,
          messageId: d.messageId,
          selectedOption: best.id
        }, "*");
      }
    });
  }

  // src/content/index.js
  init_auto_send();

  // Reward mail is account-scoped and separate from paid expedition dispatch.
  const EXPEDITION_MAIL_READ_RETRY_MS = 20000;
  const EXPEDITION_MAIL_READ_ATTEMPTS = 3;
  let expeditionMailRead = null;
  let observedExpeditionMail = null;
  let interruptedSortCheck = null;
  function requestInterruptedSortProof() {
    if (interruptedSortCheck && !interruptedSortCheck.finished &&
        sameRecoveryScope(interruptedSortCheck.scope, networkScope()) && !_sorting2)
      window.postMessage({type:'COR3_REQUEST_EXPEDITION_STASH_PROOF'},location.origin);
  }
  function reconcileInterruptedSort(data) {
    const check=interruptedSortCheck;
    if (!check || check.finished || check.pending || _sorting2 || timedActivityRunning() ||
        !sameRecoveryScope(check.scope,networkScope()) ||
        data.stashRevision<1 || !Array.isArray(data.stash?.items) || !['get.state','update.state'].includes(data.action) ||
        !Array.isArray(data.stash?.sortingTable?.items) || data.stash.sortingTable.items.length ||
        data.stash.items.some(item=>item?.location==='sorting_table')) return;
    check.pending=true;
    const proofAt=Date.now();
    void Cor3CenterStore.reconcileStashSort({pageStartedAt:Math.trunc(performance.timeOrigin),proofAt}).then(({cleared})=>{
      if (interruptedSortCheck!==check || !sameRecoveryScope(check.scope,networkScope())) return;
      check.finished=true;
      if (cleared) {
        runtimeLog?.log('expedition-mail.sort-recovered');
        expeditionMailbox.wake();
      }
    }).catch(()=>{}).finally(()=>{check.pending=false;});
  }
  const expeditionMailTransportCodes = {
    'sent':'expedition-mail.claim-sent',
    'not-sent':'expedition-mail.claim-not-sent',
    'unknown':'expedition-mail.claim-send-unconfirmed'
  };
  function stopExpeditionMailRead() {
    if (expeditionMailRead !== null) clearTimeout(expeditionMailRead.timer);
    expeditionMailRead = null;
  }
  function sendExpeditionMailRead(read) {
    if (expeditionMailRead !== read) return;
    if (!isContextValid() || !Cor3Automation.validRun(read.generation) ||
        !sameRecoveryScope(read.scope, networkScope()) || navigator.onLine === false) {
      stopExpeditionMailRead();
      return;
    }
    if (read.attempts >= EXPEDITION_MAIL_READ_ATTEMPTS) {
      runtimeLog?.log('expedition-mail.read-unconfirmed','',null,'warn');
      stopExpeditionMailRead();
      return;
    }
    read.refreshAfterCurrent = false;
    read.attempts++;
    const later = read.attempts > 1;
    const viaStash = later && !read.usedStash && !_sorting2 && !timedActivityRunning();
    if (viaStash) {
      read.usedStash = true;
      runtimeLog?.log('expedition-mail.stash-fallback');
    } else if (!later) {
      runtimeLog?.log('expedition-mail.read-started');
    }
    read.timer = setTimeout(() => sendExpeditionMailRead(read), EXPEDITION_MAIL_READ_RETRY_MS);
    window.postMessage({type:'COR3_REQUEST_EXPEDITION_MAIL',...(viaStash?{viaStash:true}:{})}, location.origin);
  }
  function sendExpeditionMailboxMessage(type,data) {
    if (type !== 'COR3_REQUEST_EXPEDITION_MAIL') {
      window.postMessage({type,...data},location.origin);
      return;
    }
    const scope = networkScope();
    if (!scope || !isContextValid() || !cor3AutomationAllowed()) return;
    const generation = Cor3Automation.snapshot().generation;
    if (sameRecoveryScope(expeditionMailRead?.scope, scope) && expeditionMailRead.generation === generation) {
      if (data?.afterCurrent === true) expeditionMailRead.refreshAfterCurrent = true;
      return;
    }
    stopExpeditionMailRead();
    const read = {scope,generation,attempts:0,usedStash:false,refreshAfterCurrent:false,timer:null};
    expeditionMailRead = read;
    sendExpeditionMailRead(read);
  }
  const expeditionMailbox=globalThis.Cor3ExpeditionMailbox?.create({
    scope:networkScope,allowed:cor3AutomationAllowed,store:Cor3CenterStore,
    send:sendExpeditionMailboxMessage,
    owner:()=>network().current()?.type||null,busy:timedActivityRunning,localSorting:()=>_sorting2===true,
    log:code=>runtimeLog?.log(code,'',null,code==='expedition-mail.space-cleared'||code==='expedition-mail.claim-confirmed'?'info':'warn')
  });
  let bonusMailTimer=null;
  function scheduleBonusMail(enabled){
    clearTimeout(bonusMailTimer);bonusMailTimer=null;
    if(!expeditionMailbox||enabled!==true||!cor3AutomationAllowed())return;
    const scope=networkScope();
    if(!scope)return;
    bonusMailTimer=setTimeout(()=>{
      if(!sameRecoveryScope(scope,networkScope())||!cor3AutomationAllowed())return;
      expeditionMailbox.requestMail();
      scheduleBonusMail(true);
    },45*60*1000);
  }
  if(expeditionMailbox){
    window.addEventListener('message',event=>{
      if(event.source!==window||event.origin!==location.origin||!isContextValid())return;
      const data=event.data;
      if(data?.type==='COR3_WS_MAIL'){
        if (expeditionMailbox.onMail(data)===true) {
          const scope = networkScope();
          const {pending,queue}=expeditionMailbox.debug();
          const expected = sameRecoveryScope(expeditionMailRead?.scope,scope);
          if (expected || !sameRecoveryScope(observedExpeditionMail?.scope,scope) ||
              observedExpeditionMail.pending!==pending || observedExpeditionMail.queue!==queue) {
            runtimeLog?.log('expedition-mail.state','',{pending,eligible:queue});
            observedExpeditionMail = {scope,pending,queue};
          }
          const refresh = expected && expeditionMailRead.refreshAfterCurrent;
          stopExpeditionMailRead();
          if (refresh) sendExpeditionMailboxMessage('COR3_REQUEST_EXPEDITION_MAIL');
        }
        if ((data.action==='claim.all'||data.action==='claim.item') &&
            Object.hasOwn(expeditionMailTransportCodes,data.transport)) {
          runtimeLog?.log(expeditionMailTransportCodes[data.transport],'',null,data.transport==='sent'?'info':'warn');
        }
      }
      if(data?.type==='COR3_EXPEDITION_MAIL_TRANSPORT_READY'){
        expeditionMailbox.onTransport();
        expeditionMailbox.requestMail();
        requestInterruptedSortProof();
      }
      if(data?.type==='COR3_WS_GAMEPLAY' && typeof data.sorting === 'boolean')expeditionMailbox.onGameplay(data.sorting);
      if(data?.type==='COR3_WS_STASH' && Number.isSafeInteger(data.stashRevision)){
        expeditionMailbox.receiveStash(data);
        reconcileInterruptedSort(data);
      }
      if(data?.type==='COR3_REWARD_SALE_TRANSPORT')expeditionMailbox.onSaleTransport(data.requestId,data.outcome);
      if(data?.type==='COR3_CHECK_MAIL')expeditionMailbox.watch(data.source,data.sourceId,data.forceManual===true);
    });
    chrome.runtime.onMessage.addListener((request,sender,respond)=>{
      if(sender?.id!==chrome.runtime.id||request?.action!=='claimMailbox'||Object.hasOwn(request,'type'))return;
      if(request.centerExpectedDocumentId!==undefined&&request.centerExpectedDocumentId!==Cor3Automation.contentDocumentId)return;
      if(request.centerIdentityDocumentId!==undefined&&request.centerIdentityDocumentId!==networkScope()?.documentId)return;
      if(!Cor3Automation.permitsRequest(request)){respond({success:false,error:'HELPER_PAUSED'});return;}
      expeditionMailbox.requestMail(true);expeditionMailbox.wake();
      respond({success:true});
    });
    Cor3CenterStore.onChanged.addListener((changes,area)=>{
      if(area!=='local')return;
      const stopOther=changes.autoClaimOtherMailEnabled&&changes.autoClaimOtherMailEnabled.newValue!==true;
      if(changes.autoClaimOtherMailEnabled){
        scheduleBonusMail(changes.autoClaimOtherMailEnabled.newValue);
        if(!stopOther)expeditionMailbox.requestMail(true);
      }
      const stopMerc = changes.autoSendMerc?.oldValue?.autoClaim!==false && changes.autoSendMerc?.newValue?.autoClaim===false;
      const stopDrone = (changes.autoDrone?.oldValue?.autoClaim!==false && changes.autoDrone?.newValue?.autoClaim===false) ||
        (changes.autoDrone?.oldValue?.paused!==true && changes.autoDrone?.newValue?.paused===true);
      if ((changes.autoSellForExpeditionRewards && changes.autoSellForExpeditionRewards.newValue!==true) ||
          changes.stashSorting?.newValue===true ||
          Object.hasOwn(changes,'expeditionRewardKeepRules') ||
          Object.hasOwn(changes,'expeditionRewardSaleTiers') ||
          Object.hasOwn(changes,'expeditionRewardSalePriceLimits') ||
          stopMerc || stopDrone || stopOther) {
        window.postMessage({type:'COR3_INVALIDATE_REWARD_SALES',stopMerc,stopDrone,stopOther:!!stopOther},location.origin);
      }
      expeditionMailbox.settingsChanged(changes);
    });
    window.addEventListener('online',()=>expeditionMailbox.requestMail());
    networkObservers.add(()=>expeditionMailbox.wake());
    window.__cor3MailDebug=expeditionMailbox.debug;
  }

  // src/content/drone.js
  init_helpers();
  var autoDroneInProgress = false;
  var autoDroneClaim = null;
  var autoDroneClaimTimer = null;
  var autoDroneOptionsScope = null;
  var autoDroneResolvedEvents = /* @__PURE__ */ new Set();
  var _dronePendingAction = null;
  var lastAutoLaunch = null;
  var refusedAutoLaunch = null;
  var fullRepairReceipt = null;
  const recentDroneFlights = new Set();
  const droneHealthWarning = {code:"drone-health-waiting"};
  const droneDestroyedWarning = {code:"drone-destroyed"};
  function droneHealthWarningCode(warning) {
    if (warning === "Drone unavailable. Waiting for updated durability or repair.") return droneHealthWarning.code;
    if (warning === "Drone is destroyed \u2014 auto-drone paused. Repair or replace the drone.") return droneDestroyedWarning.code;
    return warning?.code;
  }
  function droneHealthKey(drone) {
    const scope = networkScope();
    return scope && JSON.stringify([scope.accountId, scope.documentId, drone.id || drone.name || ""]);
  }
  function droneId(value) {
    return typeof value==='string'&&value?value:null;
  }
  function consistentDroneId(...values) {
    const ids = values.map(droneId).filter(Boolean);
    return ids.every(id => id === ids[0]) ? ids[0] : null;
  }
  function droneFlight(data, launch = false) {
    const active = data?.activeMission;
    const flight = {
      id: consistentDroneId(data?.activeMissionId, active?.id, active?.missionId,
        launch ? data?.missionId : undefined, launch ? data?.id : undefined),
      droneId: consistentDroneId(data?.drone?.id, data?.droneId, active?.drone?.id, active?.droneId),
      missionConfigId: consistentDroneId(data?.missionConfigId, active?.missionConfigId),
      locationConfigId: consistentDroneId(data?.locationConfigId, active?.locationConfigId)
    };
    return flight.id && Object.values(flight).every(id => id !== null) ? flight : null;
  }
  function matchesDroneLaunch(pending, flight) {
    return !!flight && (!flight.droneId || !pending.droneId || pending.droneId === flight.droneId) &&
      (!flight.missionConfigId || pending.missionConfigId === flight.missionConfigId) &&
      (!flight.locationConfigId || pending.locationConfigId === flight.locationConfigId) &&
      (pending.missionId ? pending.missionId === flight.id : !recentDroneFlights.has(flight.id));
  }
  function rememberDroneFlight(id) {
    if (recentDroneFlights.has(id)) return;
    if (recentDroneFlights.size >= 8) recentDroneFlights.delete(recentDroneFlights.values().next().value);
    recentDroneFlights.add(id);
  }
  function droneDurability(drone) {
    const value = drone.durability;
    if (typeof value !== "number" && !(typeof value === "string" && value.trim())) return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  function sameDroneScope(a, b) {
    return !!a && !!b && a.accountId === b.accountId && a.documentId === b.documentId;
  }
  function currentDroneScope(scope) {
    return cor3AutomationAllowed() && sameDroneScope(scope, networkScope());
  }
  function setDroneScope(scope) {
    if (sameDroneScope(scope, autoDroneOptionsScope)) return;
    autoDroneOptionsScope = scope;
    autoDroneClaim = null;
    stopDroneClaimCheck();
    autoDroneResolvedEvents.clear();
    recentDroneFlights.clear();
    _droneRateLimit = null;
    lastAutoLaunch = refusedAutoLaunch = null;
    fullRepairReceipt = null;
    _clearDronePending();
  }
  function droneAmount(value) {
    if (typeof value !== "number" && !(typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim()))) return null;
    const amount = Number(value);
    return Number.isFinite(amount) && amount >= 0 ? amount : null;
  }
  var DRONE_PENDING_TIMEOUT_MS = 2e4;
  var _dronePendingTimer = null;
  var droneRequestId = 0;
  function _setDronePending(action, scope, durability, drone, mission) {
    const pending = { action, scope, durability, droneId: droneId(drone?.id), requestId: ++droneRequestId,
      missionConfigId: droneId(mission?.id), locationConfigId: droneId(mission?.locationConfigId),
      missionId: null, confirmed: false, requestedAt: Date.now() };
    _dronePendingAction = pending;
    _dronePendingTimer = setTimeout(() => {
      _dronePendingTimer = null;
      if (_dronePendingAction !== pending || !currentDroneScope(scope)) return;
      if (!pending.confirmed) Cor3CenterStore.set({ droneWarning: {code:"drone-outcome-unconfirmed", documentId:scope.documentId, at:Date.now()} });
      scheduleDroneOptionsRefresh(1);
    }, DRONE_PENDING_TIMEOUT_MS);
    return pending.requestId;
  }
  function _clearDronePending() {
    if (_dronePendingTimer !== null) clearTimeout(_dronePendingTimer);
    _dronePendingTimer = null;
    _dronePendingAction = null;
  }
  function reconcileDronePending(scope, options) {
    const pending = _dronePendingAction;
    const flight = droneFlight(options);
    if (!pending || !sameDroneScope(pending.scope, scope)) {
      if (flight) rememberDroneFlight(flight.id);
      return;
    }
    const drone = options?.drone, reportedId=droneId(drone?.id);
    if (pending.droneId && reportedId && pending.droneId!==reportedId) return;
    const durability = drone && droneDurability(drone);
    const observedLaunch = pending.action === "launch" && matchesDroneLaunch(pending, flight) &&
      (!pending.droneId || flight.droneId === pending.droneId || flight.id === pending.missionId);
    if (observedLaunch ||
        (pending.action === "repair" && (!pending.droneId || reportedId===pending.droneId) &&
          (drone?.isRepairing === true || (durability != null && durability > pending.durability)))) {
      if (observedLaunch) rememberDroneFlight(flight.id);
      _clearDronePending();
      _droneRateLimit = null;
      return true;
    }
  }
  function acknowledgeDroneRepair(scope, data) {
    const pending = _dronePendingAction;
    if (pending?.action === "repair" && sameDroneScope(pending.scope, scope)) {
      const reportedId=droneId(data?.drone?.id);
      if (reportedId && pending.droneId && reportedId!==pending.droneId) return;
      if ((!pending.droneId || reportedId===pending.droneId) && reconcileDronePending(scope,data))
        Cor3CenterStore.set({droneWarning:""}).catch(()=>{});
    }
    lastDroneOptionsRead = null;
    scheduleDroneOptionsRefresh(1500);
  }
  function acknowledgeDroneLaunch(scope, data, requestId) {
    lastDroneOptionsRead = null;
    scheduleDroneOptionsRefresh(1500);
    const flight = droneFlight(data, true);
    if (!flight) return;
    const pending = _dronePendingAction;
    const mission = data.activeMission && typeof data.activeMission === "object" ? data.activeMission : data;
    const patch = { droneMissionData: { ...mission, id: flight.id }, droneMissionUpdatedAt: Date.now() };
    if (pending?.action === "launch" && sameDroneScope(pending.scope, scope)) {
      // The same socket can carry native game requests. Verify the reply also
      // identifies our exact target and a concrete, previously unseen flight.
      if (pending.confirmed || requestId !== pending.requestId || !matchesDroneLaunch(pending, flight) ||
          !flight.missionConfigId || !flight.locationConfigId) return;
      pending.confirmed = true;
      pending.missionId = flight.id;
      _droneRateLimit = null;
      patch.droneWarning = { code:"drone-launch-confirmed", documentId:scope.documentId,
        missionId:flight.id, at:patch.droneMissionUpdatedAt };
    } else if (recentDroneFlights.has(flight.id)) return;
    rememberDroneFlight(flight.id);
    lastAutoLaunch = refusedAutoLaunch = null;
    fullRepairReceipt = null;
    expeditionLog("drone-launched");
    Cor3CenterStore.set(patch).catch(()=>{});
  }
  function isDroneBusyError(msg) {
    const m = String(msg || "").toLowerCase();
    const keys = [
      "already",
      "in progress",
      "in-progress",
      "processing",
      "busy",
      "operation",
      "pending",
      "cooldown",
      "\u6B63\u5728",
      "\u5DF2\u5728",
      "\u64CD\u4F5C\u4E2D",
      "\u8FDB\u884C\u4E2D",
      "\u5904\u7406\u4E2D",
      "\u51B7\u5374"
    ];
    return keys.some((k) => m.indexOf(k) !== -1);
  }
  var _droneOptionsRefreshTimer = null;
  var lastDroneOptionsRead = null;
  function scheduleDroneOptionsRefresh(delayMs) {
    const scope = networkScope();
    if (!currentDroneScope(scope)) return;
    if (_droneOptionsRefreshTimer !== null) clearTimeout(_droneOptionsRefreshTimer);
    const remaining = sameDroneScope(_droneRateLimit?.scope, scope) ? _droneRateLimit.until - Date.now() : 0;
    _droneOptionsRefreshTimer = setTimeout(() => {
      _droneOptionsRefreshTimer = null;
      if (!isContextValid() || !currentDroneScope(scope)) return;
      pollDroneOptions(true);
    }, Math.max(delayMs, remaining));
  }
  function stopDroneClaimCheck() {
    if (autoDroneClaimTimer !== null) clearTimeout(autoDroneClaimTimer);
    autoDroneClaimTimer = null;
  }
  function scheduleDroneClaimCheck(scope) {
    if (autoDroneClaimTimer !== null) return;
    autoDroneClaimTimer = setTimeout(() => {
      autoDroneClaimTimer = null;
      if (isContextValid() && currentDroneScope(scope)) checkAutoDrone(true);
    }, 60000);
  }
  function checkAutoDrone(rewardOnly = false) {
    const scope = networkScope();
    if (!currentDroneScope(scope)) return;
    setDroneScope(scope);
    if (sameDroneScope(autoDroneInProgress, scope)) {
      if (rewardOnly) autoDroneInProgress.checkRewardAgain = true;
      return;
    }
    const check = { ...scope };
    const optionsRead = lastDroneOptionsRead;
    autoDroneInProgress = check;
    const finish = () => {
      if (autoDroneInProgress !== check) return;
      autoDroneInProgress = false;
      if (check.checkRewardAgain && currentDroneScope(scope)) checkAutoDrone(true);
    };
    Cor3CenterStore.get(["autoDrone", "droneCompleted", "droneWarning"], (local) => {
      try {
        if (!currentDroneScope(scope) || autoDroneInProgress !== check) return;
        const cfg = local?.autoDrone || {};
        if (cfg.paused) { stopDroneClaimCheck(); return; }
        const completed = local?.droneCompleted;
        const unclaimed = typeof completed?.missionId === "string" && completed.missionId &&
          (!Array.isArray(completed.loot) || completed.loot.some((item) => item && item.claimed !== true));
        const sameClaim = unclaimed && autoDroneClaim?.id === completed.missionId;
        // Confirmed mail beats a stale local completion row. A different mission still needs its own receipt.
        if (unclaimed && !(sameClaim && autoDroneClaim.claimed)) {
          const now = Date.now();
          if (cfg.autoClaim === false) { stopDroneClaimCheck(); return; }
          if (!sameClaim || now < autoDroneClaim.checkedAt || now - autoDroneClaim.checkedAt >= 60000) {
            autoDroneClaim = { id: completed.missionId, checkedAt: now, claimed: false };
            window.postMessage({ type: "COR3_CHECK_MAIL", source: "DRONE_MISSION", sourceId: completed.missionId }, location.origin);
          }
          scheduleDroneClaimCheck(scope);
          return;
        }
        stopDroneClaimCheck();
        if (rewardOnly || !cfg.enabled || _dronePendingAction || (sameDroneScope(_droneRateLimit?.scope, scope) && Date.now() < _droneRateLimit.until)) return;
        const optionsAge = Date.now() - (optionsRead?.at ?? 0);
        if (optionsRead !== lastDroneOptionsRead || !optionsRead?.stored ||
            !sameDroneScope(optionsRead, scope) || optionsAge < 0 || optionsAge >= 60000) return;
        const options = optionsRead.data;
        const drone = options.drone;
        if (!drone || options.activeMissionId || options.activeMission?.id || options.activeMission?.missionId) return;
        if (drone.isRepairing) {
          if (refusedAutoLaunch?.key === droneHealthKey(drone)) refusedAutoLaunch = null;
          return;
        }
        const healthWarning = droneHealthWarningCode(local.droneWarning);
        if (drone.isDestroyed) {
          if (healthWarning !== droneDestroyedWarning.code) Cor3CenterStore.set({ droneWarning: droneDestroyedWarning });
          return;
        }
        const durability = droneDurability(drone);
        const healthKey = droneHealthKey(drone);
        const battery = { current: droneAmount(options.battery?.current), max: droneAmount(options.battery?.max) };
        // An already-full receipt outranks repeated stale get.options snapshots.
        // Permit another repair after wear, without stopping charging or dispatch.
        if (fullRepairReceipt && (fullRepairReceipt.key !== healthKey ||
            (durability !== null && durability < fullRepairReceipt.durability))) fullRepairReceipt = null;
        if (fullRepairReceipt && durability !== null) fullRepairReceipt.durability = Math.max(fullRepairReceipt.durability, durability);
        if (!fullRepairReceipt && durability !== null && durability >= 0 && cfg.repairEnabled && expeditionRules.droneNeedsRepair(drone, battery, cfg)) {
          expeditionLog("drone-repair");
          const requestId = _setDronePending("repair", scope, durability, drone);
          _dronePendingAction.healthKey = healthKey;
          const targetDurability = expeditionRules.droneRepairTarget(drone, cfg);
          window.postMessage({ type: "COR3_REPAIR_DRONE", targetDurability, requestId }, location.origin);
          return;
        }
        const sameRefusal = refusedAutoLaunch?.key === healthKey;
        if (sameRefusal && durability !== null) refusedAutoLaunch.durability = Math.min(refusedAutoLaunch.durability, durability);
        if (durability === null || durability <= 0 || drone.isOperable === false ||
            (sameRefusal && durability <= refusedAutoLaunch.durability)) {
          if (healthWarning !== droneHealthWarning.code) Cor3CenterStore.set({ droneWarning: droneHealthWarning });
          return;
        }
        refusedAutoLaunch = null;
        if (healthWarning === droneHealthWarning.code || healthWarning === droneDestroyedWarning.code) Cor3CenterStore.remove("droneWarning");
        if (battery.current === null || (battery.max !== null && battery.current > battery.max) ||
            expeditionRules.shouldWaitForFullCharge(battery, cfg)) {
          expeditionLog("drone-charge");
          return;
        }
        // Keep explicit destinations intact and exclude unquoted choices from automatic ranking.
        const manualDestination = cfg.autoChooseLocation === false && cfg.locationConfigId;
        const locations = !manualDestination && Array.isArray(options.locations) ? options.locations.filter(Boolean).map((loc) => ({
          ...loc,
          missions: Array.isArray(loc.missions) ? loc.missions.filter((mission) => droneAmount(mission?.batteryCost) !== null) : []
        })) : options.locations;
        const mission = expeditionRules.pickDroneMission({ ...options, battery: {...battery,restoreSeconds:options.battery?.restoreSeconds}, locations }, cfg);
        if (!mission) {
          expeditionLog(expeditionRules.droneChargeTarget?.(options,cfg) ? "drone-charge" : "drone-destination");
          return;
        }
        const cost = droneAmount(mission.batteryCost);
        if (cost === null || cost > battery.current) {
          expeditionLog("drone-charge");
          return;
        }
        expeditionLog("drone-dispatch");
        lastAutoLaunch = { key: healthKey, durability, scope };
        const requestId = _setDronePending("launch", scope, durability, drone, mission);
        window.postMessage({ type: "COR3_LAUNCH_DRONE", locationConfigId: mission.locationConfigId, missionConfigId: mission.id, requestId }, "*");
      } finally {
        finish();
      }
    });
  }
  // Both live pushes and options snapshots may be the sole source of a decision.
  function checkAutoDroneDecide(eventData, read = null, observedAt = Date.now()) {
    const active = eventData?.activeMission;
    const first = value => Array.isArray(value) ? value[0] : value;
    const candidate = first(eventData?.event) ?? first(eventData?.events) ?? eventData?.decision ??
      first(active?.event) ?? first(active?.events) ?? active?.decision ?? (read ? active : eventData);
    const ev = candidate?.event ?? candidate;
    const flight = consistentDroneId(eventData?.activeMissionId, active?.id, active?.missionId);
    if (read && !flight) return;
    const missionId = consistentDroneId(flight, eventData?.missionId, candidate?.missionId, ev?.missionId,
      eventData?.mission?.missionId, eventData?.mission?.id);
    if (!missionId || !droneId(ev?.eventId)?.trim() || !Array.isArray(ev.options) ||
        (ev.isResolvable !== undefined && ev.isResolvable !== true) ||
        (ev.isResolved !== undefined && ev.isResolved !== false)) return;
    const choices = ev.options.filter(o => droneId(o?.id)?.trim() && !o.disabled && o.available !== false);
    if (!choices.length) return;
    const scope = networkScope();
    if (!currentDroneScope(scope)) return;
    Cor3CenterStore.get("autoDrone", (settings) => {
      const cfg = settings.autoDrone || {};
      if (!currentDroneScope(scope) || (!cfg.enabled && cfg.decideWhenManual !== true) || cfg.paused || cfg.autoDecide === false) return;
      const age = Date.now() - observedAt;
      if (age < 0 || age >= 15000 || (read && read !== lastDroneOptionsRead)) return;
      const eventKey = JSON.stringify([missionId, ev.eventId]);
      if (autoDroneResolvedEvents.has(eventKey)) return;
      const usable = choices.filter(o => !o.requiredModuleId);
      const pool = usable.length > 0 ? usable : choices;
      const risk = decisionRisk(ev.options, eventData.riskScore, eventData.risk, ev.riskScore, ev.risk);
      const best = pickBestOption(pool, true, expeditionRules.resolveDecisionOverrides(cfg, risk, false));
      if (!best) return;
      if (autoDroneResolvedEvents.size >= 128) autoDroneResolvedEvents.delete(autoDroneResolvedEvents.values().next().value);
      autoDroneResolvedEvents.add(eventKey);
      expeditionLog("drone-decision");
      window.postMessage({ type: "COR3_RESOLVE_DRONE_EVENT", missionId, eventId: ev.eventId, optionId: best.id }, "*");
    });
  }
  var _droneRateLimit = null;
  var DRONE_RATE_LIMIT_DELAYS_MS = [2e4, 4e4, 6e4, 12e4];
  function isDroneRateLimited(msg) {
    return /too many requests|rate[- ]limit/i.test(msg);
  }
  function handleDroneRateLimited(scope) {
    const previous = sameDroneScope(_droneRateLimit?.scope, scope) ? _droneRateLimit.attempt : -1;
    const attempt = Math.min(previous + 1, DRONE_RATE_LIMIT_DELAYS_MS.length - 1);
    const delayMs = DRONE_RATE_LIMIT_DELAYS_MS[attempt];
    _droneRateLimit = { scope, attempt, until: Date.now() + delayMs };
    Cor3CenterStore.set({ droneWarning: {code:"drone-rate-limited"} });
    scheduleDroneOptionsRefresh(delayMs);
  }
  function handleDroneError(action, error, requestId) {
    const scope = networkScope();
    if (!currentDroneScope(scope) || action === "get.options") return;
    const pending = _dronePendingAction;
    if (pending?.action !== action || pending.confirmed || !sameDroneScope(pending.scope, scope)) return;
    if (action === "launch" && requestId !== pending.requestId) return;
    const msg = typeof error === "string" ? error : String(error?.message ?? error?.code ?? "unknown error");
    // A transport timeout does not prove rejection. Keep the pending hold.
    if (/^(GAME_NO_SOCKET|GAME_TIMEOUT|BRIDGE_TIMEOUT|BRIDGE_TRANSPORT_ERROR|ENDPOINT_COMMAND_FAILED|GAME_SET_ENDPOINT_FAILED|NO_COR3_TAB)$/i.test(error?.code ?? msg) ||
        /no game websocket|socket disconnected|connection lost|timed? ?out|network error/i.test(msg)) {
      lastDroneOptionsRead = null;
      Cor3CenterStore.set({droneWarning:{code:"drone-outcome-unconfirmed",documentId:scope.documentId,at:Date.now()}});
      scheduleDroneOptionsRefresh(2500);
      return;
    }
    _clearDronePending();
    expeditionLog("drone-error");
    if (action === "launch" && /inoperable|zero durability|durability (?:is |at )?0\b/i.test(msg) &&
        sameDroneScope(lastAutoLaunch?.scope, scope)) {
      refusedAutoLaunch = lastAutoLaunch;
      Cor3CenterStore.set({ droneWarning: droneHealthWarning });
      return;
    }
    if (isDroneRateLimited(msg)) {
      handleDroneRateLimited(scope);
      return;
    }
    lastDroneOptionsRead = null;
    if (action === "repair" && /(?:drone[ _-]+)?durability[ _-]+(?:is[ _-]+)?already(?:[ _-]+|$)/i.test(msg) && !/repairing|being repaired|in progress/i.test(msg)) {
      fullRepairReceipt = {key:pending.healthKey, durability:pending.durability};
      Cor3CenterStore.set({droneWarning:""});
      scheduleDroneOptionsRefresh(2500);
      return;
    }
    if (isDroneBusyError(msg)) {
      Cor3CenterStore.set({ droneWarning: {code:"drone-action-deferred"} });
      scheduleDroneOptionsRefresh(2500 + Math.floor(Math.random() * 1500));
      return;
    }
    Cor3CenterStore.get("autoDrone", (settings) => {
      if (!currentDroneScope(scope)) return;
      const cfg = settings.autoDrone || {};
      Cor3CenterStore.set({ droneWarning: {code:action === "repair" ? "drone-repair-failed" : "drone-launch-failed"} });
      if (action === "repair" && cfg.enabled && cfg.pauseOnRepairFail !== false) Cor3CenterStore.update("autoDrone", { paused: true });
    });
  }
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== location.origin || !isContextValid()) return;
    const type = event.data?.type;
    if (typeof type !== "string" || (!type.startsWith("COR3_WS_DRONE_") &&
        !(type === "COR3_MAIL_CLAIMED" && event.data.source === "DRONE_MISSION"))) return;
    const scope = networkScope();
    if (!scope) return;
    setDroneScope(scope);
    const now = Date.now();
    const data = event.data.data;
    if (type === "COR3_WS_DRONE_NOT_SENT") {
      const pending = _dronePendingAction;
      if (!pending || pending.confirmed || pending.action !== event.data.action || pending.requestId !== event.data.requestId ||
          !sameDroneScope(pending.scope, scope)) return;
      _clearDronePending();
      lastDroneOptionsRead = null;
      scheduleDroneOptionsRefresh(DRONE_PENDING_TIMEOUT_MS);
    } else if (type === "COR3_WS_DRONE_OPTIONS") {
      if (!data || typeof data !== "object" || Array.isArray(data)) return;
      const at = Number.isFinite(event.data.at) ? event.data.at : now;
      if (at > now || now - at >= 60000 || (lastDroneOptionsRead?.at <= now && at < lastDroneOptionsRead.at) ||
          (_dronePendingAction && at < _dronePendingAction.requestedAt)) return;
      const optionsRead = { ...scope, at, data, stored: false };
      lastDroneOptionsRead = optionsRead;
      expeditionLog("drone-options");
      const confirmed = reconcileDronePending(scope, data);
      Cor3CenterStore.set({
        droneData: data, droneDataUpdatedAt: at, droneOptionsReadError: null,
        ...(confirmed ? { droneWarning: "" } : {})
      }).then(() => {
        if (!currentDroneScope(scope) || lastDroneOptionsRead !== optionsRead) return;
        optionsRead.stored = true;
        checkAutoDroneDecide(data, optionsRead, at);
        checkAutoDrone();
      }, () => {
        if (lastDroneOptionsRead === optionsRead) lastDroneOptionsRead = null;
      });
    } else if (type === "COR3_WS_DRONE_MISSION") {
      lastDroneOptionsRead = null;
      Cor3CenterStore.set({ droneMissionData: data, droneMissionUpdatedAt: now });
      scheduleDroneOptionsRefresh(2e3);
    } else if (type === "COR3_WS_DRONE_UPDATE") {
      const reportedId=droneId(data?.droneId);
      const pending=_dronePendingAction;
      const currentId=droneId(lastDroneOptionsRead?.data?.drone?.id)??pending?.droneId;
      const otherDrone=reportedId&&currentId&&reportedId!==currentId;
      const repaired=data?.repaired===true;
      if (repaired && pending?.action==="repair" && sameDroneScope(pending.scope,scope) &&
          (!pending.droneId||reportedId===pending.droneId)) {
        _clearDronePending();
        Cor3CenterStore.set({droneWarning:""}).catch(()=>{});
      }
      if (otherDrone) return;
      const durability=Number.isFinite(data?.durability)&&data.durability>=0?data.durability:null;
      const healthChanged=durability!==null||repaired;
      if (healthChanged) lastDroneOptionsRead=null;
      if (repaired) {
        refusedAutoLaunch = null;
        _droneRateLimit = null;
      }
      // A delta can update the view but a newer full options read takes precedence.
      Cor3CenterStore.get("droneData", (local) => {
        if (!sameDroneScope(scope, networkScope())) return;
        const options = local.droneData;
        const cachedId=droneId(options?.drone?.id);
        if (options?.drone && healthChanged && !lastDroneOptionsRead &&
            (!reportedId||!cachedId||reportedId===cachedId)) {
          options.drone = {
            ...options.drone,
            ...(durability!==null ? { durability } : {}),
            ...(repaired ? { isRepairing: false } : {})
          };
          Cor3CenterStore.set({ droneData: options, droneDataUpdatedAt: now });
        }
        scheduleDroneOptionsRefresh(1500);
      });
    } else if (type === "COR3_WS_DRONE_LAUNCHED") {
      acknowledgeDroneLaunch(scope, data, event.data.requestId);
    } else if (type === "COR3_WS_DRONE_COMPLETED") {
      if (typeof data?.missionId !== "string" || !data.missionId) return;
      const pending = _dronePendingAction;
      const flight=droneFlight(data,true);
      const started=typeof data.startedAt==='string'?Date.parse(data.startedAt):data.startedAt;
      // If the launch reply was lost, a completion requires both the full
      // target and a start within this attempt. A bare mission ID is not proof.
      const confirmed = pending?.action === "launch" && sameDroneScope(pending.scope,scope) &&
        matchesDroneLaunch(pending,flight) && flight.id===data.missionId &&
        (pending.confirmed ? pending.missionId===data.missionId :
          !!flight.droneId && flight.droneId===pending.droneId && !!flight.missionConfigId && !!flight.locationConfigId &&
          Number.isFinite(started) && started>=pending.requestedAt && started<=now);
      rememberDroneFlight(data.missionId);
      if (confirmed) _clearDronePending();
      if (autoDroneClaim?.id === data.missionId && autoDroneClaim.claimed) return;
      lastDroneOptionsRead = null;
      Cor3CenterStore.set({ droneCompleted: data, droneCompletedUpdatedAt: now,
        ...(confirmed ? { droneWarning: "" } : {}) }).then(() => {
        if (currentDroneScope(scope)) checkAutoDrone(true);
      }, () => {});
      scheduleDroneOptionsRefresh(1500);
    } else if (type === "COR3_MAIL_CLAIMED") {
      const sourceId = event.data.sourceId;
      if (typeof sourceId !== "string" || !sourceId || event.data.assumed === true) return;
      Cor3CenterStore.get("droneCompleted", (local) => {
        if (!currentDroneScope(scope) || local.droneCompleted?.missionId !== sourceId) return;
        autoDroneClaim = { id: sourceId, claimed: true };
        stopDroneClaimCheck();
        Cor3CenterStore.remove("droneCompleted").catch(() => {});
        scheduleDroneOptionsRefresh(1500);
      });
    } else if (type === "COR3_WS_DRONE_EVENT") {
      checkAutoDroneDecide(data, null, Number.isFinite(event.data.at) ? event.data.at : now);
    } else if (type === "COR3_WS_DRONE_REPAIR") {
      acknowledgeDroneRepair(scope, data);
    } else if (type === "COR3_WS_DRONE_ARCHIVED") {
      const arcData = data || {};
      const items = Array.isArray(arcData.items) ? arcData.items : [];
      Cor3CenterStore.get("droneArchivedData", (prev) => {
        if (!sameDroneScope(scope, networkScope())) return;
        let mergedItems = items;
        if (prev.droneArchivedData && Array.isArray(prev.droneArchivedData.items) && prev.droneArchivedData.items.length > 0) {
          const seen = new Set(prev.droneArchivedData.items.map((i) => i.id));
          mergedItems = prev.droneArchivedData.items.concat(items.filter((i) => !seen.has(i.id)));
        }
        Cor3CenterStore.set({
          droneArchivedData: Object.assign({}, arcData, { items: mergedItems }),
          droneArchivedUpdatedAt: now
        });
      });
    } else if (type === "COR3_WS_DRONE_ERROR") {
      if (event.data.action === "get.options") {
        const raw = event.data.error?.code || event.data.error?.message;
        const code = typeof raw === "string" && /^[A-Za-z][A-Za-z0-9_. -]{0,79}$/.test(raw) ? raw : "GAME_ERROR";
        Cor3CenterStore.set({ droneOptionsReadError: { documentId: scope.documentId, at: now, code } }).catch(() => {});
      } else {
      handleDroneError(event.data.action, event.data.error, event.data.requestId);
      }
    }
  });
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      if(sender?.id!==chrome.runtime.id)return;
      if(request?.centerExpectedDocumentId!==undefined&&request.centerExpectedDocumentId!==Cor3Automation.contentDocumentId)return;
      if(request?.centerIdentityDocumentId!==undefined&&request.centerIdentityDocumentId!==globalThis.Cor3CenterIdentity?.snapshot()?.documentId)return;
      // Route only this listener's action protocol; bridge type messages have their own validator.
      if (!request || Object.prototype.hasOwnProperty.call(request, "type") || !["requestDroneOptions","launchDrone","claimDrone","repairDrone","resolveDroneEvent","requestDroneArchived"].includes(request.action)) return;
      if (request && /^cor3Master/.test(request.action || "")) return;
      const threeRequest=['toggleDecryptSolver','toggleIceWallSolver','toggleSimpleDecryptSolver'].includes(request.action);
      if (!(threeRequest ? (request.solverExpectedDocumentId===Cor3Automation.contentDocumentId && (request.enabled===false || Cor3ThreeAutomation.allowed())) : Cor3Automation.permitsRequest(request))) {
        sendResponse({ success: false, ok: false, error: "Helper-only mode is paused. Enable automation and refresh this game page before changing game state." });
        return;
      }
    if (request.action === "requestDroneOptions") {
      window.postMessage({ type: "COR3_REQUEST_DRONE_OPTIONS" }, "*");
      sendResponse({ success: true });
    } else if (request.action === "launchDrone") {
      window.postMessage({ type: "COR3_LAUNCH_DRONE", locationConfigId: request.locationConfigId, missionConfigId: request.missionConfigId }, "*");
      sendResponse({ success: true });
    } else if (request.action === "claimDrone") {
      window.postMessage({ type: "COR3_CHECK_MAIL", source: "DRONE_MISSION", sourceId: request.missionId, forceManual: true }, "*");
      sendResponse({ success: true });
    } else if (request.action === "repairDrone") {
      window.postMessage({ type: "COR3_REPAIR_DRONE", targetDurability: request.targetDurability }, "*");
      sendResponse({ success: true });
    } else if (request.action === "resolveDroneEvent") {
      window.postMessage({ type: "COR3_RESOLVE_DRONE_EVENT", missionId: request.missionId, eventId: request.eventId, optionId: request.optionId }, "*");
      sendResponse({ success: true });
    } else if (request.action === "requestDroneArchived") {
      window.postMessage({ type: "COR3_REQUEST_DRONE_ARCHIVED", cursor: request.cursor || null, limit: request.limit || 20 }, "*");
      sendResponse({ success: true });
    }
  });
  function pollDroneOptions(force = false) {
    if (!isContextValid() || !cor3AutomationAllowed()) return;
    const scope = networkScope();
    if (!scope) return;
    const needsOptions = () => {
      const age = Date.now() - (lastDroneOptionsRead?.at || 0);
      return (force || lastDroneOptionsRead?.accountId !== scope.accountId || lastDroneOptionsRead?.documentId !== scope.documentId ||
        age < 0 || age >= 60000) && !(_droneRateLimit?.scope?.accountId === scope.accountId &&
        _droneRateLimit.scope.documentId === scope.documentId && Date.now() < _droneRateLimit.until);
    };
    if (!needsOptions()) return;
    Cor3CenterStore.get("autoDrone", (settings) => {
      const cfg = settings.autoDrone || {};
      const current = networkScope();
      if ((!cfg.enabled && !(cfg.decideWhenManual === true && cfg.autoDecide !== false)) || cfg.paused || !cor3AutomationAllowed() || current?.accountId !== scope.accountId || current?.documentId !== scope.documentId || !needsOptions()) return;
      window.postMessage({ type: "COR3_REQUEST_DRONE_OPTIONS" }, "*");
    });
  }
  setInterval(pollDroneOptions, 6e4);
  Cor3CenterStore.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.autoDrone) return;
    const { oldValue, newValue } = changes.autoDrone;
    autoDroneInProgress = false;
    if (newValue?.paused || newValue?.autoClaim === false) stopDroneClaimCheck();
    const pending = _dronePendingAction;
    if (pending && !pending.confirmed && currentDroneScope(pending.scope)) {
      // The transport, not the settings listener, can prove that a queued action never left.
      window.postMessage({ type: "COR3_CANCEL_UNSENT_DRONE_MUTATION", requestId: pending.requestId }, location.origin);
    }
    if (!newValue?.enabled || newValue.paused) {
      if (!newValue?.paused && newValue?.decideWhenManual === true && newValue.autoDecide !== false &&
          (!oldValue?.decideWhenManual || oldValue?.paused || oldValue?.autoDecide === false)) pollDroneOptions(true);
      if (!newValue?.paused && newValue?.autoClaim !== false && (oldValue?.autoClaim === false || oldValue?.paused)) checkAutoDrone(true);
      return;
    }
    if (!oldValue?.enabled || oldValue.paused) pollDroneOptions(true);
    else checkAutoDrone();
  });
  setTimeout(pollDroneOptions, 6e3);

  // src/content/stash-sort.js
  init_helpers();
  var RARITY_ORDER = {
    QUEST: 0,
    LEGENDARY: 1,
    EPIC: 2,
    SUPERRARE: 3,
    RARE: 4,
    COMMON: 5
  };
  var MOVE_TIMEOUT_MS = 9e3;
  var MOVE_GAP_MS = 220;
  var PROGRESS_KEY = "stashSortProgress";
  var _sorting2 = false, warehouseSaleInProgress = false;
  function setStashSortRunning(active) {
    if (_sorting2 === active) return;
    _sorting2 = active;
    window.postMessage({type:'COR3_REWARD_LOCAL_SORTING',active},location.origin);
    if (!active) expeditionMailbox?.wake();
  }
  function log2() {
    var args = Array.prototype.slice.call(arguments);
    args.unshift("[COR3 Helper] StashSort:");
    console.log.apply(console, args);
  }
  function setProgress(p) {
    Cor3CenterStore.set({ [PROGRESS_KEY]: {...p,documentId:networkScope()?.documentId,updatedAt:Date.now()} });
  }
  function finishProgress(p) {
    const finishedAt=Date.now();
    Cor3CenterStore.set({ [PROGRESS_KEY]: {...p,documentId:networkScope()?.documentId,updatedAt:finishedAt,finishedAt}, stashSorting: false });
  }
  function rarityRank(tier) {
    return RARITY_ORDER[String(tier || "COMMON").toUpperCase()] ?? 6;
  }
  function compareItems(a, b) {
    const ra = rarityRank(a.tier);
    const rb = rarityRank(b.tier);
    if (ra !== rb) return ra - rb;
    const na = String(a.name || a.shortName || "");
    const nb = String(b.name || b.shortName || "");
    const byName = na.localeCompare(nb, void 0, { sensitivity: "base" });
    if (byName !== 0) return byName;
    return String(a.id || "").localeCompare(String(b.id || ""));
  }
  function baseDims(item) {
    let w = Math.max(1, Number(item.width) || 1);
    let h = Math.max(1, Number(item.height) || 1);
    if (item.rotated) {
      const t = w;
      w = h;
      h = t;
    }
    return { w, h };
  }
  function canonicalDims(item, gw) {
    const b = baseDims(item);
    if (b.w <= gw) return { w: b.w, h: b.h, rotated: false };
    if (item.canRotate && b.h <= gw) return { w: b.h, h: b.w, rotated: true };
    return null;
  }
  function makeGrid(w, h) {
    const rows = [];
    for (let y = 0; y < h; y++) rows.push(new Array(w).fill(null));
    return rows;
  }
  function canPlace(grid, x, y, w, h, gw, gh) {
    if (x < 0 || y < 0 || x + w > gw || y + h > gh) return false;
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        if (grid[yy][xx] !== null) return false;
      }
    }
    return true;
  }
  function place(grid, x, y, w, h, id) {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) grid[yy][xx] = id;
    }
  }
  function clearRect(grid, x, y, w, h, id) {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        if (grid[yy] && grid[yy][xx] === id) grid[yy][xx] = null;
      }
    }
  }
  function layoutCompact(items, gw, gh) {
    const grid = makeGrid(gw, gh);
    const result = [];
    const sorted = items.slice().sort(compareItems);
    for (const item of sorted) {
      const b = baseDims(item);
      let placement = null;
      for (let y = 0; y <= gh - b.h && !placement; y++) {
        for (let x = 0; x <= gw - b.w; x++) {
          if (canPlace(grid, x, y, b.w, b.h, gw, gh)) {
            placement = { x, y, w: b.w, h: b.h, rotated: false };
            break;
          }
        }
      }
      if (!placement && item.canRotate && b.w !== b.h) {
        const rw = b.h, rh = b.w;
        for (let y = 0; y <= gh - rh && !placement; y++) {
          for (let x = 0; x <= gw - rw; x++) {
            if (canPlace(grid, x, y, rw, rh, gw, gh)) {
              placement = { x, y, w: rw, h: rh, rotated: true };
              break;
            }
          }
        }
      }
      if (!placement) {
        return { ok: false, reason: "Not enough warehouse rows for the compact layout (item: " + (item.name || item.id) + ")." };
      }
      place(grid, placement.x, placement.y, placement.w, placement.h, item.id);
      result.push({ id: item.id, x: placement.x, y: placement.y, w: placement.w, h: placement.h, rotated: placement.rotated });
    }
    return { ok: true, items: result };
  }
  function layoutSmart(items, gw, gh) {
    const byRarity = /* @__PURE__ */ new Map();
    for (const item of items) {
      const d = canonicalDims(item, gw);
      if (!d) {
        return { ok: false, reason: 'Item "' + (item.name || item.id) + '" cannot fit in the warehouse grid.' };
      }
      const tier = String(item.tier || "COMMON").toUpperCase();
      const typeKey = item.itemConfigId || (item.name || "") + "|" + tier;
      const groupKey = typeKey + "|" + d.w + "x" + d.h;
      if (!byRarity.has(tier)) byRarity.set(tier, /* @__PURE__ */ new Map());
      const byHeight = byRarity.get(tier);
      if (!byHeight.has(d.h)) byHeight.set(d.h, /* @__PURE__ */ new Map());
      const byGroup = byHeight.get(d.h);
      let group = byGroup.get(groupKey);
      if (!group) {
        group = {
          items: [],
          w: d.w,
          h: d.h,
          rotated: d.rotated,
          name: item.name || item.shortName || "",
          key: groupKey
        };
        byGroup.set(groupKey, group);
      }
      group.items.push(item);
    }
    const result = [];
    const rarityKeys = Array.from(byRarity.keys()).sort((a, b) => rarityRank(a) - rarityRank(b));
    let y = 0;
    for (const tier of rarityKeys) {
      const byHeight = byRarity.get(tier);
      const heights = Array.from(byHeight.keys()).sort((a, b) => b - a);
      for (const height of heights) {
        const groups = Array.from(byHeight.get(height).values());
        groups.sort((a, b) => compareItems(a.items[0], b.items[0]));
        let x = 0;
        for (const group of groups) {
          group.items.sort(compareItems);
          for (const item of group.items) {
            if (x + group.w > gw) {
              y += height;
              x = 0;
            }
            if (y + height > gh) {
              return {
                ok: false,
                reason: "Not enough warehouse rows for the smart layout. Required more than " + gh + " rows.",
                requiredRows: y + height
              };
            }
            result.push({
              id: item.id,
              x,
              y,
              w: group.w,
              h: group.h,
              rotated: group.rotated
            });
            x += group.w;
          }
        }
        y += height;
      }
    }
    return { ok: true, items: result, usedRows: y };
  }
  function computeMoves(stash, layoutItems) {
    const gw = Number(stash.gridWidth) || 12;
    const gh = Number(stash.usableRows) || 60;
    const stWidth = stash.sortingTable && Number(stash.sortingTable.width) || 15;
    const items = (stash.items || []).filter((it) => it && it.id && (!it.location || it.location === "stash"));
    const itemById = new Map(items.map((it) => [it.id, it]));
    const targetById = new Map(layoutItems.map((t) => [t.id, t]));
    const grid = makeGrid(gw, gh);
    const cur = /* @__PURE__ */ new Map();
    for (const it of items) {
      if (!targetById.has(it.id)) continue;
      const w = Number(it.width) || 1;
      const h = Number(it.height) || 1;
      const x = Number(it.x) || 0;
      const y = Number(it.y) || 0;
      cur.set(it.id, { x, y, w, h, rotated: !!it.rotated, location: "stash" });
      place(grid, x, y, w, h, it.id);
    }
    const placed = /* @__PURE__ */ new Set();
    for (const it of items) {
      const t = targetById.get(it.id);
      if (!t) continue;
      if (it.x === t.x && it.y === t.y && !!it.rotated === !!t.rotated) placed.add(it.id);
    }
    const staged = /* @__PURE__ */ new Map();
    const stagedEver = /* @__PURE__ */ new Map();
    const staging = { x: 0, y: 0, rowH: 0 };
    const moves = [];
    function nextStagingPosition(item) {
      let b = baseDims(item);
      let w = b.w, h = b.h, rotated = false;
      if (w > stWidth && item.canRotate) {
        w = b.h;
        h = b.w;
        rotated = true;
      }
      if (w > stWidth) throw new Error('Item "' + (item.name || item.id) + '" is too wide for the sorting table.');
      if (staging.x + w > stWidth) {
        staging.y += staging.rowH;
        staging.x = 0;
        staging.rowH = 0;
      }
      const pos = { x: staging.x, y: staging.y, rotated };
      staging.x += w;
      if (h > staging.rowH) staging.rowH = h;
      return pos;
    }
    function stageBlockers(t, selfId) {
      const blockers = /* @__PURE__ */ new Set();
      for (let yy = t.y; yy < t.y + t.h; yy++) {
        for (let xx = t.x; xx < t.x + t.w; xx++) {
          const occ = grid[yy] ? grid[yy][xx] : null;
          if (occ && occ !== selfId) blockers.add(occ);
        }
      }
      for (const blockerId of blockers) {
        if (placed.has(blockerId)) {
          const selfItem = itemById.get(selfId);
          return "Layout conflict: a placed item blocks " + (selfItem ? selfItem.name || selfItem.id : selfId) + ".";
        }
        if (staged.has(blockerId)) continue;
        const blocker = itemById.get(blockerId);
        if (!blocker) continue;
        const pos = nextStagingPosition(blocker);
        moves.push({ itemId: blockerId, location: "sorting_table", x: pos.x, y: pos.y, rotated: pos.rotated });
        const c = cur.get(blockerId);
        if (c) {
          clearRect(grid, c.x, c.y, c.w, c.h, blockerId);
          c.location = "sorting_table";
        }
        staged.set(blockerId, {
          target: targetById.get(blockerId),
          original: { x: blocker.x, y: blocker.y, rotated: !!blocker.rotated }
        });
        stagedEver.set(blockerId, {
          id: blockerId,
          original: { x: blocker.x, y: blocker.y, rotated: !!blocker.rotated }
        });
      }
      return null;
    }
    for (const t of layoutItems) {
      const it = itemById.get(t.id);
      if (!it) continue;
      const isStaged = staged.has(it.id);
      if (!isStaged && placed.has(it.id)) continue;
      const stageErr = stageBlockers(t, it.id);
      if (stageErr) return { ok: false, reason: stageErr };
      if (isStaged) staged.delete(it.id);
      const c = cur.get(it.id);
      if (c && c.location === "stash") {
        clearRect(grid, c.x, c.y, c.w, c.h, it.id);
      }
      moves.push({ itemId: it.id, location: "stash", x: t.x, y: t.y, rotated: t.rotated });
      place(grid, t.x, t.y, t.w, t.h, it.id);
      cur.set(it.id, { x: t.x, y: t.y, w: t.w, h: t.h, rotated: !!t.rotated, location: "stash" });
      placed.add(it.id);
    }
    for (const [id, s] of Array.from(staged.entries())) {
      const t = s.target;
      if (!t) continue;
      moves.push({ itemId: id, location: "stash", x: t.x, y: t.y, rotated: t.rotated });
      staged.delete(id);
    }
    return { ok: true, moves, stagedEver: Array.from(stagedEver.values()) };
  }
  function sendMove(move) {
    if (!cor3AutomationAllowed()) return Promise.resolve({ ok: false, error: "Automation paused." });
    return new Promise((resolve) => {
      let done = false;
      function cleanup() {
        window.removeEventListener("message", onMessage);
        clearTimeout(timer);
      }
      function finish(res) {
        if (done) return;
        done = true;
        cleanup();
        resolve(res);
      }
      function onMessage(evt) {
        if (evt.source !== window) return;
        const d = evt.data;
        if (!d || d.type !== "COR3_WS_STASH_MOVE") return;
        if (d.error) {
          finish({ ok: false, error: d.error.message || JSON.stringify(d.error) });
        } else {
          finish({ ok: true, data: d.data });
        }
      }
      window.addEventListener("message", onMessage);
      const timer = setTimeout(() => finish({ ok: false, error: "move.item timeout" }), MOVE_TIMEOUT_MS);
      window.postMessage({
        type: "COR3_STASH_MOVE_ITEM",
        itemId: move.itemId,
        location: move.location,
        x: move.x,
        y: move.y,
        rotated: !!move.rotated
      }, "*");
    });
  }
  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }
  async function executeMoves(mode, moves, stagedEver) {
    const total = moves.length;
    const inTable = /* @__PURE__ */ new Set();
    const originalById = new Map((stagedEver || []).map((s) => [s.id, s.original]));
    setProgress({ mode, phase: "moving", done: 0, total, text: "Moving 0/" + total, startedAt: Date.now() });
    for (let i = 0; i < total; i++) {
      if (!isContextValid() || !cor3AutomationAllowed()) return { ok: false, error: "Sorting stopped. Check the sorting table before continuing." };
      const move = moves[i];
      setProgress({ mode, phase: "moving", done: i, total, text: "Moving " + (i + 1) + "/" + total, startedAt: Date.now() });
      const res = await sendMove(move);
      if (!res.ok) {
        for (const id of Array.from(inTable)) {
          const orig = originalById.get(id);
          if (!orig) continue;
          await sendMove({
            itemId: id,
            location: "stash",
            x: orig.x,
            y: orig.y,
            rotated: orig.rotated
          }).catch(() => {
          });
        }
        return { ok: false, error: res.error };
      }
      if (move.location === "sorting_table") inTable.add(move.itemId);
      else inTable.delete(move.itemId);
      if (MOVE_GAP_MS > 0) await sleep(MOVE_GAP_MS);
    }
    return { ok: true };
  }
  async function runOfficialSort(step,wait){
    const state=await step('get.state');
    if(state.open){
      await step('close.sorting-table');
      await wait(5000);
      if((await step('get.state')).open)throw Error('STASH_TABLE_OPEN');
    }
    await step('sort');
  }
  function startOfficialSort(scope){
    const startedAt=Date.now();
    const valid=()=>sameRecoveryScope(scope,networkScope())&&cor3AutomationAllowed()&&isContextValid()&&
      !_autoJobsActive&&!globalThis.Cor3PageBusy?.()&&!network().snapshot().active;
    if(!scope||!valid())return {ok:false};
    setStashSortRunning(true);
    const progress={mode:'official',startedAt,done:0,total:1,documentId:scope.documentId,updatedAt:startedAt};
    const step=action=>new Promise((resolve,reject)=>{
      if(!valid())return reject(Error('STASH_SCOPE_CHANGED'));
      const id='relay-sort-'+crypto.randomUUID();
      const stop=()=>{clearTimeout(timer);window.removeEventListener('message',onReply);};
      function onReply({source,origin,data}){
        if(source!==window||origin!==location.origin||data?.type!=='COR3_OFFICIAL_SORT_REPLY'||data.id!==id)return;
        stop();
        if(data.ok===true&&sameRecoveryScope(scope,networkScope()))resolve(data);
        else reject(Error('STASH_UNCONFIRMED'));
      }
      const timer=setTimeout(()=>{stop();reject(Error('STASH_UNCONFIRMED'));},action==='sort'?122000:17000);
      window.addEventListener('message',onReply);
      window.postMessage({type:'COR3_OFFICIAL_SORT_STEP',action,id},location.origin);
    });
    void (async()=>{
      let ok=false;
      try{
        await Cor3CenterStore.set({stashSorting:true,stashSortNotice:null,stashSortProgress:{...progress,phase:'sorting'}});
        await runOfficialSort(step,ms=>new Promise(resolve=>setTimeout(resolve,ms)));
        ok=true;
      }catch{runtimeLog?.log('stash.sort.unconfirmed','Warehouse sort unconfirmed',null,'warn');}
      finally{
        setStashSortRunning(false);
        if(sameRecoveryScope(scope,networkScope()))finishProgress({...progress,phase:ok?'done':'error',done:ok?1:0,error:!ok});
      }
    })();
    return {ok:true};
  }
  async function startStashSort(mode) {
    const sortScope=networkScope();
    if (!cor3AutomationAllowed()) return { ok: false, error: "Automation paused. Refresh after enabling to resume." };
    const requestedMode = mode === "smart" ? "smart" : "compact";
    if (_sorting2) return { ok: false, error: "A sort is already running." };
    const local = await new Promise((r) => Cor3CenterStore.get(["stashData", "stashSorting"], r));
    if (_sorting2 || warehouseSaleInProgress || local?.stashSorting) return { ok: false, error: "A sort is already running." };
    if(mode==='official')return startOfficialSort(sortScope);
    const stash = local ? local.stashData : null;
    if (!stash || !Array.isArray(stash.items)) {
      return { ok: false, error: "No stash data yet \u2014 refresh the inventory first." };
    }
    if (stash.sortingTable && Array.isArray(stash.sortingTable.items) && stash.sortingTable.items.length > 0) {
      return { ok: false, error: "The sorting table is not empty. Close the warehouse window to return those items first." };
    }
    const gw = Number(stash.gridWidth) || 12;
    const gh = Number(stash.usableRows) || 60;
    const items = stash.items.filter((it) => it && it.id && (!it.location || it.location === "stash"));
    if (items.length === 0) return { ok: false, error: "No items to sort." };
    setStashSortRunning(true);
    Cor3CenterStore.set({ stashSorting: true });
    Cor3CenterStore.remove("stashSortNotice");
    setProgress({ mode: requestedMode, phase: "planning", done: 0, total: 0, text: "Planning layout\u2026", startedAt: Date.now() });
    try {
      let layout;
      let fallback = false;
      let notice = null;
      if (requestedMode === "smart") {
        layout = layoutSmart(items, gw, gh);
        if (!layout.ok) {
          const smartReason = layout.reason;
          const smartRows = layout.requiredRows;
          const compactLayout = layoutCompact(items, gw, gh);
          if (compactLayout.ok) {
            layout = compactLayout;
            fallback = true;
            notice = smartRows ? "Smart layout needs at least " + smartRows + " rows (max " + gh + ") \u2014 used Compact layout instead." : "Smart layout could not fit (" + smartReason + ") \u2014 used Compact layout instead.";
            log2("smart layout rejected; falling back to compact:", notice);
          } else {
            const msg = smartRows ? "Smart layout needs at least " + smartRows + " rows (max " + gh + "), and the compact fallback also does not fit." : smartReason + " The compact fallback also does not fit.";
            log2("layout rejected:", msg);
            finishProgress({ mode: requestedMode, phase: "error", done: 0, total: 0, text: msg, error: msg, startedAt: Date.now() });
            setStashSortRunning(false);
            return { ok: false, error: msg };
          }
        }
      } else {
        layout = layoutCompact(items, gw, gh);
        if (!layout.ok) {
          log2("layout rejected:", layout.reason);
          finishProgress({ mode: requestedMode, phase: "error", done: 0, total: 0, text: layout.reason, error: layout.reason, startedAt: Date.now() });
          setStashSortRunning(false);
          return layout;
        }
      }
      if (notice) {
        Cor3CenterStore.set({ stashSortNotice: notice });
      }
      const plan = computeMoves(stash, layout.items);
      if (!plan.ok) {
        finishProgress({ mode: requestedMode, phase: "error", done: 0, total: 0, text: plan.reason, error: plan.reason, startedAt: Date.now() });
        setStashSortRunning(false);
        return plan;
      }
      const fallbackSuffix = fallback ? " (Compact fallback)" : "";
      if (plan.moves.length === 0) {
        finishProgress({ mode: requestedMode, phase: "done", done: 0, total: 0, text: "Warehouse is already sorted." + fallbackSuffix, startedAt: Date.now() });
        setStashSortRunning(false);
        window.postMessage({ type: "COR3_REQUEST_STASH" }, "*");
        return { ok: true, moves: 0, fallback, notice };
      }
      log2("plans", plan.moves.length, "move(s) for", requestedMode, "layout", fallback ? "(compact fallback)" : "");
      executeMoves(requestedMode, plan.moves, plan.stagedEver).then((result) => {
        setStashSortRunning(false);
        if (!result.ok) {
          finishProgress({ mode: requestedMode, phase: "error", done: 0, total: plan.moves.length, text: "Sorting failed: " + result.error + fallbackSuffix, error: result.error, startedAt: Date.now() });
          log2("sort failed:", result.error);
        } else {
          finishProgress({ mode: requestedMode, phase: "done", done: plan.moves.length, total: plan.moves.length, text: "Sorted " + items.length + " item(s) in " + plan.moves.length + " move(s)." + fallbackSuffix, startedAt: Date.now() });
          log2("sort complete");
        }
        window.postMessage({ type: "COR3_REQUEST_STASH" }, "*");
      }).catch((e) => {
        setStashSortRunning(false);
        const msg = e && e.message ? e.message : String(e);
        finishProgress({ mode: requestedMode, phase: "error", done: 0, total: plan.moves.length, text: "Sorting failed: " + msg + fallbackSuffix, error: msg, startedAt: Date.now() });
        log2("sort exception:", msg);
        window.postMessage({ type: "COR3_REQUEST_STASH" }, "*");
      });
      return { ok: true, moves: plan.moves.length, fallback, notice };
    } catch (e) {
      setStashSortRunning(false);
      const msg = e && e.message ? e.message : String(e);
      finishProgress({ mode: requestedMode, phase: "error", done: 0, total: 0, text: "Sorting failed: " + msg, error: msg, startedAt: Date.now() });
      log2("sort exception:", msg);
      window.postMessage({ type: "COR3_REQUEST_STASH" }, "*");
      return { ok: false, error: msg };
    }
  }
  if (isContextValid()) {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      if(sender?.id!==chrome.runtime.id)return;
      if(request?.centerExpectedDocumentId!==undefined&&request.centerExpectedDocumentId!==Cor3Automation.contentDocumentId)return;
      if(request?.centerIdentityDocumentId!==undefined&&request.centerIdentityDocumentId!==globalThis.Cor3CenterIdentity?.snapshot()?.documentId)return;
      // Route only this listener's action protocol; bridge type messages have their own validator.
      if (!request || Object.prototype.hasOwnProperty.call(request, "type") || !["sortStash"].includes(request.action)) return;
      if (request && /^cor3Master/.test(request.action || "")) return;
      const threeRequest=['toggleDecryptSolver','toggleIceWallSolver','toggleSimpleDecryptSolver'].includes(request.action);
      if (!(threeRequest ? (request.solverExpectedDocumentId===Cor3Automation.contentDocumentId && (request.enabled===false || Cor3ThreeAutomation.allowed())) : Cor3Automation.permitsRequest(request))) {
        sendResponse({ success: false, ok: false, error: "Helper-only mode is paused. Enable automation and refresh this game page before changing game state." });
        return;
      }
      if (request && request.action === "sortStash") {
        const mode = request.mode === "official" ? "official" : request.mode === "smart" ? "smart" : "compact";
        startStashSort(mode).then((res) => {
          try {
            sendResponse(res);
          } catch (e) {
          }
        });
        return true;
      }
    });
  }
  window.__cor3StartStashSort = function(mode) {
    return startStashSort(mode === "smart" ? "smart" : "compact");
  };

  // src/content/auto-refresh.js
  init_helpers();
  init_auto_update_markets();
  init_auto_send();
  var autoRefreshSettings = { home_jobs: false, dark_jobs: false, soyuz_jobs: false, usol_jobs: false };
  var autoRefreshExpiredRetryAt = { home_jobs: 0, dark_jobs: 0, soyuz_jobs: 0, usol_jobs: 0 };
  function setAutoRefreshSettings(v) {
    autoRefreshSettings = v || {};
    syncMarketPolling();
  }
  try {
    Cor3CenterStore.get("autoRefresh", (data) => {
      if (data.autoRefresh) setAutoRefreshSettings(data.autoRefresh);
    });
  } catch (e) {
  }
  try {
    Cor3CenterStore.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.autoRefresh) {
        setAutoRefreshSettings(changes.autoRefresh.newValue);
      }
      if (area === "local" && changes.autoUpdateMarkets !== void 0) {
        const wasOff = !_autoUpdateMarkets;
        setAutoUpdateMarkets(changes.autoUpdateMarkets.newValue !== false);
        if (_autoUpdateMarkets && wasOff) _initAutoUpdateMarketsTimer();
      }
      if (area === "local") {
        const marketKeyMap = { marketData: "home_jobs", darkMarketData: "dark_jobs", soyuzMarketData: "soyuz_jobs", usolMarketData: "usol_jobs" };
        for (const [storageKey, refreshKey] of Object.entries(marketKeyMap)) {
          if (changes[storageKey] && changes[storageKey].newValue) {
            const resetAt = changes[storageKey].newValue.nextJobsResetAt;
            if (resetAt && new Date(resetAt).getTime() > Date.now()) {
              autoRefreshExpiredRetryAt[refreshKey] = 0;
            }
          }
        }
        if (changes.cor3_console_logs && changes.cor3_console_logs.newValue) {
          const rows = changes.cor3_console_logs.newValue;
          const batchSize = rows.at(-1)?.batchSize;
          const oldLen = (changes.cor3_console_logs.oldValue || []).length;
          const newEntries = Number.isInteger(batchSize) && batchSize > 0 && batchSize <= 128
            ? rows.slice(-batchSize) : rows.slice(oldLen);
          const bgPopupEntries = newEntries.filter((e) => e.source !== "content");
          if (bgPopupEntries.length > 0) {
            try {
              for (const e of bgPopupEntries) {
                cor3LogEntry("ext-console", "[" + (e.source || "unknown") + "] " + (e.args || ""), e.level || "log");
              }
            } catch (err) {
            }
          }
        }
      }
    });
  } catch (e) {
  }
  const pinnedMarketKeys = Object.freeze({
    usol: 'usolMarketDataSummaryV1', soyuz: 'soyuzMarketDataSummaryV1',
    dark: 'darkMarketDataSummaryV1', home: 'marketDataSummaryV1'
  });
  let pinnedMarketChecking = false;
  function canCheckPinnedMarkets() {
    if (_autoUpdateMarkets || _seqRefreshRunning || _autoJobsActive || !_initialFetchDone ||
        navigator.onLine === false || !cor3AutomationAllowed() || !isContextValid()) return false;
    const q = network().snapshot();
    return q.active !== 'pinned-market' && !q.queued.includes('pinned-market');
  }
  async function checkAutoRefresh() {
    if (pinnedMarketChecking) return;
    const now = Date.now();
    const names = Object.keys(pinnedMarketKeys).filter(name =>
      autoRefreshSettings[name + '_jobs'] === true && now >= (autoRefreshExpiredRetryAt[name + '_jobs'] || 0));
    if (!names.length || !canCheckPinnedMarkets()) return;
    const scope = networkScope();
    if (!scope) return;
    const generation = Cor3Automation.snapshot().generation;
    const sameOwner = () => {
      const current = networkScope();
      return Cor3Automation.validRun(generation) &&
        current?.accountId === scope.accountId && current?.documentId === scope.documentId;
    };
    pinnedMarketChecking = true;
    try {
      const data = await Cor3CenterStore.get(names.map(name => pinnedMarketKeys[name]));
      if (!sameOwner() || !canCheckPinnedMarkets()) return;
      const checkedAt = Date.now();
      const order = names.filter(name => {
        const resetAt = data[pinnedMarketKeys[name]]?.nextJobsResetAt;
        return autoRefreshSettings[name + '_jobs'] === true && typeof resetAt === 'string' && Date.parse(resetAt) <= checkedAt;
      });
      if (!order.length) return;
      // Queue state owns the busy indicator. A refused or cancelled ticket spends no early retry.
      queueMarketRefresh({type:'COR3_REFRESH_ALL_MARKETS_SEQ',order},'pinned-market',undefined,()=>{
        if (!sameOwner() || _autoUpdateMarkets || _autoJobsActive || navigator.onLine === false ||
            order.some(name => autoRefreshSettings[name+'_jobs'] !== true)) throw Error('PINNED_MARKET_READ_REVOKED');
        for (const name of order) autoRefreshExpiredRetryAt[name + '_jobs'] = Date.now() + 60000;
      });
    } catch {
      // The failed or revoked read leaves existing data and queue state untouched.
    } finally { pinnedMarketChecking = false; }
  }
  var autoRefreshIntervalId = null;
  let marketPollMode = null, lastMarketPoll = 0, lastMarketPulse = Date.now();
  function syncMarketPolling() {
    const pinned = Object.keys(pinnedMarketKeys).some(name => autoRefreshSettings[name + '_jobs'] === true);
    const mode = cor3AutomationAllowed() ? (_autoUpdateMarkets ? 'all' : pinned ? 'pinned' : null) : null;
    if (mode === marketPollMode) return;
    if (autoRefreshIntervalId !== null) clearInterval(autoRefreshIntervalId);
    marketPollMode = mode;
    lastMarketPoll = Date.now();
    autoRefreshIntervalId = null;
    if (!mode) return;
    const interval = setInterval(() => {
      if (autoRefreshIntervalId !== interval) return;
      lastMarketPoll = Date.now();
      if (mode === 'all') void checkMarketRefreshClock();
      else void checkAutoRefresh();
    }, 30000);
    autoRefreshIntervalId = interval;
  }

  // src/content/solvers.js
  var decryptSolverInjected = false;
  function injectDecryptSolver() {
    const epoch = lifecycleScheduler.capture('decrypt');
    if (!lifecycleScheduler.valid('decrypt', epoch) || decryptSolverInjected) return;
    decryptSolverInjected = true;
    lifecycleScheduler.prepare('decrypt').then(ticket => {
      if (!lifecycleScheduler.valid('decrypt', epoch)) return;
      if (!ticket) { decryptSolverInjected = false; return; }
      const script = document.createElement('script');
      script.dataset.cor3LifecycleTicket = ticket;
      script.src = chrome.runtime.getURL('decrypt-solver.js');
      script.onload = () => script.remove();
      script.onerror = () => { script.remove(); if (lifecycleScheduler.valid('decrypt', epoch)) decryptSolverInjected = false; };
      (document.head || document.documentElement).appendChild(script);
    });
  }
  function stopDecryptSolver() {
    lifecycleScheduler.stop('decrypt');
    decryptSolverInjected = false;
  }
  var dailyHackInjected = false;
  var dailyLifecycleTicket = null;
  var dailyLifecycleTicketEpoch = -1;
  var dailyLockOwner = null;
  var dailyEnabledEpoch = -1;
  function validDailyLifecycleMessage(data) {
    return !!data && typeof data.lifecycleTicket === "string" && data.lifecycleTicket === dailyLifecycleTicket && dailyValid(dailyLifecycleTicketEpoch);
  }
  function injectDailyHackSolver() {
    const epoch = lifecycleScheduler.capture('daily');
    if (!lifecycleScheduler.valid('daily', epoch) || dailyHackInjected) return;
    dailyHackInjected = true;
    lifecycleScheduler.prepare('daily').then(ticket => {
      if (!lifecycleScheduler.valid('daily', epoch)) return;
      if (!ticket) { dailyHackInjected = false; releaseDailyHackLock(); scheduleDailyHackCheck(Date.now()+300000,"solver_not_ready");return; }
      const script = document.createElement('script');
      script.dataset.cor3LifecycleTicket = ticket;
      script.src = chrome.runtime.getURL('daily-hack-solver.js');
      dailyLifecycleTicket = ticket;
      dailyLifecycleTicketEpoch = epoch;
      script.onload = () => script.remove();
      script.onerror = () => { script.remove(); if (lifecycleScheduler.valid('daily', epoch)){dailyHackInjected=false;releaseDailyHackLock();scheduleDailyHackCheck(Date.now()+300000,"solver_load_failed");} };
      (document.head || document.documentElement).appendChild(script);
    });
  }
  function stopDailyHackSolver() {
    const task = dailyNetworkTask;
    const owner = dailyLockOwner;
    dailyLifecycleTicket = null;
    _dailyHackStartInProgress = false;
    clearDailyHackTimer();
    lifecycleScheduler.stop('daily');
    dailyHackInjected = false;
    return acknowledgeDailyHackStop(dailyEpoch()).then(result => {
      if(result.success){
        releaseDailyHackLock(owner);
        if(task?.valid()) task.finish();
        if(dailyNetworkTask===task) dailyNetworkTask=null;
      }
      return result;
    }, () => ({success:false,stopConfirmed:false}));
  }
  function enableDailyHackCommand(reason, force) {
    lifecycleScheduler.enable("daily");
    const epoch = dailyEpoch();
    if (!dailyValid(epoch)) return false;
    if (dailyEnabledEpoch === epoch) return true;
    dailyEnabledEpoch = epoch;
    startDailyHackAutomation(reason, force);
    return true;
  }
  async function acknowledgeDailyHackStop(epoch) {
    const observation = await globalThis.Cor3ObservableControls.probe();
    if (epoch !== dailyEpoch()) return { success: false, cor3ObservableError: "AUTOMATION_SUPERSEDED" };
    const daily = observation && observation.daily;
    const confirmed = daily && daily.state === "stopped" && daily.evidence === "observed-local-lifecycle" &&
      daily.guardClosed === true && daily.queuesInvalidated === true && daily.activeRunsAborted === true && daily.isolatedSchedulerClosed === true;
    return { success: !!confirmed, stopConfirmed: !!confirmed };
  }
  var iceWallSolverInjected = false;
  function injectIceWallSolver() {
    const epoch = lifecycleScheduler.capture('ice');
    if (!lifecycleScheduler.valid('ice', epoch) || iceWallSolverInjected) return;
    iceWallSolverInjected = true;
    lifecycleScheduler.prepare('ice').then(ticket => {
      if (!lifecycleScheduler.valid('ice', epoch)) return;
      if (!ticket) { iceWallSolverInjected = false; return; }
      const script = document.createElement('script');
      script.dataset.cor3LifecycleTicket = ticket;
      script.src = chrome.runtime.getURL('ice-wall-solver.js');
      script.onload = () => script.remove();
      script.onerror = () => { script.remove(); if (lifecycleScheduler.valid('ice', epoch)) iceWallSolverInjected = false; };
      (document.head || document.documentElement).appendChild(script);
    });
  }
  function stopIceWallSolver() {
    lifecycleScheduler.stop('ice');
    window.postMessage({ type: "COR3_STOP_ICE_WALL_SOLVER" }, "*");
    iceWallSolverInjected = false;
  }
  var simpleDecryptSolverInjected = false;
  function injectSimpleDecryptSolver() {
    const epoch = lifecycleScheduler.capture('simple');
    if (!lifecycleScheduler.valid('simple', epoch) || simpleDecryptSolverInjected) return;
    simpleDecryptSolverInjected = true;
    lifecycleScheduler.prepare('simple').then(ticket => {
      if (!lifecycleScheduler.valid('simple', epoch)) return;
      if (!ticket) { simpleDecryptSolverInjected = false; return; }
      const script = document.createElement('script');
      script.dataset.cor3LifecycleTicket = ticket;
      script.src = chrome.runtime.getURL('simple-decrypt-solver.js');
      script.onload = () => script.remove();
      script.onerror = () => { script.remove(); if (lifecycleScheduler.valid('simple', epoch)) simpleDecryptSolverInjected = false; };
      (document.head || document.documentElement).appendChild(script);
    });
  }
  function stopSimpleDecryptSolver() {
    lifecycleScheduler.stop('simple');
    simpleDecryptSolverInjected = false;
  }
  var autoJobSolverInjected = false, autoJobSolverPromise=null, autoJobTask=null,autoJobTaskStarted=false;
  function injectAutoJobSolver() {
    if(!cor3AutomationAllowed())return Promise.reject(Error('PAGE_AUTOMATION_PAUSED'));
    if(autoJobSolverPromise)return autoJobSolverPromise;
    autoJobSolverPromise=new Promise((resolve,reject)=>{
      const ticket=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
      let settled=false;const script=document.createElement('script');
      const finish=(ok)=>{if(settled)return;settled=true;clearTimeout(timer);window.removeEventListener('message',ready);script.remove();if(ok){autoJobSolverInjected=true;resolve();}else{autoJobSolverInjected=false;reject(Error('AUTO_JOB_ENGINE_UNAVAILABLE'));}};
      const ready=event=>{if(event.source===window&&event.origin===location.origin&&event.data?.type==='COR3_AUTOJOB_ENGINE_READY'&&event.data.ticket===ticket)finish(cor3AutomationAllowed());};
      const timer=setTimeout(()=>finish(false),10000);window.addEventListener('message',ready);
      script.src=chrome.runtime.getURL('auto-job-solver.js');script.dataset.cor3EngineTicket=ticket;script.onerror=()=>finish(false);(document.head||document.documentElement).appendChild(script);
    });
    autoJobSolverPromise.catch(()=>{autoJobSolverPromise=null;});return autoJobSolverPromise;
  }
  var autoValuableSellerInjected = false;
  function injectAutoValuableSeller() {
    if (!cor3AutomationAllowed()) return;
    if (autoValuableSellerInjected) return;
    autoValuableSellerInjected = true;
    const script = document.createElement("script");
    script.src = chrome.runtime.getURL("auto-valuable-seller.js");
    script.onload = () => script.remove();
    (document.head || document.documentElement).appendChild(script);
    console.log("[COR3 Helper] Auto Valuable Seller engine injected");
  }
  function ensureAntiAfkEnabled() {
    if (!cor3AutomationAllowed()) return;
    window.postMessage({ type: "COR3_ANTI_AFK_TOGGLE", enabled: true }, "*");
  }
  // Current-generation onReady below owns initial solver scheduling.

  // src/content/dom-tweaks.js
  function deleteBackgroundElements() {
    const backgroundElements = [
      "#app-background",
      "#glitch-background",
      "#video-glitch",
      "#video-waves"
    ];
    backgroundElements.forEach((selector) => {
      try {
        const element = document.querySelector(selector);
        if (element) {
          element.remove();
          console.log("[COR3 Helper] Deleted background element:", selector);
        }
      } catch (e) {
      }
    });
  }
  Cor3CenterStore.get("disableBackground", (result) => {
    if (result.disableBackground) {
      setTimeout(() => {
        deleteBackgroundElements();
      }, 1e3);
    }
  });
  var networkFogObserver = null;
  function isNetworkMapVisible() {
    const divs = document.querySelectorAll("div");
    for (const div of divs) {
      if (div.textContent.trim() === "Network map") return true;
    }
    return false;
  }
  function hideNetworkFogVideos() {
    const videos = document.querySelectorAll("video");
    videos.forEach((v) => {
      const src = v.getAttribute("src") || "";
      if (src.includes("/video/network-map/fog.mp4") || src.includes("/video/network-map/fog_layer_2.mp4")) {
        v.style.display = "none";
        v.pause();
        v.setAttribute("data-cor3-fog-hidden", "true");
      }
    });
  }
  function showNetworkFogVideos() {
    const hiddenVideos = document.querySelectorAll('[data-cor3-fog-hidden="true"]');
    hiddenVideos.forEach((v) => {
      v.style.display = "";
      v.removeAttribute("data-cor3-fog-hidden");
      v.play().catch(() => {
      });
    });
  }
  function startNetworkFogObserver() {
    if (networkFogObserver) return;
    networkFogObserver = new MutationObserver(() => {
      if (isNetworkMapVisible()) {
        hideNetworkFogVideos();
      }
    });
    networkFogObserver.observe(document.body, { childList: true, subtree: true });
  }
  function stopNetworkFogObserver() {
    if (networkFogObserver) {
      networkFogObserver.disconnect();
      networkFogObserver = null;
    }
  }
  Cor3CenterStore.get("disableNetworkFog", (result) => {
    if (result.disableNetworkFog) {
      setTimeout(() => {
        hideNetworkFogVideos();
        startNetworkFogObserver();
      }, 1e3);
    }
  });
  var COR3_NOTIF_LEFT_STYLE_ID = "cor3-notifications-left-style";
  function applyNotificationsLeft() {
    if (document.getElementById(COR3_NOTIF_LEFT_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = COR3_NOTIF_LEFT_STYLE_ID;
    style.textContent = `
        .Toastify__toast-container--bottom-right {
            left: 16px !important;
            right: auto !important;
            margin-bottom: 35px;
        }
        [data-component-name="NotificationsHistory"] {
            left: 0 !important;
            right: auto !important;
            align-items: flex-start;
        }
        [data-component-name="NotificationsHistory"] > button:first-of-type {
            transform: scaleX(-1);
            display: flex;
        }
        [data-component-name="NotificationsHistory"] .sticker-content {
            display: inline-block;
            transform: scaleX(-1);
        }
        [data-component-name="NotificationsHistory"] .go3673730358,
        [data-component-name="NotificationsHistory"] > div:last-child {
            border-top-left-radius: 0px;
            border-top-right-radius: 16px;
        }
    `;
    (document.head || document.documentElement).appendChild(style);
  }
  function removeNotificationsLeft() {
    const el = document.getElementById(COR3_NOTIF_LEFT_STYLE_ID);
    if (el) el.remove();
  }
  Cor3CenterStore.get("moveNotificationsLeft", (result) => {
    if (result.moveNotificationsLeft) {
      setTimeout(() => {
        applyNotificationsLeft();
      }, 1e3);
    }
  });

  // src/content/log-writers.js
  init_helpers();
  var _autoJobLogQueue = [];
  var _autoJobLogFlushTimer = null;
  var _autoJobLogFlushing = false;
  function _flushAutoJobLogs() {
    _autoJobLogFlushTimer = null;
    if (_autoJobLogFlushing || _autoJobLogQueue.length === 0 || !isContextValid()) return;
    _autoJobLogFlushing = true;
    const pending = _autoJobLogQueue.splice(0);
    Cor3CenterStore.get("autoJobsDebugLogs", (result) => {
      if (!isContextValid()) {
        _autoJobLogFlushing = false;
        return;
      }
      const logs = Array.isArray(result.autoJobsDebugLogs) ? result.autoJobsDebugLogs : [];
      for (const entry of pending) logs.push(entry);
      if (logs.length > 200) logs.splice(0, logs.length - 200);
      Cor3CenterStore.set({ autoJobsDebugLogs: logs }, () => {
        _autoJobLogFlushing = false;
        if (_autoJobLogQueue.length > 0) {
          _flushAutoJobLogs();
        }
      });
    });
  }
  function queueAutoJobLog(msg, level) {
    _autoJobLogQueue.push({ timestamp: (/* @__PURE__ */ new Date()).toISOString(), msg, level: level || "info" });
    if (!_autoJobLogFlushTimer && !_autoJobLogFlushing) {
      _autoJobLogFlushTimer = setTimeout(_flushAutoJobLogs, 100);
    }
    if (typeof cor3LogEntry === "function") cor3LogEntry("auto-jobs", msg, level || "info");
  }
  var _valuableLogQueue = [];
  var _valuableLogFlushTimer = null;
  var _valuableLogFlushing = false;
  function _flushValuableLogs() {
    _valuableLogFlushTimer = null;
    if (_valuableLogFlushing || _valuableLogQueue.length === 0 || !isContextValid()) return;
    _valuableLogFlushing = true;
    const pending = _valuableLogQueue.splice(0);
    Cor3CenterStore.get("valuableDebugLogs", (result) => {
      if (!isContextValid()) {
        _valuableLogFlushing = false;
        return;
      }
      const logs = Array.isArray(result.valuableDebugLogs) ? result.valuableDebugLogs : [];
      for (const entry of pending) logs.push(entry);
      if (logs.length > 200) logs.splice(0, logs.length - 200);
      Cor3CenterStore.set({ valuableDebugLogs: logs }, () => {
        _valuableLogFlushing = false;
        if (_valuableLogQueue.length > 0) {
          _flushValuableLogs();
        }
      });
    });
  }
  function queueValuableLog(msg, level) {
    _valuableLogQueue.push({ timestamp: (/* @__PURE__ */ new Date()).toISOString(), msg, level: level || "info" });
    if (!_valuableLogFlushTimer && !_valuableLogFlushing) {
      _valuableLogFlushTimer = setTimeout(_flushValuableLogs, 100);
    }
    if (typeof cor3LogEntry === "function") cor3LogEntry("auto-valuable", msg, level || "info");
  }

  // src/content/ws-relay.js
  init_helpers();
  init_auto_send();
  init_auto_update_markets();

  // src/content/message-listener.js
  init_helpers();
  init_auto_update_markets();
  var _dailyHackStartInProgress = false;
  var _dailyHackAutoStarted = false;
  var _dailyHackAutoStartRetries = 0;
  var _dailyHackTimer = null;
  var dailyScheduleRevision = 0;
  var dailyPreferenceRevision = 0;
  var dailyLockSerial = 0;
  var DAILY_HACK_RETRY_DELAY_MS = 5 * 60 * 1e3;
  var DAILY_HACK_NEXT_GRACE_MS = 30 * 1e3;
  var DAILY_HACK_FALLBACK_DELAY_MS = 15 * 60 * 1e3;
  var dailyNetworkTask=null;
  function postDailyHackDiag(step, message, details, level) {
    runtimeLog?.log("daily."+step,message,details,level);
    window.postMessage({
      type: "COR3_DAILY_HACK_LOG",
      timestamp: Date.now(),
      step,
      message,
      level: level || "info",
      details: details || null
    }, "*");
  }
  function clearDailyHackTimer() {
    dailyScheduleRevision++;
    if (_dailyHackTimer) {
      clearTimeout(_dailyHackTimer);
      _dailyHackTimer = null;
    }
  }
  function getNextDailyCheckAt(data, fallbackDelayMs) {
    return Cor3DailySchedule.plan({now:Date.now(),state:data,intervalMinutes:15}).at;
  }
  function scheduleDailyHackCheck(at, reason) {
    const epoch = dailyEpoch();
    if (!dailyValid(epoch) || !cor3AutomationAllowed()) return;
    clearDailyHackTimer();
    const revision = dailyScheduleRevision;
    const task = dailyNetworkTask;
    const now = Date.now();
    const target = Math.max(now + 1000, Number(at) || now + DAILY_HACK_FALLBACK_DELAY_MS);
    Cor3CenterStore.daily({action:"schedule",at:target}).then(result => {
      if (revision !== dailyScheduleRevision || !dailyValid(epoch) || !result.scheduled) return;
      const delay = Math.max(0,target - Date.now());
      postDailyHackDiag("schedule.next", "Next daily hack check scheduled", {
        reason,
        at: new Date(target).toISOString(),
        delayMs: delay
      });
      _dailyHackTimer = dailyLater(() => {
        _dailyHackTimer = null;
        startDailyHackAutomation("scheduled");
      }, Math.min(delay, 2147483647));
    }).catch(() => {}).finally(() => {
      if(dailyNetworkTask!==task) return;
      dailyNetworkTask=null;
      task?.finish();
    });
  }
  function scheduleDailyHackFromData(data, reason, fallbackDelayMs) {
    scheduleDailyHackCheck(getNextDailyCheckAt(data, fallbackDelayMs), reason);
  }
  function setDailyHackResult(status, reason) {
    Cor3CenterStore.set({
      dailyHackLastRunAt: Date.now(),
      dailyHackLastResult: { status, reason: reason || null, at: Date.now() }
    });
  }
  function releaseDailyHackLock(owner = dailyLockOwner) {
    if (!owner) return;
    if (owner === dailyLockOwner) dailyLockOwner = null;
    Cor3CenterStore.daily({action:"release",owner}).catch(() => {});
  }
  function acquireDailyHackLock(callback) {
    const epoch = dailyEpoch();
    if (!dailyValid(epoch)) return;
    const owner = `daily-${Date.now()}-${++dailyLockSerial}-${Math.random().toString(36).slice(2) || "0"}`;
    Cor3CenterStore.daily({action:"acquire",owner}).then(lock => {
      if (!dailyValid(epoch)) {
        if(lock.acquired) releaseDailyHackLock(owner);
        return;
      }
      if (lock.acquired) dailyLockOwner = owner;
      if (Number.isFinite(lock.ageMs)) {
        postDailyHackDiag("lock.busy", "Daily lock is still within its lease", {ageMs:lock.ageMs}, "warn");
      }
      callback(lock);
    }, () => {
      if (dailyValid(epoch)) callback({acquired:false,retryInMs:120000});
    });
  }
  function fetchDailyClaimState(token, callback) {
    fetch("https://svc-corie.cor3.gg/api/user-daily-claim", dailyReadOptions(token)).then((r) => {if(!r.ok)throw Error("DAILY_HTTP_"+r.status);return r.json();}).then((data) => {if(!data||typeof data.hasClaimedToday!=="boolean")throw Error("DAILY_STATE_INVALID");callback(null,data);}).catch((err) => callback(err, null));
  }
  function startDailyHackAutomation(reason,force) {
    const epoch=dailyEpoch();if(!dailyValid(epoch)||!cor3AutomationAllowed())return;
    if(dailyHackInjected||_dailyHackStartInProgress)return;
    Cor3CenterStore.get(["autoDailyHackEnabled","dailyHackNextCheckAt","dailyOpsData"],settings=>{
      if(!dailyValid(epoch)||!settings.autoDailyHackEnabled)return;
      const storedNext=Number(settings.dailyHackNextCheckAt)||0;
      const next=storedNext?Math.min(storedNext,Cor3DailySchedule.plan({now:Date.now(),state:settings.dailyOpsData}).at):0;
      if(!force&&next>Date.now()){scheduleDailyHackCheck(next,"not_due");return;}
      _automationEnqueue("auto-daily",task=>{if(!dailyValid(epoch)||!task.valid()){task.finish();return;}dailyNetworkTask=task;startDailyHackExclusive(reason,force);});
    });
  }
  function startDailyHackExclusive(reason, force) {
    const epoch = dailyEpoch();
    if (!dailyValid(epoch)||!cor3AutomationAllowed()) {dailyNetworkTask?.finish();dailyNetworkTask=null;return;}
    const isAutoStart = reason === "load" || reason === "scheduled";
    if (reason === "load" && _dailyHackAutoStarted) {
      const task = dailyNetworkTask;
      dailyNetworkTask = null;
      task?.finish();
      return;
    }
    if (dailyHackInjected || _dailyHackStartInProgress) {
      postDailyHackDiag("auto.start", "Daily hack start already in progress", { reason }, "warn");
      return;
    }
    // Claim the pending start before the first asynchronous read.
    _dailyHackStartInProgress = true;
    Cor3CenterStore.get(["autoDailyHackEnabled", "helperMode"], (settings) => {
      if (!dailyValid(epoch)) return;
      if (!settings.autoDailyHackEnabled) {
        _dailyHackStartInProgress = false;dailyNetworkTask?.finish();dailyNetworkTask=null;
        if (isAutoStart) postDailyHackDiag("auto.start", "Skipped: autoDailyHackEnabled is off", { reason });
        return;
      }
      if (settings.helperMode) {
        _dailyHackStartInProgress = false;dailyNetworkTask?.finish();dailyNetworkTask=null;
        postDailyHackDiag("auto.start", "Skipped: Helper-Only Mode is enabled", { reason }, "warn");
        return;
      }
      dailyEnabledEpoch = epoch;
      Cor3CenterStore.get("dailyHackNextCheckAt", (local) => {
      if (!dailyValid(epoch)) return;
        const nextAt = Number(local.dailyHackNextCheckAt) || 0;
        if (!force && nextAt > Date.now()) {
          postDailyHackDiag("schedule.skip", "Daily hack check is not due yet", {
            reason,
            nextCheckAt: new Date(nextAt).toISOString()
          });
          _dailyHackStartInProgress = false;
          scheduleDailyHackCheck(nextAt, "not_due");
          return;
        }
        _dailyHackStartInProgress = true;
        postDailyHackDiag(reason === "toggle" ? "toggle.enable" : "auto.start", "Auto Daily Hacking start requested", {
          reason,
          attempt: _dailyHackAutoStartRetries
        });
        withDailyToken((token, sessionValid) => {
          if (!dailyValid(epoch)) return;
          if (!token) {
            _dailyHackStartInProgress = false;
            postDailyHackDiag("auto.token", "No bearer token yet", {
              reason,
              attempt: _dailyHackAutoStartRetries
            }, "warn");
            dailyNetworkTask?.finish();dailyNetworkTask=null;
            if (reason === "load" && _dailyHackAutoStartRetries < 10) {
              _dailyHackAutoStartRetries++;
              dailyLater(() => startDailyHackAutomation("load"), 3e3);
            } else {
              scheduleDailyHackCheck(Date.now() + 60 * 1e3, "waiting_for_token");
            }
            return;
          }
          postDailyHackDiag("auto.token", "Current page session found; checking Daily claim state", {
            reason,
            sessionBound: true
          });
          fetchDailyClaimState(token, (err, data) => {
            if (!dailyValid(epoch)) return;
            if (!sessionValid()) err = Error("DAILY_SESSION_CHANGED");
            if (err) { _dailyHackStartInProgress = false; }
            if (err) {
              postDailyHackDiag("auto.api", "Daily claim API failed \u2014 will retry later", {
                reason,
                error: String(err && err.message || err)
              }, "warn");
              scheduleDailyHackCheck(Date.now() + DAILY_HACK_RETRY_DELAY_MS, "api_failed");
              return;
            }
            if (data) {
              Cor3CenterStore.set({ dailyOpsData: data, dailyOpsUpdatedAt: Date.now() });
              fetchDailyRewards(token);
            }
            postDailyHackDiag("auto.api", "Daily claim state parsed", {
              reason,
              hasClaimedToday: !!(data && data.hasClaimedToday),
              nextTaskTime: data && data.nextTaskTime,
              currentStreak: data && data.currentStreak
            });
            if (data && data.hasClaimedToday) {
              postDailyHackDiag("auto.skip", "Daily already claimed today \u2014 waiting for next reset", { reason }, "warn");
              _dailyHackStartInProgress = false;
              setDailyHackResult("claimed", "already_claimed");
              scheduleDailyHackFromData(data, "claimed", DAILY_HACK_FALLBACK_DELAY_MS);
              _dailyHackAutoStarted = true;
              _dailyHackAutoStartRetries = 0;
              return;
            }
            acquireDailyHackLock((lock) => {
              if (!dailyValid(epoch)) return;
              _dailyHackStartInProgress = false;
              if (!sessionValid() || !dailyNetworkTask?.valid()) {
                if(lock.acquired) releaseDailyHackLock();
                scheduleDailyHackCheck(Date.now() + DAILY_HACK_RETRY_DELAY_MS, "session_changed");
                return;
              }
              if (!lock.acquired) {
                if (lock.disabled) {
                  const task = dailyNetworkTask;
                  dailyNetworkTask = null;
                  task?.finish();
                } else {
                  scheduleDailyHackCheck(Date.now() + lock.retryInMs, "lock_busy");
                }
                return;
              }
              postDailyHackDiag("auto.inject", "Injecting daily hack solver", { reason });
              ensureAntiAfkEnabled();
              injectDailyHackSolver();
              _dailyHackAutoStarted = true;
              _dailyHackAutoStartRetries = 0;
              setDailyHackResult("running", reason);
            });
          });
        });
      });
    });
  }
  function handleDailyHackRunFinished(result) {
    dailyHackInjected = false;
    const epoch = dailyEpoch();
    if (!dailyValid(epoch)) return;
    if (!cor3AutomationAllowed()) return;
    _dailyHackStartInProgress = true;
    releaseDailyHackLock();
    const success = !!(result && result.success);
    const reason = result && result.reason || (success ? "success" : "failed");
    const verifyClaim = reason === "verify_claim";
    setDailyHackResult(verifyClaim ? "pending" : success ? "success" : "failed", reason);
    Cor3CenterStore.get(["autoDailyHackEnabled", "helperMode"], (settings) => {
      if (!dailyValid(epoch)) return;
      if (!settings.autoDailyHackEnabled || settings.helperMode) {
        clearDailyHackTimer();
        _dailyHackStartInProgress = false;
        return;
      }
      if (!success && !verifyClaim) {
        postDailyHackDiag("schedule.retry", "Daily hack failed \u2014 retrying later", {
          retryInMs: DAILY_HACK_RETRY_DELAY_MS
        }, "warn");
        scheduleDailyHackCheck(Date.now() + DAILY_HACK_RETRY_DELAY_MS, "retry_after_failure");
        _dailyHackStartInProgress = false;
        return;
      }
      withDailyToken((bearerToken, sessionValid) => {
      if (!dailyValid(epoch)) return;
        if (!bearerToken) {
          scheduleDailyHackCheck(Date.now() + DAILY_HACK_FALLBACK_DELAY_MS, "success_no_token");
          _dailyHackStartInProgress = false;
          return;
        }
        fetchDailyClaimState(bearerToken, (err, data) => {
          if (!dailyValid(epoch)) return;
          if (!sessionValid()) err = Error("DAILY_SESSION_CHANGED");
          if (err) {
            scheduleDailyHackCheck(Date.now() + DAILY_HACK_FALLBACK_DELAY_MS, "success_api_failed");
            _dailyHackStartInProgress = false;
            return;
          }
          if (data) {
            Cor3CenterStore.set({ dailyOpsData: data, dailyOpsUpdatedAt: Date.now() });
          }
          if (verifyClaim && data?.hasClaimedToday !== true) {
            scheduleDailyHackCheck(Date.now() + DAILY_HACK_RETRY_DELAY_MS, "claim_unconfirmed");
          } else {
            if (verifyClaim) setDailyHackResult("success", "claim_confirmed");
            scheduleDailyHackFromData(data, "success", DAILY_HACK_FALLBACK_DELAY_MS);
          }
          _dailyHackStartInProgress = false;
        });
      });
    });
  }
  function autoStartDailyHackOnLoad() {
    dailyLater(() => startDailyHackAutomation("load"), 3e3);
  }
  function checkDailyHackIfDue(reason) {
    const epoch = dailyEpoch();
    if (!dailyValid(epoch)) return;
    if (!cor3AutomationAllowed()) return;
    if (_dailyHackStartInProgress) return;
    Cor3CenterStore.get("autoDailyHackEnabled", (settings) => {
      if (!dailyValid(epoch)) return;
      if (!settings.autoDailyHackEnabled) return;
      Cor3CenterStore.get("dailyHackNextCheckAt", ({ dailyHackNextCheckAt }) => {
      if (!dailyValid(epoch)) return;
        const nextAt = Number(dailyHackNextCheckAt) || 0;
        if (!nextAt || nextAt <= Date.now()) {
          startDailyHackAutomation(reason, false);
        }
      });
    });
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) checkDailyHackIfDue("visibility");
  });
  window.addEventListener("focus", () => checkDailyHackIfDue("focus"));
  Cor3CenterStore.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.autoDailyHackEnabled) return;
    const revision = ++dailyPreferenceRevision;
    Cor3CenterStore.get("autoDailyHackEnabled", settings => {
      if (revision !== dailyPreferenceRevision) return;
      if (settings.autoDailyHackEnabled === false) {
        stopDailyHackSolver();
        postDailyHackDiag("toggle.disable", "Auto Daily Hacking disabled via storage");
      } else if (settings.autoDailyHackEnabled === true) {
        enableDailyHackCommand("storage", changes.autoDailyHackEnabled.newValue === true);
      }
    });
  });
  window.addEventListener("pagehide", clearDailyHackTimer);
  function fetchDailyRewards(token) {
    const session = dailySession;
    const epoch = dailyEpoch();
    if (!dailyValid(epoch)) return;
    fetch("https://svc-corie.cor3.gg/api/user-daily-claim/rewards", dailyReadOptions(token)).then((r) => r.ok ? r.json() : null).then((data) => {
      if (!dailyValid(epoch) || !currentDailySession(session)) return;
      if (data && Array.isArray(data)) {
        Cor3CenterStore.set({ dailyRewardsData: data });
      }
    }).catch(() => {
    });
  }
  function receiveMarketPulse(request,sender,reply){
    if(sender?.id!==chrome.runtime.id||sender.tab)return;
    const identity=globalThis.Cor3CenterIdentity, owner=identity?.snapshot();
    const now=Date.now(), age=now-request.at;
    if(!owner||!Number.isFinite(age)||age<0||age>15000)return;
    if(owner.documentId!==request.documentId){reply({obsolete:true});return;}
    if(request.type==='cor3-market-rebind'){
      identity.recheckBinding?.(request.documentId);
      reply({ack:true});return;
    }
    if(owner.accountId!==request.accountId||!cor3AutomationAllowed()||!isContextValid())return;
    const gap=now-lastMarketPulse;
    lastMarketPulse=now;
    reply({ack:true});
    if(gap>100000)runtimeLog?.log('market.heartbeat.gap','后台检查间隔 '+Math.round(gap/1000)+' 秒，已恢复',null,'warn');
    if(!_initialFetchDone||_autoJobsActive||_seqRefreshRunning||_marketRefreshInProgress||
       navigator.onLine===false||globalThis.Cor3PageBusy?.())return;
    const q=network().snapshot();
    if(q.active||q.blocked||q.queued?.length)return;
    if(marketPollMode&&now-lastMarketPoll>=45000){
      lastMarketPoll=now;
      if(marketPollMode==='all')void checkMarketRefreshClock();
      else void checkAutoRefresh();
    }
    void globalThis.Cor3InPageControls?.catchUpAutoMarket?.();
  }
  function setupMessageListener() {
    const localPermit=Symbol('inpage-controls');
    const receive=(request,sender,sendResponse,permit)=>{
      if(request?.type==='cor3-market-pulse'||request?.type==='cor3-market-rebind'){
        receiveMarketPulse(request,sender,sendResponse);return;
      }
      if(request?.type==='cor3-daily-wake'){
        if(sender?.id===chrome.runtime.id&&!sender.tab&&request.documentId===globalThis.Cor3CenterIdentity?.snapshot()?.documentId&&cor3AutomationAllowed()){
          checkDailyHackIfDue('alarm');sendResponse({ok:true});
        }
        return;
      }
      if(permit!==localPermit&&sender?.id!==chrome.runtime.id)return;
      if(request?.batchId!==undefined&&(permit!==localPermit||typeof request.batchId!=='string'||!/^\d{1,9}$/.test(request.batchId))){sendResponse({success:false});return;}
      if(request?.centerExpectedDocumentId!==undefined&&request.centerExpectedDocumentId!==Cor3Automation.contentDocumentId)return;
      if(request?.centerIdentityDocumentId!==undefined&&request.centerIdentityDocumentId!==globalThis.Cor3CenterIdentity?.snapshot()?.documentId)return;
      // Route only this listener's action protocol; bridge type messages have their own validator.
      if (!request || Object.prototype.hasOwnProperty.call(request, "type") || !["requestExpeditions","requestNetworkMap","devTcTestReachability","requestStash","requestSpecialists","purchaseSpecialist","requestLoadout","equipHardware","equipSoftware","unequipSoftware","requestMarket","refreshMarket","requestDarkMarket","refreshDarkMarket","requestSoyuzMarket","refreshSoyuzMarket","requestUsolMarket","refreshUsolMarket","refreshAllMarketsSeq","leaveStash","sellItem","batchSellItems","keepWorkerAlive","updateAutoRefresh","toggleDecryptSolver","toggleIceWallSolver","toggleSimpleDecryptSolver","toggleDailyHackSolver","respondDecision","requestArchivedExpeditions","requestMercenaries","requestUsolMercenaries","requestExpeditionConfig","launchExpedition","openContainer","fetchDailyOps","disableBackground","enableBackground","disableNetworkFog","enableNetworkFog","moveNotificationsLeft","moveNotificationsRight","getVersionFallbacks","startAutoJobs","stopAutoJobs","cancelJobBatch","enableHackSolvers","dismissFailedJobs","autoCleanupFailedJobs","devtoolsSendWs","startValuableSearch","startValuableSeller","stopValuable","forceMaintenanceBatch","startIpSearch"].includes(request.action)) return;
      if (request && /^cor3Master/.test(request.action || "")) return;
      const threeRequest=['toggleDecryptSolver','toggleIceWallSolver','toggleSimpleDecryptSolver'].includes(request.action);
      if (!(threeRequest ? (request.solverExpectedDocumentId===Cor3Automation.contentDocumentId && (request.enabled===false || Cor3ThreeAutomation.allowed())) : Cor3Automation.permitsRequest(request))) {
        sendResponse({ success: false, ok: false, ...(["toggleDailyHackSolver", "toggleIceWallSolver", "toggleDecryptSolver", "toggleSimpleDecryptSolver"].includes(request.action) ? { cor3ObservableError: "AUTOMATION_GATE_CLOSED" } : {}), error: "Helper-only mode is paused. Enable automation and refresh this game page before changing game state." });
        return;
      }
      if (request.action === "requestExpeditions") {
        const ticket=getAutomationActive();
        const requireSnapshot=mercLaunchAttempt?.attemptedAt!=null&&mercLaunchAttempt.ticketId===ticket?.id&&currentMercDispatch(ticket);
        window.postMessage({type:'COR3_REQUEST_EXPEDITIONS',requireSnapshot},location.origin);
        sendResponse({ success: true });
      } else if (request.action === "requestNetworkMap") {
        window.postMessage({ type: "COR3_REQUEST_NETWORK_MAP" }, "*");
        sendResponse({ success: true });
      } else if (request.action === "devTcTestReachability") {
        window.postMessage({ type: "COR3_DEV_TC_TEST_REACHABILITY", serverId: request.serverId }, "*");
        sendResponse({ success: true });
      } else if (request.action === "requestStash") {
        window.postMessage({ type: "COR3_REQUEST_STASH" }, "*");
        sendResponse({ success: true });
      } else if (request.action === "requestSpecialists") {
        window.postMessage({ type: "COR3_REQUEST_SPECIALISTS" }, "*");
        sendResponse({ success: true });
      } else if (request.action === "purchaseSpecialist") {
        const accepted=stashRental?.manual(request.plan)===true;
        sendResponse({success:accepted,queued:accepted});
      } else if (request.action === "requestLoadout") {
        window.postMessage({ type: "COR3_REQUEST_LOADOUT" }, "*");
        sendResponse({ success: true });
      } else if (request.action === "equipHardware") {
        window.postMessage({ type: "COR3_EQUIP_HARDWARE", moduleConfigId: request.moduleConfigId }, "*");
        sendResponse({ success: true });
      } else if (request.action === "equipSoftware") {
        window.postMessage({ type: "COR3_EQUIP_SOFTWARE", moduleConfigId: request.moduleConfigId }, "*");
        sendResponse({ success: true });
      } else if (request.action === "unequipSoftware") {
        window.postMessage({ type: "COR3_UNEQUIP_SOFTWARE", moduleConfigId: request.moduleConfigId }, "*");
        sendResponse({ success: true });
      } else if (request.action === "requestMarket") {
        const queued=queueMarketRefresh({type:"COR3_REQUEST_MARKET"});
        sendResponse({success:queued!=="master-paused",queued});
      } else if (request.action === "refreshMarket") {
        const queued=queueMarketRefresh({type:"COR3_REFRESH_MARKET"});
        sendResponse({success:queued!=="master-paused",queued});
      } else if (request.action === "requestDarkMarket") {
        const queued=queueMarketRefresh({type:"COR3_REQUEST_DARK_MARKET"});
        sendResponse({success:queued!=="master-paused",queued});
      } else if (request.action === "refreshDarkMarket") {
        const queued=queueMarketRefresh({type:"COR3_REFRESH_DARK_MARKET"});
        sendResponse({success:queued!=="master-paused",queued});
      } else if (request.action === "requestSoyuzMarket") {
        const queued=queueMarketRefresh({type:"COR3_REQUEST_SOYUZ_MARKET"});
        sendResponse({success:queued!=="master-paused",queued});
      } else if (request.action === "refreshSoyuzMarket") {
        const queued=queueMarketRefresh({type:"COR3_REFRESH_SOYUZ_MARKET"});
        sendResponse({success:queued!=="master-paused",queued});
      } else if (request.action === "requestUsolMarket") {
        const queued=queueMarketRefresh({type:"COR3_REQUEST_USOL_MARKET"});
        sendResponse({success:queued!=="master-paused",queued});
      } else if (request.action === "refreshUsolMarket") {
        const queued=queueMarketRefresh({type:"COR3_REFRESH_USOL_MARKET"});
        sendResponse({success:queued!=="master-paused",queued});
      } else if (request.action === "refreshAllMarketsSeq") {
        const batchId=request.batchId,owner=batchId?'job-batch-refresh':undefined;
        if(batchId&&[network().snapshot().running,...network().snapshot().waiting].some(t=>t?.type==='job-batch-refresh')){sendResponse({success:false});return;}
        const receipt=batchId?{id:batchId,scope:networkScope(),refresh:{}}:null;if(receipt)jobBatchReceipt=receipt;
        const queued=queueMarketRefresh({type:"COR3_REFRESH_ALL_MARKETS_SEQ",skipLots:!!request.skipLots,order:request.order},owner,
          task=>{if(receipt===jobBatchReceipt&&receipt?.refresh.ticket===task.id)receipt.refresh.finishedAt=Date.now();},
          task=>{if(receipt===jobBatchReceipt&&receipt)Object.assign(receipt.refresh,{ticket:task.id,startedAt:Date.now()});});
        const q=network().snapshot(),ticket=[q.running,...q.waiting].find(t=>t?.type===(owner||'manual-market:COR3_REFRESH_ALL_MARKETS_SEQ'))?.id;
        if(receipt)receipt.refresh.ticket=ticket;
        sendResponse({success:queued!=="master-paused",queued,networkTicket:ticket});
      } else if (request.action === "leaveStash") {
        window.postMessage({ type: "COR3_LEAVE_STASH" }, "*");
        sendResponse({ success: true });
      } else if (request.action === "sellItem") {
        if(_sorting2||warehouseSaleInProgress){sendResponse({success:false,error:'STASH_BUSY'});return;}
        window.postMessage({ type: "COR3_SELL_ITEM", itemId: request.itemId, quantity: request.quantity || 1, skipStashRefresh: !!request.skipStashRefresh }, "*");
        sendResponse({ success: true });
      } else if (request.action === "batchSellItems") {
        const items = request.items || [];
        console.log("[COR3 Helper] batchSellItems requested, n=", Array.isArray(items) ? items.length : 0);
        if (!Array.isArray(items) || items.length === 0) {
          sendResponse({ success: true, count: 0 });
          return;
        }
        let bi = 0;
        if(_sorting2||warehouseSaleInProgress){sendResponse({success:false,error:'STASH_BUSY'});return;}
        const saleScope=networkScope();
        warehouseSaleInProgress=true;
        (function sellNextOne() {
          if(!sameRecoveryScope(saleScope,networkScope())||!cor3AutomationAllowed()||_sorting2){
            warehouseSaleInProgress=false;
            sendResponse({success:false,error:'STASH_SCOPE_CHANGED',count:bi});return;
          }
          if (bi >= items.length) {
            warehouseSaleInProgress=false;
            sendResponse({ success: true, count: items.length });
            return;
          }
          const it = items[bi++];
          window.postMessage({ type: "COR3_SELL_ITEM", itemId: it.itemId, quantity: it.quantity || 1, skipStashRefresh: true }, "*");
          setTimeout(sellNextOne, 800 + Math.floor(Math.random() * 200));
        })();
        return true;
      } else if (request.action === "keepWorkerAlive") {
        window.postMessage({ type: "COR3_KEEP_ALIVE" }, "*");
        sendResponse({ success: true });
      } else if (request.action === "updateAutoRefresh") {
        if (request.autoRefresh) {
          setAutoRefreshSettings(request.autoRefresh);
        }
        sendResponse({ success: true });
      } else if (request.action === "toggleDecryptSolver") {
        if (request.enabled) lifecycleScheduler.enable("decrypt");
        if (request.enabled) {
          ensureAntiAfkEnabled();
          injectDecryptSolver();
        } else {
          stopDecryptSolver();
        }
        sendResponse({ success: true });
      } else if (request.action === "toggleIceWallSolver") {
        if (request.enabled) lifecycleScheduler.enable("ice");
        if (request.enabled) {
          ensureAntiAfkEnabled();
          injectIceWallSolver();
        } else {
          stopIceWallSolver();
        }
        sendResponse({ success: true });
      } else if (request.action === "toggleSimpleDecryptSolver") {
        if (request.enabled) lifecycleScheduler.enable("simple");
        if (request.enabled) {
          ensureAntiAfkEnabled();
          injectSimpleDecryptSolver();
        } else {
          stopSimpleDecryptSolver();
        }
        sendResponse({ success: true });
      } else if (request.action === "toggleDailyHackSolver") {
        if (typeof request.enabled !== "boolean") {
          sendResponse({ success: false, cor3ObservableError: "AUTOMATION_COMMAND_FAILED" });
        } else if (request.enabled) {
          const accepted = enableDailyHackCommand("toggle", true);
          sendResponse({ success: accepted, ...(accepted ? {} : { cor3ObservableError: "AUTOMATION_GATE_CLOSED" }) });
        } else {
          _dailyHackAutoStarted = false;
          _dailyHackAutoStartRetries = 0;
          postDailyHackDiag("toggle.disable", "Auto Daily Hacking disabled");
          stopDailyHackSolver().then(sendResponse);
          return true;
        }
      } else if (request.action === "respondDecision") {
        window.postMessage({
          type: "COR3_RESPOND_DECISION",
          expeditionId: request.expeditionId,
          messageId: request.messageId,
          selectedOption: request.selectedOption
        }, "*");
        sendResponse({ success: true });
      } else if (request.action === "requestArchivedExpeditions") {
        window.postMessage({ type: "COR3_REQUEST_ARCHIVED_EXPEDITIONS" }, "*");
        sendResponse({ success: true });
      } else if (request.action === "requestMercenaries") {
        const rosterOnly=request.rosterOnly===true;
        const queued=queueMarketRefresh({type:"COR3_REQUEST_MERCENARIES",rosterOnly},rosterOnly?"manual-market:roster-home":undefined);
        sendResponse({success:queued!=="master-paused",queued});
      } else if (request.action === "requestUsolMercenaries") {
        const rosterOnly=request.rosterOnly===true;
        const queued=queueMarketRefresh({type:"COR3_REQUEST_USOL_MERCENARIES",rosterOnly},rosterOnly?"manual-market:roster-usol":undefined);
        sendResponse({success:queued!=="master-paused",queued});
      } else if (request.action === "requestExpeditionConfig") {
        window.postMessage({ type: "COR3_REQUEST_EXPEDITION_CONFIG", mercenaryId: request.mercenaryId }, "*");
        sendResponse({ success: true });
      } else if (request.action === "launchExpedition") {
        Cor3CenterStore.set({ lastExpeditionLaunchData: request.config });
        window.postMessage({ type: "COR3_LAUNCH_EXPEDITION", config: request.config }, "*");
        sendResponse({ success: true });
      } else if (request.action === "openContainer") {
        window.postMessage({ type: "COR3_OPEN_CONTAINER", expeditionId: request.expeditionId }, "*");
        sendResponse({ success: true });
      } else if (request.action === "fetchDailyOps") {
        withDailyToken((token, sessionValid) => {
          if (!token) {
            sendResponse({ error: "no token" });
            return;
          }
          fetch("https://svc-corie.cor3.gg/api/user-daily-claim", dailyReadOptions(token)).then((r) => {
            if (r.ok) return r.json();
            if (r.status === 400 || r.status === 401 || r.status === 403) return r.json().then((d) => {
              throw new Error(d.message || "token_expired");
            }).catch(() => {
              throw new Error("token_expired");
            });
            throw Error("DAILY_HTTP_" + r.status);
          }).then((data) => {
            if (!sessionValid()) { sendResponse({error:"PAGE_CHANGED"}); return; }
            if (typeof data?.hasClaimedToday !== "boolean") throw Error("DAILY_STATE_INVALID");
            return Cor3CenterStore.set({dailyOpsData:data, dailyOpsUpdatedAt:Date.now(), dailyOpsError:null}).then(() => {
              if (!sessionValid()) { sendResponse({error:"PAGE_CHANGED"}); return; }
              fetchDailyRewards(token);
              sendResponse({data});
            });
          }).catch((e) => {
            cor3LogError("content.js", e, { action: "fetchDailyOps" });
            sendResponse({ error: e.message || "fetch failed" });
          });
        });
        return true;
      } else if (request.action === "disableBackground") {
        Cor3CenterStore.set({ disableBackground: true });
        deleteBackgroundElements();
        console.log("[COR3 Helper] Background elements deleted");
        sendResponse({ success: true });
      } else if (request.action === "enableBackground") {
        Cor3CenterStore.set({ disableBackground: false });
        console.log("[COR3 Helper] Background elements will be restored on page reload");
        sendResponse({ success: true });
      } else if (request.action === "disableNetworkFog") {
        Cor3CenterStore.set({ disableNetworkFog: true });
        startNetworkFogObserver();
        hideNetworkFogVideos();
        console.log("[COR3 Helper] Network fog disabled");
        sendResponse({ success: true });
      } else if (request.action === "enableNetworkFog") {
        Cor3CenterStore.set({ disableNetworkFog: false });
        stopNetworkFogObserver();
        showNetworkFogVideos();
        console.log("[COR3 Helper] Network fog re-enabled");
        sendResponse({ success: true });
      } else if (request.action === "moveNotificationsLeft") {
        Cor3CenterStore.set({ moveNotificationsLeft: true });
        applyNotificationsLeft();
        console.log("[COR3 Helper] Notifications moved to left");
        sendResponse({ success: true });
      } else if (request.action === "moveNotificationsRight") {
        Cor3CenterStore.set({ moveNotificationsLeft: false });
        removeNotificationsLeft();
        console.log("[COR3 Helper] Notifications moved back to right");
        sendResponse({ success: true });
      } else if (request.action === "getVersionFallbacks") {
        sendResponse({
          webVersion: window.__cor3WebVersion,
          systemVersion: window.__cor3SystemVersion,
          patchVersion: window.__cor3PatchVersion
        });
      } else if (request.action === "startAutoJobs") {
        if(request.freshMarketRead){
          const fresh=request.freshMarketRead,prior=jobBatchReceipt,s=networkScope();
          if(permit!==localPermit||!request.batchId||!s||autoJobTask?.valid()||!Array.isArray(fresh.markets)||!fresh.markets.length||fresh.markets.some(k=>!Object.hasOwn(Cor3JobBatchFactory.markets,k))||!Number.isFinite(fresh.after)||fresh.after>Date.now()+1000||(prior&&prior.scope.documentId===s.documentId&&prior.execution&&!prior.execution.finishedAt&&!prior.execution.cancelled)){sendResponse({success:false});return;}
          jobBatchReceipt={id:request.batchId,scope:s,refresh:{startedAt:fresh.after,finishedAt:Date.now(),markets:fresh.markets},execution:{},source:'auto-market'};
        }
        const receipt=request.batchId?jobBatchReceipt:null;
        if(request.batchId&&(!receipt||receipt.id!==request.batchId||receipt.cancelled||receipt.scope.documentId!==networkScope()?.documentId)){sendResponse({success:false});return;}
        ensureAntiAfkEnabled();
        const jobs = request.jobs;
        const settings = request.settings || {};
        const result2 = _automationEnqueue("auto-jobs", async task => {
          if(!task.valid())return;autoJobTask=task;autoJobTaskStarted=false;setAutoJobsActive(true);
          const execution=receipt?.execution||{};
          Object.assign(execution,{ticket:task.id,startedAt:Date.now()});
          if(receipt===jobBatchReceipt&&receipt)receipt.execution=execution;
          const run={scope:networkScope(),execution};
          activeJobRun=run;
          task.onRelease(()=>{if(activeJobRun===run)activeJobRun=null;});
          try{
            await injectAutoJobSolver();if(!task.valid())return;
            const lockData=await Cor3CenterStore.get(["autoJobsLockedJobs","autoJobServerRecoveryEnabled"]);
            if(!task.valid())return;
            let dispatchJobs=jobs;
            let reserved=false;
            while(task.valid()&&dispatchJobs.length){
              if(globalThis.Cor3PageBusy?.()===true){
                if(!execution.waitingFor)runtimeLog?.log('jobs.wait.minigame','限时小游戏进行中，市场任务等待');
                execution.waitingFor='minigame';
                task.renew?.();await new Promise(resolve=>setTimeout(resolve,500));
                continue;
              }
              if(reserved)break;
              let timer;
              try{
                const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('CENTER_STORE_TIMEOUT')),10000);});
                // Only the C3 collector verifies a fresh, scoped claim-only market row.
                const registered=await Promise.race([Cor3CenterStore.marketJobRun({action:'reserve',ticket:task.id,
                  jobIds:dispatchJobs.map(job=>job.jobId),
                  serverJobs:dispatchJobs.filter(job=>job.serverId&&job.type!=='File Decryption')
                    .map(({jobId,serverId})=>({jobId,serverId})),
                  takenIds:dispatchJobs.filter(job=>job.alreadyTaken===true).map(job=>job.jobId),
                  claimOnlyIds:receipt?dispatchJobs.filter(job=>job.canComplete===true).map(job=>job.jobId):[]}),deadline]);
                if(registered?.reserved!==true)throw Error('PAGE_JOB_START_UNCONFIRMED');
                const admitted=new Set(registered.jobIds);
                dispatchJobs=dispatchJobs.filter(job=>admitted.has(job.jobId));
                reserved=true;
              }finally{clearTimeout(timer);}
            }
            if(!task.valid())return;
            delete execution.waitingFor;
            if(!dispatchJobs.length){
              execution.finishedAt=Date.now();
              setAutoJobsActive(false);
              autoJobTask=null;
              void Cor3CenterStore.marketJobRun({action:'finish',ticket:task.id});
              task.finish();
              return;
            }
            settings.lockedJobs=(Array.isArray(lockData.autoJobsLockedJobs)?lockData.autoJobsLockedJobs:[])
              .filter(j=>Date.parse(j?.lockExpiresAt)>Date.now());
            settings.autoJobServerRecoveryEnabled=lockData.autoJobServerRecoveryEnabled===true;
            if(settings.autoJobServerRecoveryEnabled)run.targets=new Map(dispatchJobs.map(job=>[job.jobId,{serverId:job.serverId,marketKey:job.marketKey}]));
            autoJobTaskStarted=true;
            Object.assign(execution,{dispatchedAt:Date.now(),sentJobIds:dispatchJobs.map(job=>job.jobId)});
            window.postMessage({type:'COR3_AUTOJOB_START',jobs:dispatchJobs,settings,runTicket:task.id},location.origin);
          }catch(e){if(task.valid()){const reason=['AUTO_JOB_ENGINE_UNAVAILABLE','PAGE_AUTOMATION_PAUSED'].includes(e?.message)?e.message:'PAGE_JOB_START_UNCONFIRMED';Object.assign(execution,{finishedAt:Date.now(),error:'PAGE_JOB_START_UNCONFIRMED',reason});runtimeLog?.log('jobs.start.failed','任务执行器启动失败：'+reason,null,'warn');setAutoJobsActive(false);autoJobTask=null;void Cor3CenterStore.marketJobRun({action:'finish',ticket:task.id});task.finish();}}
        });
        const q=network().snapshot(),ticket=[q.running,...q.waiting].find(t=>t?.type==='auto-jobs')?.id;
        if(receipt&&['started','queued'].includes(result2))Object.assign(receipt.execution||(receipt.execution={}),{ticket});
        sendResponse({ success: true, queueResult: result2, networkTicket:ticket });
      } else if (request.action === "cancelJobBatch") {
        const receipt=jobBatchReceipt,s=networkScope();
        if(permit!==localPermit||!receipt||request.batchId!==receipt.id||receipt.scope.accountId!==s?.accountId||receipt.scope.documentId!==s?.documentId){sendResponse({success:false});return;}
        receipt.cancelled=true;
        const step=receipt.execution||receipt.refresh,type=receipt.execution?'auto-jobs':'job-batch-refresh';
        if(network().cancelQueued(type,step.ticket))step.cancelled=true;
        else if(receipt.execution&&autoJobTask?.id===step.ticket&&autoJobTask.valid()){
          step.manualStop=true;
          if(autoJobTaskStarted)window.postMessage({type:'COR3_AUTOJOB_STOP',runTicket:step.ticket},location.origin);
          if(!autoJobTaskStarted){const task=autoJobTask;autoJobTask=null;setAutoJobsActive(false);void Cor3CenterStore.marketJobRun({action:'finish',ticket:task.id});step.finishedAt=Date.now();task.finish();}
        }
        sendResponse({success:true});
      } else if (request.action === "stopAutoJobs") {
        setAutomationQueue(getAutomationQueue().filter((q) => q.type !== "auto-jobs"));
        if(autoJobTask?.valid()&&autoJobTaskStarted&&activeJobRun?.execution)activeJobRun.execution.manualStop=true;
        if(autoJobTask?.valid()&&autoJobTaskStarted)
          window.postMessage({type:"COR3_AUTOJOB_STOP",runTicket:autoJobTask.id},location.origin);
        if(autoJobTask?.valid()&&!autoJobTaskStarted){const pending=autoJobTask;autoJobTask=null;setAutoJobsActive(false);void Cor3CenterStore.marketJobRun({action:'finish',ticket:pending.id});pending.finish();}
        else if(!autoJobTask?.valid()){setAutoJobsActive(false);autoJobTask=null;}
        sendResponse({ success: true });
      } else if (request.action === "enableHackSolvers") {
        ensureAntiAfkEnabled();
        injectDecryptSolver();
        injectIceWallSolver();
        injectSimpleDecryptSolver();
        sendResponse({ success: true });
      } else if (request.action === "dismissFailedJobs" || request.action === "autoCleanupFailedJobs") {
        const documentId=networkScope()?.documentId;
        const automatic=request.action==="autoCleanupFailedJobs";
        const result=_automationEnqueue('clear-failed-jobs',async task=>{
          let serial=0,cancelRead=null;
          const valid=()=>task.valid()&&!timedActivityRunning()&&networkScope()?.documentId===documentId;
          task.onRelease(()=>cancelRead?.());
          const read=marketKey=>new Promise(resolve=>{
            const requestId=task.id+'-'+(++serial);
            const done=jobsReadId=>{
              window.removeEventListener('message',handle);
              clearTimeout(timeout);cancelRead=null;
              resolve(jobsReadId);
            };
            function handle(e){
              const m=e.data;
              if(e.source===window&&e.origin===location.origin&&m?.type==='COR3_CLEANUP_REPLY'&&
                m.requestId===requestId&&marketKey===m.marketKey)done(Number.isSafeInteger(m.jobsReadId)?m.jobsReadId:null);
            }
            const timeout=setTimeout(()=>done(null),21000);
            cancelRead=()=>done(null);
            window.addEventListener('message',handle);
            window.postMessage({type:'COR3_CLEANUP_READ',marketKey,requestId},location.origin);
          });
          try{
            await Cor3MarketCleanup.run(request.jobs,automatic,{
              markets:Cor3JobBatchFactory.markets,documentId,read,valid,now:Date.now,
              get:keys=>Cor3CenterStore.get(keys),set:patch=>Cor3CenterStore.set(patch),
              wait:ms=>new Promise(resolve=>setTimeout(resolve,ms)),
              dismiss:({marketId,jobId})=>window.postMessage({type:'COR3_AUTOJOB_CMD',cmd:'job.dismiss',data:{marketId,jobId}},location.origin)
            });
          }catch{if(valid())runtimeLog?.log('market.cleanup','市场清理未确认',{},'warn');}
          finally{if(task.valid())task.finish();}
        });
        sendResponse({success:result==='started'||result==='queued',queueResult:result});
      } else if (request.action === "devtoolsSendWs") {
        window.postMessage({ type: "COR3_DEVTOOLS_WS_SEND", message: request.message }, "*");
        sendResponse({ success: true });
      } else if (request.action === "startValuableSearch") {
        ensureAntiAfkEnabled();
        const result2 = _automationEnqueue("auto-valuable", () => {
          injectAutoValuableSeller();
          setTimeout(() => {
            window.postMessage({ type: "COR3_VALUABLE_START_SEARCH" }, "*");
          }, 500);
        });
        sendResponse({ success: true, queueResult: result2 });
      } else if (request.action === "startValuableSeller") {
        ensureAntiAfkEnabled();
        const selServers = request.selectedServers || [];
        const selDownloads = request.selectedDownloads || [];
        const result2 = _automationEnqueue("auto-valuable", () => {
          injectAutoValuableSeller();
          setTimeout(() => {
            window.postMessage({
              type: "COR3_VALUABLE_START_SELLER",
              selectedServers: selServers,
              selectedDownloads: selDownloads
            }, "*");
          }, 500);
        });
        sendResponse({ success: true, queueResult: result2 });
      } else if (request.action === "stopValuable") {
        setAutomationQueue(getAutomationQueue().filter((q) => q.type !== "auto-valuable"));
        window.postMessage({ type: "COR3_VALUABLE_STOP" }, "*");
        _automationFinish("auto-valuable");
        sendResponse({ success: true });
      } else if (request.action === "forceMaintenanceBatch") {
        injectAutoValuableSeller();
        setTimeout(() => {
          window.postMessage({
            type: "COR3_VALUABLE_FORCE_MAINTENANCE_BATCH",
            servers: request.servers
          }, "*");
        }, 500);
        sendResponse({ success: true });
      } else if (request.action === "startIpSearch") {
        window.postMessage({ type: "COR3_IP_SEARCH_START" }, "*");
        sendResponse({ success: true });
      } else if (request.action === "fetchDailyOps") {
        window.postMessage({ type: "COR3_FETCH_DAILY_OPS" }, "*");
        sendResponse({ success: true });
      }
    };
    chrome.runtime.onMessage.addListener(receive);
    if(globalThis.Cor3InPageControlsFactory){
      const dispatch=request=>new Promise((resolve,reject)=>{
        let complete=false;const timer=setTimeout(()=>{if(!complete){complete=true;reject(Error('PAGE_ACTION_TIMEOUT'));}},10000);
        const finish=result=>{if(complete)return;complete=true;clearTimeout(timer);resolve(result);};
        if(request.action==='requestDroneOptions'){
          if(!cor3AutomationAllowed()||request.centerIdentityDocumentId!==globalThis.Cor3CenterIdentity?.snapshot()?.documentId){finish({success:false});return;}
          window.postMessage({type:'COR3_REQUEST_DRONE_OPTIONS'},location.origin);finish({success:true});return;
        }
        try{const pending=receive(request,undefined,finish,localPermit);if(pending!==true&&!complete)finish({success:false});}catch(e){clearTimeout(timer);complete=true;reject(e);}
      });
      const admit=documentId=>{
        let timer;
        const deadline=new Promise(resolve=>{timer=setTimeout(()=>resolve({allowed:false,snapshot:null}),8000);});
        const request=Promise.resolve().then(()=>chrome.runtime.sendMessage({type:'centerAdmission',documentId}));
        return Promise.race([request,deadline]).finally(()=>clearTimeout(timer));
      };
      globalThis.Cor3InPageControls=Cor3InPageControlsFactory.create({
        admit,
        dispatch,enqueue:(type,run)=>network().enqueue(type,run,45),queue:()=>network().snapshot(),
        version:chrome.runtime.getManifest().version
      });
      if(cor3AutomationAllowed())globalThis.Cor3InPageControls.startAutoMarket?.();
    }
  }

  // src/content/ws-relay.js
  var DAILY_HACK_DIAG_MAX = 200;
  var dailyHackDiagnostics = [];
  Cor3CenterStore.get("dailyHackDiagnostics", (data) => {
    if (dailyHackDiagnostics.length === 0 && Array.isArray(data.dailyHackDiagnostics)) {
      dailyHackDiagnostics = data.dailyHackDiagnostics.slice(-DAILY_HACK_DIAG_MAX);
    }
  });
  function recordDailyHackDiagnostic(entry) {
    entry=globalThis.Cor3RunLog?.redact(entry)||entry;
    dailyHackDiagnostics.push(entry);
    if (dailyHackDiagnostics.length > DAILY_HACK_DIAG_MAX) {
      dailyHackDiagnostics.splice(0, dailyHackDiagnostics.length - DAILY_HACK_DIAG_MAX);
    }
    Cor3CenterStore.set({
      dailyHackDiagnostics,
      dailyHackLog: entry.message || "",
      dailyHackLogUpdatedAt: entry.ts || Date.now()
    });
  }
  function fetchDailyRewards2(token, stillValid = () => true) {
    if (!stillValid()) return;
    fetch("https://svc-corie.cor3.gg/api/user-daily-claim/rewards", dailyReadOptions(token)).then((r) => r.ok ? r.json() : null).then((data) => {
      if (!stillValid()) return;
      if (data && Array.isArray(data)) {
        Cor3CenterStore.set({ dailyRewardsData: data });
      }
    }).catch(() => {
    });
  }
  const marketCacheEvents = Object.freeze({
    COR3_WS_MARKET: ["marketData", null],
    COR3_WS_DARK_MARKET: ["darkMarketData", "darkMarketAvailable"],
    COR3_WS_SOYUZ_MARKET: ["soyuzMarketData", "soyuzMarketAvailable"],
    COR3_WS_USOL_MARKET: ["usolMarketData", "usolMarketAvailable"]
  });
  const fileMarkers=globalThis.Cor3FileMarkers?.create({
    current:networkScope,enabled:async()=>(await Cor3CenterStore.get("highlightValuablesEnabled")).highlightValuablesEnabled===true
  });
  window.addEventListener('pagehide',()=>fileMarkers?.reset());
  function setupWsRelay() {
    window.addEventListener("message", (event) => {
      if (event.source !== window) return;
      if (!isContextValid()) return;
      const now = Date.now();
      if(event.origin===location.origin)fileMarkers?.receive(event.data);
      if(event.origin===location.origin&&event.data?.type==='COR3_READ_STATE'&&cor3AutomationAllowed()){
        const value=event.data,status=['loading','ok','partial','blocked','unavailable','cancelled'].includes(value.status)?value.status:null;
        const codes=['READ_STARTED','READ_COMPLETE','READ_RESUMED','SCOPE_CHANGED','READ_CANCELLED','TRANSPORT_UNAVAILABLE','MARKET_UNREACHABLE','ENDPOINT_UNCONFIRMED','MARKET_DATA_TIMEOUT','MERC_DATA_TIMEOUT','MERC_READ_FAILED','CONFIG_READ_FAILED','MERC_DATA_INVALID','CONFIG_UNAVAILABLE','MERC_CONFIGURE_UNCONFIRMED','MERC_CONFIGURE_FAILED'];
        if(status&&codes.includes(value.code)&&/^(market:(home|dark|soyuz|usol):(all|jobs)|merc:(home|usol)(:roster)?)$/.test(value.key||''))runtimeLog?.log('read.'+status,value.code,{read:value.key},['partial','blocked','unavailable'].includes(status)?'warn':'info');
      }
      if(event.origin===location.origin&&event.data?.type==='COR3_TRANSPORT_STATE'&&cor3AutomationAllowed()){
        const code=event.data.code;if(['PACKET_EXPIRED','SEND_UNCONFIRMED','SOCKET_UNAVAILABLE','QUEUE_FULL'].includes(code))runtimeLog?.log('transport.warning',code,null,'warn');
      }
      if(event.origin===location.origin&&event.data?.type==='COR3_INITIAL_FETCH_REQUEST'&&cor3AutomationAllowed())queueMarketRefresh({type:'COR3_INITIAL_FETCH_RUN'},'initial-fetch');
      if (event.data && event.data.type === "COR3_WS_LOG") {
        cor3LogWsMessage(event.data.direction, event.data.message);
      }
      if (event.origin === location.origin && event.data?.type === "COR3_USER_CREDITS" && Number.isFinite(event.data.credits)) {
        const wasBlocked = !Number.isFinite(observedCredits) || event.data.credits > observedCredits;
        observedCredits = event.data.credits;
        if (wasBlocked) reconsiderAfterCreditIncrease();
      }
      if (event.origin === location.origin && event.data?.type === "COR3_USER_CREDITS_DELTA" &&
          Number.isFinite(observedCredits) && Number.isFinite(event.data.amount)) {
        observedCredits = Math.max(0, observedCredits + event.data.amount);
        if (event.data.amount > 0) reconsiderAfterCreditIncrease();
      }
      if (event.data && event.data.type === "COR3_WS_EXPEDITIONS") {
        expeditionLog("expeditions");
        void observeMercExpeditions(event.data.expeditions, event.data.authoritative === true, event.data.partial === true, now);
        var exps = event.data.expeditions || [];
        var hasActive = exps.some(function(e) {
          return mercExpeditionStatus(e)!=='closed';
        });
        if (!hasActive) {
          Cor3CenterStore.get("expeditionLaunchError", function(result) {
            if (result.expeditionLaunchError && !result.expeditionLaunchError.noRetry && !(result.expeditionLaunchError.retryAt > Date.now())) {
              console.log("[COR3 Helper] No active expeditions \u2014 clearing expedition launch error");
              Cor3CenterStore.remove("expeditionLaunchError");
            }
          });
        }
      }
      if (event.origin === location.origin && event.data?.type === "COR3_WS_DECISIONS" && Array.isArray(event.data.decisions)) {
        Cor3CenterStore.set({ expeditionDecisions: event.data.decisions });
        checkAutoChooseFromContent(event.data.decisions, event.data.at ?? now);
      }
      if (event.origin===location.origin && event.data?.type === "COR3_WS_SPECIALISTS" && cor3AutomationAllowed()) {
        stashRental?.receive(event.data);
        if(Array.isArray(event.data.data?.specialists))
          Cor3CenterStore.set({specialistsData:event.data.data,specialistsDataUpdatedAt:now}).catch(()=>{});
      }
      if (event.data && event.data.type === "COR3_WS_STASH") {
        if(Array.isArray(event.data.stash?.items))Cor3CenterStore.set({ stashData: event.data.stash, stashDataUpdatedAt: now });
      }
      if(event.origin===location.origin&&event.data?.type==='COR3_WS_QUOTE_INVALID'&&Object.hasOwn(marketCacheEvents,event.data.marketType)){
        const [key]=marketCacheEvents[event.data.marketType];
        Cor3CenterStore.set({[key+'QuoteInvalidAt']:now}).catch(()=>{});
      }
      if (event.origin === location.origin && Object.hasOwn(marketCacheEvents, event.data?.type)) {
        const [key, availability] = marketCacheEvents[event.data.type];
        const { market, jobsReadId, hasRecentJobs } = event.data;
        const doc = globalThis.Cor3CenterIdentity?.snapshot()?.documentId;
        if (doc && Number.isSafeInteger(jobsReadId) && cor3AutomationAllowed()) {
          Cor3CenterStore.recordMarketJobs({ key, market, jobsReadId, hasRecentJobs }).then(result => {
            if (!result?.saved || !cor3AutomationAllowed() || globalThis.Cor3CenterIdentity?.snapshot()?.documentId !== doc) return;
            globalThis.Cor3InPageControls?.wakeAutoMarket?.(0);
          }).catch(() => {});
        } else {
          Cor3CenterStore.set({ [key]: market, [key + "UpdatedAt"]: now, ...(availability ? { [availability]: true } : {}) }).catch(() => {});
        }
      }
      if (event.data && event.data.type === "COR3_WS_LOADOUT") {
        Cor3CenterStore.set({ loadoutData: event.data.loadout, loadoutAction: event.data.action, loadoutUpdatedAt: now, loadoutError: null });
      }
      if (event.data && event.data.type === "COR3_WS_LOADOUT_ERROR") {
        Cor3CenterStore.set({ loadoutError: event.data.error, loadoutErrorAction: event.data.action, loadoutUpdatedAt: now });
      }
      if (event.data && event.data.type === "COR3_WS_DARK_MARKET_UNREACHABLE") {
        Cor3CenterStore.set({ darkMarketAvailable: false, darkMarketDataUpdatedAt: now, darkMarketMaintenanceEndsAt: event.data.maintenanceEndsAt || null, darkMarketBlockerServer: event.data.blockerServerName || null });
      }
      if (event.data && event.data.type === "COR3_WS_SOYUZ_MARKET_UNREACHABLE") {
        Cor3CenterStore.set({ soyuzMarketAvailable: false, soyuzMarketDataUpdatedAt: now, soyuzMarketMaintenanceEndsAt: event.data.maintenanceEndsAt || null, soyuzMarketBlockerServer: event.data.blockerServerName || null });
      }
      if (event.data && event.data.type === "COR3_WS_USOL_MARKET_UNREACHABLE") {
        Cor3CenterStore.set({ usolMarketAvailable: false, usolMarketDataUpdatedAt: now, usolMarketMaintenanceEndsAt: event.data.maintenanceEndsAt || null, usolMarketBlockerServer: event.data.blockerServerName || null });
      }
      // A startup notification may precede this listener or account admission.
      // Replay only after this document's normal account gate has opened.
      if (event.origin === location.origin && event.data?.type === "COR3_BEARER_TOKEN") {
        const identity = globalThis.Cor3CenterIdentity?.snapshot();
        const token = event.data.token;
        if (!cor3AutomationAllowed() || !identity || typeof token !== "string" ||
            !token.startsWith("Bearer ") || token.length > 16384) return;
        void receiveDailySession(identity, token);
      }
      if (event.origin === location.origin && event.data?.type === "COR3_SESSION_STATUS" &&
          event.data.available === false && cor3AutomationAllowed()) {
        postDailyHackDiag("session.wait", "Waiting for this page's game session", null, "warn");
      }
      if (event.data && event.data.type === "COR3_WEB_VERSION") {
        Cor3CenterStore.set({ webVersion: event.data.version });
      }
      if (event.data && event.data.type === "COR3_SYSTEM_VERSION") {
        Cor3CenterStore.set({ systemVersion: event.data.version });
      }
      if (event.data && event.data.type === "COR3_PATCH_VERSION") {
        Cor3CenterStore.set({ patchVersion: event.data.version });
      }
      if (event.data && event.data.type === "COR3_DAILY_REWARDS") {
        Cor3CenterStore.set({ dailyRewardsData: event.data.rewards });
      }
      if (event.data && event.data.type === "COR3_WS_ARCHIVED_EXPEDITIONS") {
        Cor3CenterStore.set({ archivedExpeditionsData: event.data.data, archivedExpeditionsUpdatedAt: now });
      }
      if (event.data && event.data.type === "COR3_WS_MERCENARIES") {
        Cor3CenterStore.set({ mercenariesData: event.data.data, mercenariesUpdatedAt: now });
      }
      if (event.data?.type === "COR3_CORE_MERCS_DONE" && (!event.data.status || event.data.status === 'ok')) {
        Cor3CenterStore.set({ coreMercsDone: Date.now() });
      }
      if (event.data?.type === "COR3_USOL_MERCS_DONE" && (!event.data.status || event.data.status === 'ok')) {
        Cor3CenterStore.set({ usolMercsDone: Date.now() });
        setInitialMercsReady(true);
      }
      if (event.data && event.data.type === "COR3_WS_USOL_MERCENARIES") {
        Cor3CenterStore.set({ usolMercenariesData: event.data.data, usolMercenariesUpdatedAt: now });
      }
      if (event.data?.type === "COR3_WS_MERC_CONFIGURE" && event.data.mercenaryId && !event.data.quoteRequestId) {
        Cor3CenterStore.get("mercConfigData", (result) => {
          const configs = result.mercConfigData || {};
          configs[event.data.mercenaryId] = event.data.data;
          Cor3CenterStore.set({ mercConfigData: configs, mercConfigUpdatedAt: now });
        });
      }
      if (event.data?.type === "COR3_CORE_MERCS_DONE") receiveMercQuoteBatch(event,'core');
      if (event.data?.type === "COR3_USOL_MERCS_DONE") receiveMercQuoteBatch(event,'usol');
      if (event.data && event.data.type === "COR3_WS_EXPEDITION_ARCHIVED") {
        const archivedId = event.data.data && event.data.data.id;
        if (archivedId) {
          Cor3CenterStore.get("expeditionsData", (result) => {
            const exps2 = result.expeditionsData || [];
            const filtered = exps2.filter((e) => e.id !== archivedId);
            Cor3CenterStore.set({ expeditionsData: filtered, expeditionsDataUpdatedAt: now });
          });
        }
      }
      if (event.data && event.data.type === "COR3_WS_EXPEDITION_CONFIG") {
        Cor3CenterStore.set({ expeditionConfigData: event.data.data });
      }
      if (event.data && event.data.type === "COR3_WS_USOL_EXPEDITION_CONFIG") {
        Cor3CenterStore.set({ usolExpeditionConfigData: event.data.data });
      }
      if (event.origin === location.origin && event.data?.type === 'COR3_WS_CONTAINER_OPENED') {
        const claim = mercClaim;
        if (!currentMercClaim(claim, 'payment') || event.data.expeditionId !== claim.id) return;
        if (!event.data.error && event.data.data) {
          waitForMercMail(claim);
          return;
        }
        const reason = event.data.error?.message ?? event.data.error;
        if (reason === 'insufficient-credits') {
          claim.phase = 'rejected';
          void Promise.all([deferMercCredits('Insufficient credits to open reward container'), clearMercPayment(claim.id)])
            .finally(() => finishMercClaim(claim)).catch(()=>{});
        } else {
          expeditionLog('mercenary-payment-unconfirmed');
          finishMercClaim(claim, true);
        }
      }
      if (event.origin === location.origin && event.data?.type === 'COR3_CONTAINER_NOT_SENT') {
        const claim = mercClaim;
        if (!currentMercClaim(claim, 'payment') || event.data.expeditionId !== claim.id || event.data.claimTicket !== claim.task.id) return;
        claim.phase = 'rejected';
        void clearMercPayment(claim.id).finally(() => finishMercClaim(claim, true)).catch(()=>{});
      }
      if (event.data?.type === 'COR3_AUTO_MERC_LAUNCH_ATTEMPTED') {
        const ticket=getAutomationActive();
        if(matchesMercLaunch(event,ticket)){
          const details=event.data.decision;
          if(mercLaunchAttempt.attemptedAt==null && details && (mercLaunchAttempt.config.insurancePlan||mercLaunchAttempt.config.valuePlan)&&
              typeof details.cover==='boolean'&&Number.isSafeInteger(details.total)&&details.total>=0){
            mercLaunchAttempt.config.hasInsurance=details.cover;
            const validFee=v=>Number.isSafeInteger(v)&&v>=0?v:null;
            Cor3CenterStore.set({mercLaunchDecisionV1:{at:now,total:details.total,cover:details.cover,
              premium:validFee(details.premium),cap:validFee(details.cap),estimated:details.estimated===true,
              method:['risk','odds','price','manual'].includes(details.method)?details.method:null,
              reason:['covered','free','budget','missing','changed','cost'].includes(details.reason)?details.reason:null}}).catch(()=>{});
          }
          mercLaunchAttempt.attemptedAt??=now;
          recheckMercLaunch(mercLaunchAttempt);
        }
      }
      if (event.data && event.data.type === "COR3_WS_INSUFFICIENT_CREDITS") {
        const ticket=getAutomationActive();
        if (!matchesMercLaunch(event,ticket)) return;
        mercLaunchAttempt=null;
        void deferMercCredits("Insufficient credits to launch expedition").catch(()=>{});
        setAutoSendInProgress(false);
        _automationFinish("auto-send");
        setAutoSendExpeditionId(null);
      }
      if (event.origin === location.origin && event.data?.type === 'COR3_MAIL_CLAIMED' && event.data.source === 'EXPEDITION' && event.data.assumed !== true)
        void onExpeditionCollected(event.data.sourceId);
      if (event.data && event.data.type === "COR3_WS_GAMEPLAY") {
        Cor3CenterStore.set({ gameplayData: event.data.data, gameplayDataUpdatedAt: now });
      }
      if (event.data && event.data.type === "COR3_WS_MERC_NOT_AVAILABLE") {
        const ticket = getAutomationActive();
        if (!matchesMercLaunch(event,ticket)) return;
        mercLaunchAttempt=null;
        setAutoSendMercRetryCount(_autoSendMercRetryCount + 1);
        if (_autoSendMercRetryCount <= MAX_MERC_RETRIES) {
          console.log("[COR3 Helper] Auto-send: Mercenary not available \u2014 retry " + _autoSendMercRetryCount + "/" + MAX_MERC_RETRIES + ", refreshing merc data...");
          setAutoSendExpeditionBlocked(false);
          Cor3CenterStore.remove("autoSendExpeditionBlocked");
          setAutoSendInProgress(true);
          if (!getAutomationActive()) setAutomationActive({ type: "auto-send", startedAt: Date.now() });
          _broadcastQueueStatus();
          setTimeout(() => {
            if (!currentMercDispatch(ticket)) return;
            Cor3CenterStore.get('autoSendMerc',({autoSendMerc})=>{
              if (!currentMercDispatch(ticket)) return;
              if (!autoSendMerc?.enabled || creditFloorBlocks(autoSendMerc)) {finishMercQuoteRound(ticket);return;}
              requestCoreMercQuotes(ticket,autoSendMerc);
            });
          }, 2e3 + Math.floor(Math.random() * 1e3));
        } else {
          console.log("[COR3 Helper] Auto-send: Mercenary not available after " + MAX_MERC_RETRIES + " retries \u2014 aborting");
          Cor3CenterStore.set({ mercWarning: {code:"merc-roster-stale"} });
          setAutoSendMercRetryCount(0);
          setAutoSendInProgress(false);
          _automationFinish("auto-send");
        }
      }
      if (event.data && event.data.type === "COR3_WS_EXPEDITION_LAUNCHED") {
        const ticket=getAutomationActive();
        if (!matchesMercLaunch(event,ticket)) return;
        finishConfirmedMercLaunch(ticket);
      }
      if (event.data && event.data.type === "COR3_WS_EXPEDITION_LAUNCH_ERROR") {
        const ticket = getAutomationActive();
        if (!matchesMercLaunch(event,ticket)) return;
        if(holdUnconfirmedMercLaunch(event.data))return;
        const attempted=mercLaunchAttempt.attemptedAt!=null;
        mercLaunchAttempt=null;
        if(event.data.error==='EXPEDITION_SETTINGS_CHANGED'&&event.data.confirmedNotSent===true){
          setAutoSendExpeditionBlocked(false);
          setAutoSendInProgress(false);
          setAutoSendMercRetryCount(0);
          _automationFinish('auto-send',ticket.id);
          Cor3CenterStore.remove('autoSendExpeditionBlocked');
          Cor3CenterStore.get(['autoSendMerc','expeditionsData'],data=>{
            if(data.autoSendMerc?.enabled)checkAutoSendOnExpeditionData(data.expeditionsData);
          });
          return;
        }
        expeditionLog("mercenary-launch-error");
        console.log("[COR3 Helper] Expedition launch error:", event.data.error);
        if (event.data.error === "Maximum 1 active expedition allowed") {
          console.log("[COR3 Helper] Active expedition detected \u2014 blocking auto-send until it completes");
          setAutoSendExpeditionBlocked(true);
          Cor3CenterStore.set({ autoSendExpeditionBlocked: true });
          setAutoSendInProgress(false);
          _automationFinish("auto-send");
          setAutoSendExpeditionId(null);
        } else if (event.data.transient || isTransientBusyMessage(event.data.error)) {
          console.log("[COR3 Helper] Expedition action still in progress \u2014 will retry after state refresh");
          Cor3CenterStore.set({ mercWarning: {code:"merc-action-deferred"} });
          setAutoSendExpeditionBlocked(true);
          Cor3CenterStore.set({ autoSendExpeditionBlocked: true });
          setAutoSendInProgress(false);
          _automationFinish("auto-send");
          setAutoSendExpeditionId(null);
          setTimeout(() => {
            window.postMessage({ type: "COR3_REQUEST_EXPEDITIONS" }, "*");
          }, 8e3);
        } else {
          deferMercConnectionRetry(event.data,attempted);
          Cor3CenterStore.set({
            expeditionLaunchError: {
              code: "merc-launch-refused",
              error: event.data.error,
              retryAfter: event.data.retryAfter,
              timestamp: Date.now()
            }
          });
          Cor3CenterStore.remove("expeditionLaunched");
          setAutoSendInProgress(false);_automationFinish("auto-send");
        }
      }
      if (event.data && event.data.type === "COR3_WS_EXPEDITION_ELITE_REQUIRED") {
        const ticket=getAutomationActive();
        if(!matchesMercLaunch(event,ticket))return;
        const attempt=mercLaunchAttempt;
        mercLaunchAttempt=null;
        void retryMercEliteRejection(ticket,attempt);
      }
      if (event.data && event.data.type === "COR3_WS_EXPEDITION_RETRY_LAUNCH") {
        const ticket = getAutomationActive();
        if (!matchesMercLaunch(event,ticket)) return;
        mercLaunchAttempt=null;
        console.log("[COR3 Helper] Retrying expedition launch");
        Cor3CenterStore.get(["lastExpeditionLaunchData", "autoSendMerc"], (result) => {
          if (currentMercDispatch(ticket) && result.autoSendMerc?.enabled &&
              !expeditionRules.hasDispatchConstraints(result.autoSendMerc) && result.lastExpeditionLaunchData) {
            postMercAutoLaunch(ticket,result.lastExpeditionLaunchData,result.autoSendMerc);
          }
        });
      }
      if (event.data && event.data.type === "COR3_DAILY_HACK_LOG") {
        recordDailyHackDiagnostic({
          ts: event.data.timestamp || Date.now(),
          level: event.data.level || "info",
          step: event.data.step || "log",
          message: event.data.message || "",
          details: event.data.details || null
        });
      }
      if (event.data && event.data.type === "COR3_DAILY_HACK_RUN_FINISHED") {
        if (validDailyLifecycleMessage(event.data)) handleDailyHackRunFinished(event.data);
      }
      if (event.data && ["COR3_FETCH_DAILY_OPS", "COR3_DAILY_HACK_REFRESH"].includes(event.data.type)) {
        const fromSolver = event.data.type === "COR3_DAILY_HACK_REFRESH";
        const messageTicket = event.data.lifecycleTicket;
        const messageEpoch = dailyEpoch();
        const lifecycleValid = () => !fromSolver || (dailyValid(messageEpoch) && validDailyLifecycleMessage({lifecycleTicket:messageTicket}));
        if (!lifecycleValid()) return;
        console.log("[COR3 Helper] Requesting daily ops data");
        withDailyToken((token, sessionValid) => {
          const stillValid = () => lifecycleValid() && sessionValid();
          if (!stillValid()) return;
          if (!token) return;
          fetch("https://svc-corie.cor3.gg/api/user-daily-claim", dailyReadOptions(token)).then((r) => {
            if (!stillValid()) return null;
            if (r.ok) return r.json();
            if (r.status === 400 || r.status === 401 || r.status === 403) {
              Cor3CenterStore.set({ dailyOpsError: "token_expired", dailyOpsErrorUpdatedAt: Date.now() });
              return null;
            }
            return null;
          }).then((data) => {
            if (!stillValid()) return;
            if (typeof data?.hasClaimedToday === "boolean") {
              Cor3CenterStore.set({ dailyOpsData: data, dailyOpsUpdatedAt: Date.now(), dailyOpsError: null });
              fetchDailyRewards2(token, stillValid);
            }
          }).catch(() => {
          });
        });
      }
    });
  }

  // src/content/engine-relay.js
  init_helpers();
  init_auto_update_markets();
  init_auto_send();
  function setupEngineRelay() {
    const solverHints = new Map([
      ["COR3_AUTOJOB_ENABLE_DECRYPT_SOLVER", ["decrypt", "autoDecryptEnabled", injectDecryptSolver]],
      ["COR3_AUTOJOB_ENABLE_SIMPLE_DECRYPT_SOLVER", ["simple", "autoSimpleDecryptEnabled", injectSimpleDecryptSolver]],
      ["COR3_AUTOJOB_ENABLE_ICE_WALL_SOLVER", ["ice", "autoIceWallEnabled", injectIceWallSolver]]
    ]);
    const levels = new Set(["info", "success", "warn", "error", "debug"]);
    function storeSolverStatus(feature, key, event) {
      const { data } = event;
      if (event.origin !== location.origin || !lifecycleScheduler.accepts(feature, data) ||
          typeof data.message !== "string") return;
      const redact = globalThis.Cor3RunLog?.text;
      if (!redact) return;
      const message = redact(data.message.slice(0, 2048)).slice(0, 240);
      const level = levels.has(data.level) ? data.level : "info";
      const code = feature === 'ice' && (data.state === 'complete' || data.state === 'error')
        ? (data.state === 'complete' ? 'ICE_COMPLETE' : 'ICE_ERROR') : null;
      Cor3CenterStore.set({ [key]: { message, level, timestamp: Date.now(), ...(code ? {code} : {}) } }).catch(() => {});
    }
    window.addEventListener("message", (event) => {
      if (event.source !== window) return;
      if (!isContextValid()) return;
      const hint = solverHints.get(event.data?.type);
      if (hint) {
        if (event.origin !== location.origin || !cor3AutomationAllowed()) return;
        const [feature, key, inject] = hint;
        const epoch = lifecycleScheduler.capture(feature);
        if (!lifecycleScheduler.valid(feature, epoch)) return;
        Cor3CenterStore.get(key, (result) => {
          if (result?.[key] === true && isContextValid() &&
              lifecycleScheduler.valid(feature, epoch) && cor3AutomationAllowed()) inject();
        });
        return;
      }
      if (event.data && event.data.type === "COR3_DECRYPT_STATUS") {
        if(event.origin!==location.origin||!lifecycleScheduler.accepts('decrypt',event.data))return;
        const messages={TERMINAL_WATCHING:'终端解密正在等待挑战',TERMINAL_STARTED:'终端解密已开始',TERMINAL_GUESS_SUBMITTED:'终端参数已核对并提交一次',TERMINAL_FEEDBACK_RECEIVED:'终端收到本次反馈，继续缩小候选',TERMINAL_MATCHED:'终端反馈全部匹配',TERMINAL_ALREADY_MATCHED:'终端已有全部匹配记录',TERMINAL_SESSION_CHANGED:'终端挑战已变化，本次操作结束',TERMINAL_NAVIGATION_RECOVERED:'终端已重新定位并核对参数',TERMINAL_NAVIGATION_UNCONFIRMED:'终端参数切换未确认，未提交答案',TERMINAL_FIELDS_CHANGED:'终端字段已变化，未提交答案',TERMINAL_FIELDS_UNSUPPORTED:'终端参数格式暂不支持，未提交答案',TERMINAL_RESPONSE_UNCONFIRMED:'终端本次提交反馈未确认，不重复提交',TERMINAL_FEEDBACK_INCONSISTENT:'终端反馈不一致，停止本次猜测',TERMINAL_FAILED:'终端解密发生错误'};
        const code=event.data.code;if(typeof code!=='string'||!Object.hasOwn(messages,code))return;const level=['TERMINAL_NAVIGATION_UNCONFIRMED','TERMINAL_FIELDS_CHANGED','TERMINAL_FIELDS_UNSUPPORTED','TERMINAL_RESPONSE_UNCONFIRMED','TERMINAL_FEEDBACK_INCONSISTENT','TERMINAL_FAILED'].includes(code)?'warn':'info';
        if(['TERMINAL_STARTED','TERMINAL_GUESS_SUBMITTED','TERMINAL_FEEDBACK_RECEIVED','TERMINAL_MATCHED'].includes(code)&&
           autoJobTask?.valid()&&activeJobRun?.execution?.ticket===autoJobTask.id&&
           activeJobRun.execution.lastStartedJobId&&!activeJobRun.execution.recoveryRequested&&timedActivityRunning()){
          activeJobRun.execution.lastProgressAt=Date.now();
          autoJobTask.renew?.();
        }
        runtimeLog?.log('terminal.'+(level==='warn'?'warning':'progress'),messages[code],{reason:code},level);
        Cor3CenterStore.set({decryptSolverStatus:{message:messages[code],code,level,timestamp:Date.now()}}).catch(()=>{});
      }
      if (event.data?.type === "COR3_ICE_WALL_STATUS") {
        storeSolverStatus("ice", "iceWallSolverStatus", event);
      }
      if (event.data?.type === "COR3_SIMPLE_DECRYPT_STATUS") {
        storeSolverStatus("simple", "simpleDecryptSolverStatus", event);
      }
      if (event.data && event.data.type === "COR3_AUTOJOB_LOG") {
        queueAutoJobLog(event.data.msg, event.data.level);
      }
      if (event.data && event.data.type === "COR3_WS_NETWORK_MAP") {
        Cor3CenterStore.set({ serverMaintenanceMap: event.data.servers });
      }
      if (event.origin===location.origin && event.data?.type === "COR3_WS_MAP_DATA") {
        const {servers,connections}=event.data;
        if(!Array.isArray(servers)||!Array.isArray(connections))return;
        const now=Date.now();
        Cor3CenterStore.set({
          networkMapSummaryV1:event.data.linksKnown===true?{servers:servers.length,links:connections.length,
            hidden:connections.reduce((n,row)=>n+Number(row?.isHidden===true),0),at:now}:null,
          networkMapData: {
            servers: event.data.servers || [],
            connections: event.data.connections || []
          },
          networkMapUpdatedAt: now
        });
      }
      if (event.data && event.data.type === "COR3_DEV_TC_REACH_PROGRESS") {
        Cor3CenterStore.set({ _devTcReachProgress: { log: event.data.log || [] } });
      }
      if (event.data && event.data.type === "COR3_DEV_TC_REACH_RESULT") {
        Cor3CenterStore.set({ _devTcReachResult: { reachable: event.data.reachable, reason: event.data.reason || null, log: event.data.log || [] } });
      }
      if (event.data && event.data.type === "COR3_IP_SEARCH_LOG") {
        if (isContextValid()) {
          try {
            Cor3CenterStore.set({ secretFinderLog: event.data.html });
          } catch (e) {
          }
        }
      }
      if (event.data && event.data.type === "COR3_IP_SEARCH_DONE") {
        if (isContextValid()) {
          try {
            Cor3CenterStore.set({ secretFinderLog: event.data.html });
            Cor3CenterStore.set({ secretFinderEnabled: false });
          } catch (e) {
          }
        }
      }
      if (event.data && event.data.type === "COR3_AUTOJOB_ACCEPTED") {
        if(event.origin!==location.origin||!autoJobTask?.valid()||event.data.runTicket!==autoJobTask.id)return;
        autoJobTask.renew?.();
        if(activeJobRun?.execution?.ticket===autoJobTask.id)activeJobRun.execution.acceptedAt=Date.now();
        Cor3CenterStore.set({autoJobsRunning:true});
        runtimeLog?.log('jobs.accepted','执行器已接收本轮任务');
      }
      if (event.data?.type==="COR3_JOB_RESOURCE_RESERVE"&&event.origin===location.origin){
      const task=autoJobTask,run=activeJobRun,{id,runTicket,serverId,jobId,marketKey}=event.data;
      const target=run?.targets?.get(jobId);
      if(!task?.valid()||task.id!==runTicket||!serverId||target?.serverId!==serverId||target.marketKey!==marketKey||
        typeof id!=='string'||!/^\d{1,16}-\d{1,16}$/.test(id))return;
      const reply=result=>{
        const reserved=task.valid()&&run===activeJobRun&&!timedActivityRunning()&&result?.reserved===true;
        window.postMessage({type:'COR3_JOB_RESOURCE_RESERVED',id,runTicket,reserved},location.origin);
      };
      if(timedActivityRunning())reply(null);
      else Cor3CenterStore.marketJobRun({action:'reserveResourceSearch',ticket:runTicket,jobId,marketKey,serverId}).then(reply,()=>reply(null));
      return;
    }
    if (event.data && event.data.type === "COR3_AUTOJOB_TRACKER_UPDATE") {
        if(event.origin!==location.origin||!autoJobTask?.valid()||event.data.runTicket!==autoJobTask.id||!Array.isArray(event.data.tracker))return;
        autoJobTask.renew?.();
        const tracker=event.data.tracker.slice(0,1000);
        const execution=activeJobRun?.execution;
        if(execution?.ticket===autoJobTask.id){
          const observedAt=Date.now();
          const validStart=at=>Number.isSafeInteger(at)&&at>0&&at>=(execution.dispatchedAt??0)&&at<=observedAt;
          if(execution.batchStartedAt==null&&validStart(event.data.batchStartedAt))execution.batchStartedAt=event.data.batchStartedAt;
          execution.lastTrackerAt=observedAt;
          // Record a game's deadline once, not a failure per sibling skipped
          // because of that same lock. Do not log the job, file or server ID.
          tracker.forEach((row,index)=>{
            if(row?.status!=="skipped" || row.lockBeforeTake || !row.lockExpiresAt ||
              execution.tracker?.[index]?.lockExpiresAt===row.lockExpiresAt)return;
            const until=Date.parse(row.lockExpiresAt);
            if(until>observedAt)globalThis.Cor3ExpeditionDiagnostics?.log?.("game-lock",until);
          });
          execution.tracker=tracker.map(j=>({untouched:j?.status==='pending'&&j.executionStartedAt==null&&!j.alreadyTaken&&!j.takeConfirmed&&!j.canComplete,jobId:j?.jobId,name:j?.name,type:j?.type,serverName:j?.serverName,status:j?.status,error:globalThis.Cor3RunLog?.text(j?.error||'').slice(0,320)||'',
            ...(j?.status==='skipped'&&typeof j.lockExpiresAt==='string'&&Number.isFinite(Date.parse(j.lockExpiresAt))?{lockExpiresAt:j.lockExpiresAt}:{}),
            ...(j?.status==='skipped'&&typeof j.maintenanceEndsAt==='string'&&Number.isFinite(Date.parse(j.maintenanceEndsAt))?{maintenanceEndsAt:j.maintenanceEndsAt}:{}),
            ...(j?.status==='running'&&validStart(j.executionStartedAt)?{executionStartedAt:j.executionStartedAt}:{})}));
          const started=tracker.find(j=>j?.status==='running'&&typeof j.jobId==='string');
          if(started)execution.lastStartedJobId=started.jobId;
          else if(tracker.some(j=>j?.jobId===execution.lastStartedJobId&&['done','failed','skipped','bugged'].includes(j?.status)))
            execution.lastStartedJobId=null;
        }
        Cor3CenterStore.set({ autoJobsTracker: tracker,autoJobsTrackerUpdatedAt:Date.now() });
      }
      if (event.data && event.data.type === "COR3_AUTOJOB_DONE") {
        if(event.origin!==location.origin||!autoJobTask?.valid()||event.data.runTicket!==autoJobTask.id)return;
        const execution=activeJobRun?.execution;
        const scope=activeJobRun?.scope;
        const recoverPending=execution?.ticket===autoJobTask.id&&!execution.manualStop&&event.data.tokenExpired!==true&&
          (execution.recoveryRequested===true||event.data.dialogDeferred===true||!!execution.lastStartedJobId||
           execution.tracker?.some(row=>row.untouched||row.status==='unconfirmed')===true);
        if(execution?.ticket===autoJobTask.id){
          execution.finishedAt=Date.now();
          if(recoverPending)execution.recoveryRequested=true;
        }
        setAutoJobsActive(false);const doneTask=autoJobTask;autoJobTask=null;
        const generation=globalThis.Cor3Automation?.snapshot?.().generation;
        void Promise.resolve(Cor3CenterStore.marketJobRun({action:'finish',ticket:doneTask.id,unknownId:execution?.lastStartedJobId,recoverPending}))
          .then(result=>{
            if(result?.finished&&Number.isFinite(result.recheckAt)&&!execution?.manualStop&&event.data.tokenExpired!==true){
              recheckInterruptedMarketJobs(generation,scope,result.recheckAt);
              runtimeLog?.log('jobs.recovery.scheduled','稍后核对本轮委托的游戏记录');
            }
          }).catch(()=>runtimeLog?.log('jobs.recovery.read-unconfirmed','委托恢复读取未确认',null,'warn'));
        doneTask.finish();globalThis.Cor3NetworkRuntime?.recheckMarkets?.();
      }
      if (event.data && event.data.type === "COR3_AUTOJOB_ICE_WALL_RELOAD") {
        if(event.origin!==location.origin || !cor3AutomationAllowed() || !autoJobTask?.valid() || event.data.runTicket!==autoJobTask.id)return;
        const locked=event.data.lockedJob,scope=networkScope();
        if(locked?.jobId && scope){
          void Cor3CenterStore.get("autoJobsLockedJobs").then(prev=>{
            const current=networkScope();
            if(scope.accountId!==current?.accountId || scope.documentId!==current.documentId)return;
            const list=(prev.autoJobsLockedJobs||[]).filter(j=>j.jobId!==locked.jobId);
            return Cor3CenterStore.set({autoJobsLockedJobs:[...list,locked]});
          }).catch(()=>{});
        }
        runtimeLog?.log('page.ice-wait','ICE Wall 等待安全通道，观察页面是否恢复');

      }
      if (event.origin === location.origin && event.data?.type === "COR3_ALL_MARKETS_REFRESHED" &&
          ["ok", "partial", "cancelled"].includes(event.data.status)) {
        setMarketRefreshInProgress(false);
        if (event.data.status === "ok") Cor3CenterStore.set({ _allMarketsRefreshed: Date.now() });
      }
      if (event.data && event.data.type === "COR3_TOKEN_EXPIRED") {
        dailySession = null;
        setMarketRefreshInProgress(false);
        Promise.resolve().then(() => (init_auto_update_markets(), auto_update_markets_exports)).then((m) => m.setSeqRefreshRunning(false));
        setInitialFetchDone(false);
        Cor3CenterStore.remove(["initialFetchDoneAt", "sessionAuthDocumentId", "sessionAuthReadyAt"]);
        if (autoSendInProgress) {
          cancelMercAutoLaunch(null);
          mercLaunchAttempt=null;
          console.log("[COR3 Helper] Token expired \u2014 aborting in-progress auto-send");
          setAutoSendInProgress(false);
          setAutoSendExpeditionId(null);
          setAutoSendDeferredWaiting(false);
          setAutoSendMercRetryCount(0);
          _automationFinish("auto-send");
        }
        console.log("[COR3 Helper] Token expired \u2014 cleared market refresh flags, gating automations until initial fetch done");
      }
      if (event.data && event.data.type === "COR3_INITIAL_FETCH_DONE") {
        setInitialFetchDone(true);
        Cor3CenterStore.set({ initialFetchDoneAt: Date.now() });
        console.log("[COR3 Helper] Initial fetch done \u2014 automations unblocked");
        Cor3CenterStore.get("expeditionsData", (result) => {
          if (result.expeditionsData) {
            checkAutoSendOnExpeditionData(result.expeditionsData);
          }
        });
      }
      if (event.data && event.data.type === "COR3_AUTOJOB_SAVE_COMPLETED") {
        if(event.origin!==location.origin||!autoJobTask?.valid()||event.data.runTicket!==autoJobTask.id)return;
        void Cor3CenterStore.marketJobRun({action:'results',ticket:autoJobTask.id,jobs:event.data.jobs});
      }
      if (event.data && event.data.type === "COR3_VALUABLE_LOG") {
        queueValuableLog(event.data.msg, event.data.level);
      }
      if (event.data && event.data.type === "COR3_VALUABLE_SERVERS_UPDATE") {
        Cor3CenterStore.set({ valuableServersData: event.data.data });
      }
      if (event.data && event.data.type === "COR3_VALUABLE_DOWNLOADS_UPDATE") {
        Cor3CenterStore.set({ valuableDownloadsData: event.data.data });
      }
      if (event.data && event.data.type === "COR3_VALUABLE_MAINTENANCE_UPDATE") {
        Cor3CenterStore.set({ valuableMaintenanceData: event.data.data });
      }
      if (event.origin === location.origin && event.data?.type === "COR3_VALUABLE_FORCE_MAINT_BATCH_PROGRESS") {
        Cor3CenterStore.get("forceMaintenanceInProgress", function(res) {
          var fm = res.forceMaintenanceInProgress;
          if (fm?.batch && Array.isArray(fm.serverIds) && fm.serverIds.includes(event.data.currentServerId)) {
            Cor3CenterStore.set({ forceMaintenanceInProgress: {...fm,currentServerId:event.data.currentServerId} });
          }
        });
      }
      if (event.origin === location.origin && event.data?.type === "COR3_VALUABLE_FORCE_MAINT_SERVER_DONE") {
        const {serverId, maintenanceEndsAt} = event.data;
        if (typeof serverId === "string" && typeof maintenanceEndsAt === "string" && Date.parse(maintenanceEndsAt) > Date.now()) {
          Cor3CenterStore.set({ valuableForceMaintenanceServerDone: {serverId, maintenanceEndsAt, ts:Date.now()} });
        }
      }
      if (event.origin === location.origin && event.data?.type === "COR3_VALUABLE_FORCE_MAINT_DONE") {
        var fmDoneData = { done: true };
        if (event.data.error) {
          fmDoneData.error = event.data.error;
          fmDoneData.blockerName = event.data.blockerName || null;
          fmDoneData.remainingMs = event.data.remainingMs || null;
          fmDoneData.targetServer = event.data.targetServer || null;
        }
        Cor3CenterStore.set({ valuableForceMaintenanceDone: fmDoneData });
        Cor3CenterStore.remove("forceMaintenanceInProgress");
      }
      if (event.data && event.data.type === "COR3_VALUABLE_DONE") {
        Cor3CenterStore.set({ valuableSearchRunning: false, valuableSellerRunning: false });
        _automationFinish("auto-valuable");
      }
    });
  }

  // src/content/index.js
  init_auto_send();

  // stub-ns:stub-auto-chat
  function setupAutoChat() {
  }

  // src/content/index.js
  setupWsRelay();
  setupMessageListener();
  setupEngineRelay();
  setupAutoChat();
  setTimeout(() => {
    Cor3CenterStore.get("expeditionsData", (result) => {
      if (result.expeditionsData) {
        console.log("[COR3 Helper] Page load: checking cached expedition data for auto-send");
        checkAutoSendOnExpeditionData(result.expeditionsData);
      }
    });
  }, 5e3);
  function relayMercInsurance() {
    Cor3CenterStore.get("autoSendMerc", (data) => {
      window.postMessage({
        type: "COR3_SET_MERC_INSURANCE",
        hasInsurance: !!(data.autoSendMerc && data.autoSendMerc.autoInsurance!==true && data.autoSendMerc.hasInsurance)
      }, "*");
    });
  }
  relayMercInsurance();
  Cor3CenterStore.onChanged.addListener((changes, area) => {
    if(area==='local'&&changes.highlightValuablesEnabled)fileMarkers?.changed();
    if(area==='local'&&changes.autoStashRenewEnabled)stashRental?.schedule(1000);
    if (area !== "local" || !changes.autoSendMerc) return;
    relayMercInsurance();
    const newVal = changes.autoSendMerc.newValue || {};
    ++mercDecisionRevision;
    cancelMercAutoLaunch(newVal);
    rememberMercInterval(newVal);
    if (!newVal.enabled) {
      clearMercConnectionRetry();
      if (newVal.decideWhenManual === true && newVal.autoDecide !== false) {
        mercCheckAt = 0;
        void checkMercDeadline();
      }
    }
    if (newVal.enabled) {
      console.log("[COR3 Helper] Auto-send settings changed \u2014 checking expedition data");
      Cor3CenterStore.get("expeditionsData", (result) => {
        if (result.expeditionsData) {
          checkAutoSendOnExpeditionData(result.expeditionsData);
        }
      });
    }
  });
  window.addEventListener("error", (e) => {
    if (typeof cor3LogEntry === "function") {
      cor3LogEntry("error-logs", (e.filename || "") + ":" + (e.lineno || 0) + " " + (e.message || ""), "error");
    }
  });
  window.addEventListener("unhandledrejection", (e) => {
    if (typeof cor3LogEntry === "function") {
      var msg = e.reason ? e.reason.stack || e.reason.message || String(e.reason) : "Unhandled rejection";
      cor3LogEntry("error-logs", msg, "error");
    }
  });
  Cor3CenterStore.remove("initialFetchDoneAt");
  Cor3Automation.onStop(() => {
    syncMarketPolling();
    fileMarkers?.reset();
    dailySession = null;
    globalThis.Cor3InPageControls?.stopAutoMarket();
    clearTimeout(interruptedMarketTimer);
    interruptedMarketTimer=null;
    network().cancel();dailyNetworkTask=null;
    mercLaunchAttempt=null;
    observedCredits = undefined;mercCreditHold=null;mercConnectionRetry=null;lastMercConnectionProbe=null;mercCheckScope=null;mercCheckAt=0;mercClaimReadAt=0;_collectedExpeditionIds.clear();disabledRecoveryScope=null;lastPageWait=null;recoveryMonitor?.reset();
    _automationQueue = [];
    _automationActive = null;
    _broadcastQueueStatus();
    setAutoJobsActive(false);
    setSeqRefreshRunning(false);
    setMarketRefreshInProgress(false);
    setAutoSendInProgress(false);
    setAutoSendExpeditionId(null);
    clearMercQuoteRound();
    setAutoSendDeferredWaiting(false);
    setAutoSendMercRetryCount(0);
    _clearDronePending();
    autoDroneInProgress = false;
    autoDroneOptionsScope = null;
    autoDroneClaim = null;
    stopDroneClaimCheck();
    autoDroneResolvedEvents.clear();
    recentDroneFlights.clear();
    _droneRateLimit = null;
    lastAutoLaunch = refusedAutoLaunch = null;
    fullRepairReceipt = null;
    if (_droneOptionsRefreshTimer) clearTimeout(_droneOptionsRefreshTimer);
    _droneOptionsRefreshTimer = null;
    lastDroneOptionsRead = null;
    stopExpeditionMailRead();
    interruptedSortCheck=null;
    scheduleBonusMail(false);
    expeditionMailbox?.reset();
    stashRental?.reset();
    clearDailyHackTimer();
    releaseDailyHackLock();
    _dailyHackAutoStarted = false;
    for (const type of ["COR3_AUTOJOB_STOP", "COR3_VALUABLE_STOP", "COR3_STOP_DAILY_HACK"]) window.postMessage({ type }, "*");
    window.postMessage({ type: "COR3_ANTI_AFK_TOGGLE", enabled: false }, "*");
    Cor3CenterStore.set({ autoJobsRunning: false, autoJobsQueue: [], valuableSearchRunning: false, valuableSellerRunning: false, forceMaintenanceInProgress: false, stashSortNotice: "Automation stopped. Already submitted actions cannot be undone; check any unfinished sorting table.", automationMasterPaused: true });
  });
  // CENTER_CURRENT_GENERATION_START: account features remain on the original gate.
  Cor3Automation.onReady(runToken=>{
    if(!Cor3Automation.validRun(runToken))return;
    const queue = network().snapshot();
    const scope={accountId:queue.accountId,documentId:queue.documentId};
    if (queue.active !== 'auto-jobs' && !queue.queued.includes('auto-jobs')) {
      Cor3CenterStore.reconcileJobs({inactive:true}).then(({cleared,recheckAt}) => {
        if ((cleared||Number.isFinite(recheckAt)) && Cor3Automation.validRun(runToken) && sameRecoveryScope(scope,networkScope())) {
          if(cleared)globalThis.Cor3RuntimeLog?.log('jobs.interrupted','旧页面的委托执行已中断；未确认结果保留在历史中',null,'warn');
          recheckInterruptedMarketJobs(runToken,scope,recheckAt);
          globalThis.Cor3InPageControls?.wakeAutoMarket(0);
        }
      }).catch(() => {});
    }
    globalThis.Cor3InPageControls?.startAutoMarket();
    globalThis.Cor3RuntimeLog?.log('page.ready','当前账号页面许可已确认');
    const recovery=globalThis.Cor3PageLifetime?.takeRecovery?.(networkScope());
    if(recovery)globalThis.Cor3RuntimeLog?.log('page.recovered',recovery);
    globalThis.Cor3RequestBootstrap?.();
    expeditionMailbox?.requestMail();
    stashRental?.schedule(15000);
    window.postMessage({type:'COR3_SESSION_REPLAY_REQUEST'},location.origin);
    Cor3CenterStore.get(['autoUpdateMarkets','autoDailyHackEnabled','stashSorting','autoClaimOtherMailEnabled'],data=>{
      if(!Cor3Automation.validRun(runToken))return;
      scheduleBonusMail(data.autoClaimOtherMailEnabled);
      if (data.stashSorting===true) {
        interruptedSortCheck={scope:networkScope(),finished:false,pending:false};
        requestInterruptedSortProof();
      }
      setAutoUpdateMarkets(data.autoUpdateMarkets===true);
      if(data.autoUpdateMarkets===true)_initAutoUpdateMarketsTimer();
      if(data.autoDailyHackEnabled===true){lifecycleScheduler.enable('daily');autoStartDailyHackOnLoad();}
    });
    checkAutoDrone(true);
  });
  Cor3ThreeAutomation.onStop(()=>{stopDecryptSolver();stopIceWallSolver();stopSimpleDecryptSolver();});
  Cor3ThreeAutomation.onReady((runToken,data)=>{
    if(!Cor3ThreeAutomation.validRun(runToken))return;
    for(const [feature,key,start] of [['decrypt','autoDecryptEnabled',injectDecryptSolver],['ice','autoIceWallEnabled',injectIceWallSolver],['simple','autoSimpleDecryptEnabled',injectSimpleDecryptSolver]]){
      if(data[key]!==true)continue;
      lifecycleScheduler.enable(feature);
      if(Cor3ThreeAutomation.validRun(runToken))start();
    }
  });
  // END_CENTER_CURRENT_GENERATION_START

})();




