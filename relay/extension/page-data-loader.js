/* Page-lifetime read bootstrap. Runs independently of either Helper panel. */
(function(root){'use strict';
 const same=(a,b)=>!!a&&!!b&&a.accountId===b.accountId&&a.documentId===b.documentId,CACHE_MS=root.Cor3InPageControlsFactory?.cacheMs||5*60*1000;
 function create({client=()=>root.Cor3InPageControls,identity=root.Cor3CenterIdentity,allowed=()=>root.Cor3Automation?.allowed()===true,now=()=>Date.now(),setTimer=setTimeout,clearTimer=clearTimeout}={}){
  const settledDelay=60000;
  let requested=false;
  let timer=null,stopped=false,historyParked=false,flight=false,epoch=0,session=0,scope=null,cycle=true,settledAt=null,state={phase:'waiting-permission'},retries=0,retryAt=null,retryKinds=null,lateCheckAt=null,readFailures=0,recoverAt=null;
  let lastClock=null;
  function clock(){
   const at=now();
   if(lastClock!==null&&at<lastClock){
    // Keep local retry delays bounded when the wall clock is corrected backwards.
    const rebase=deadline=>deadline===null?null:at+Math.max(0,deadline-lastClock);
    recoverAt=rebase(recoverAt);
    retryAt=rebase(retryAt);
    lateCheckAt=rebase(lateCheckAt);
    if(state.phase==='retrying')state.nextRetryAt=recoverAt;
    if(state.phase==='partial')state.nextRetryAt=retryAt;
   }
   lastClock=at;
   return at;
  }
  function schedule(ms){clearTimer(timer);timer=null;if(stopped||historyParked)return;timer=setTimer(()=>{timer=null;void tick();},ms);timer?.unref?.();}
  async function tick(){
   if(stopped||historyParked||flight)return;flight=true;const ticket=epoch;let delay=settledDelay,retryingKinds=false;
   try{
    const current=identity?.snapshot();
    const controls=current&&allowed()?client():null;
    if(!controls){scope=null;state={phase:'waiting-permission'};cycle=true;return;}
    if(!same(current,scope)){scope={accountId:current.accountId,documentId:current.documentId};++session;cycle=true;settledAt=null;retries=0;retryAt=null;retryKinds=null;lateCheckAt=null;readFailures=0;recoverAt=null;state={phase:'checking'};}
    if(!cycle){delay=settledDelay;return;}
    const at=clock();
    if(recoverAt!==null&&at<recoverAt){delay=recoverAt-at;return;}
    if(state.phase==='partial'){
     if(retryAt!==null&&at>=retryAt){retryKinds=state.failed?.filter(k=>['loadout','expeditions','drone','daily','markets'].includes(k))||[];if(retryKinds.length){++session;++retries;retryingKinds=true;}retryAt=null;lateCheckAt=null;}
     else if(lateCheckAt!==null&&at>=lateCheckAt)lateCheckAt=null;
     else{delay=Math.min(lateCheckAt??Infinity,retryAt??Infinity)-at;if(!Number.isFinite(delay)){cycle=false;delay=settledDelay;}return;}
    }
    const captured={...scope},result=await controls.autoRead(captured,session,retryKinds);
    if(stopped||ticket!==epoch||!allowed()||!same(captured,identity.snapshot()))return;
    const receivedAt=clock();
    readFailures=0;recoverAt=null;
    const firstPartial=state.phase!=='partial'||retryingKinds;
    state={...result,scope:captured,retries};
    if(result.phase==='complete'){cycle=false;settledAt=receivedAt;retryAt=null;retryKinds=null;delay=settledDelay;}
    else if(result.phase==='partial'){
     if(settledAt===null)settledAt=receivedAt;
     if(firstPartial)lateCheckAt=receivedAt+5000;
     if(retryAt===null&&retries<3)retryAt=receivedAt+30000*Math.pow(2,retries);
     state.nextRetryAt=retryAt;
     cycle=lateCheckAt!==null||retryAt!==null;
     delay=cycle?Math.min(lateCheckAt??Infinity,retryAt??Infinity)-receivedAt:settledDelay;
    }
    else{settledAt=null;delay=result.phase==='waiting'?2000:750;}
   }catch(error){
    if(!stopped&&ticket===epoch){
     cycle=true;
     if(!same(scope,identity?.snapshot())||!allowed()||['PAGE_ACCOUNT_UNAVAILABLE','PAGE_BINDING_UNAVAILABLE','PAGE_AUTOMATION_PAUSED','PAGE_CHANGED'].includes(error?.code)){
      state={phase:'waiting-permission'};readFailures=0;recoverAt=null;
     }else{
      delay=Math.min(30000,2000*2**Math.min(readFailures++,4));recoverAt=clock()+delay;
      state={phase:'retrying',scope:{...scope},nextRetryAt:recoverAt};
     }
    }
   }
   finally{flight=false;if(!stopped)schedule(requested?0:delay);requested=false;}
  }
  function ensure(){
   if(stopped||historyParked)return;
   const at=clock(),expires=Number.isFinite(state.freshUntil)?state.freshUntil:settledAt===null?null:settledAt+CACHE_MS;
   const expired=settledAt!==null&&(at<settledAt||expires!==null&&at>=expires);
   if(expired){cycle=true;++epoch;++session;settledAt=null;retries=0;retryAt=null;retryKinds=null;lateCheckAt=null;state={phase:'checking'};}
   // Panel openings in the same document share the existing read cadence.
   if(!expired&&(flight||timer!==null)&&state.phase!=='waiting-permission'&&same(scope,identity?.snapshot()))return;
   if(flight)requested=true;
   else schedule(0);
  }
  function suspend(){if(stopped)return;++epoch;scope=null;cycle=true;settledAt=null;retries=0;retryAt=null;retryKinds=null;lateCheckAt=null;readFailures=0;recoverAt=null;state={phase:'waiting-permission'};schedule(settledDelay);}
  function stop(){if(stopped)return;stopped=true;++epoch;clearTimer(timer);timer=null;scope=null;state={phase:'closed'};}
  function park(){if(stopped)return;historyParked=true;suspend();}
  function restore(){if(stopped||!historyParked)return;historyParked=false;ensure();}
  return Object.freeze({start:ensure,ensure,suspend,park,restore,stop,status:()=>({...state,...(state.scope?{scope:{...state.scope}}:{}),...(state.failed?{failed:[...state.failed]}:{})})});
 }
 root.Cor3PageDataLoaderFactory=Object.freeze({create});
 if(root.window?.top!==root.window||!root.Cor3InPageControls||root.Cor3PageDataLoader)return;
 const loader=create();root.Cor3PageDataLoader=loader;
 root.Cor3Automation?.onReady?.(()=>loader.ensure());
 root.Cor3Automation?.onStop?.(()=>loader.suspend());
 root.window.addEventListener('pagehide',event=>{
  if(event?.isTrusted===false)return;
  if(event?.persisted===true)loader.park();else loader.stop();
 });
 root.window.addEventListener('pageshow',event=>{if(event?.isTrusted!==false&&event?.persisted===true)loader.restore();});
 loader.start();
})(globalThis);
