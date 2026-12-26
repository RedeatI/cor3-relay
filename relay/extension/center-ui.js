/* One privileged UI is pinned once to its own browser window and one binding generation. */
(function(root){'use strict';const api=root.chrome||root.browser;let fixed=null,fixedBrowserDocument=null,invalid=false,inflight=null,initialization=null,ownerWindowId=null,ownerWindow=null,lastTransient=null,retryAfter=0,closed=false,parked=false,viewGeneration=0,retryTimer=null,cancelRetry=null;
 const fields=['windowId','tabId','accountId','documentId','url','epoch'];const same=(a,b)=>a&&b&&fields.every(k=>a[k]===b[k]);
 function status(id,values){
  const card=root.document?.querySelector?.('.popup-connection');
  if(card?.dataset){
   const state=id==='binding.accountVerified'?'ready':id==='binding.retrying'?'reading':'attention';
   if(card.dataset.connection!==state){
    card.dataset.connection=state;
    if(state==='ready')root.Cor3RelayMotion?.celebrate(card);
   }
  }
  const node=root.document?.getElementById('centerAccountStatus')||root.document?.getElementById('centerConnectionStatus');
  if(node)root.Cor3UiLanguage?.setMessage?.(node,id,values);
  const warning=root.document?.getElementById('centerAccountWarning');
  if(warning){
   const normal=id==='binding.accountVerified'||id==='binding.devtoolsAttached'||id==='binding.retrying';
   warning.hidden=normal;
   if(!normal)root.Cor3UiLanguage?.setMessage?.(warning,id,values);
  }
 }
 const reasons={
  CENTER_RECEIVER_UNAVAILABLE:'binding.receiverUnavailable',
  CENTER_PROBE_TIMEOUT:'binding.probeTimeout',
  CENTER_IDENTITY_SELECTOR_MISSING:'binding.identityMissing',
  CENTER_IDENTITY_SELECTOR_MULTIPLE:'binding.identityAmbiguous',
  CENTER_IDENTITY_HIDDEN:'binding.identityHidden',
  CENTER_IDENTITY_FORMAT:'binding.identityFormat',
  CENTER_IDENTITY_UNAVAILABLE:'binding.identityUnavailable',
  CENTER_IDENTITY_REVOKED:'binding.identityRevoked',
  CENTER_MIGRATION_INCOMPLETE:'binding.migrationIncomplete',
  CENTER_MIGRATION_REVIEW_REQUIRED:'binding.migrationReview',
  CENTER_MIGRATION_UNAVAILABLE:'binding.migrationUnavailable',
  CENTER_WINDOW_UNAVAILABLE:'binding.windowUnavailable',
  CENTER_ACCOUNT_AMBIGUOUS:'binding.accountAmbiguous',
  CENTER_ACCOUNT_NOT_FOUND:'binding.accountNotFound',
  CENTER_ACCOUNT_NOT_READY:'binding.accountNotReady',
  CENTER_OTHER_WINDOW_BOUND:'binding.otherWindowBound',
  CENTER_AUTO_BUSY:'binding.otherWindowBusy',
  CENTER_BINDING_REVOKED:'binding.bindingRevoked'
 };
 const transient=new Set(['CENTER_IDENTITY_SELECTOR_MISSING','CENTER_IDENTITY_HIDDEN','CENTER_IDENTITY_FORMAT','CENTER_ACCOUNT_NOT_READY','CENTER_RECEIVER_UNAVAILABLE','CENTER_PROBE_TIMEOUT']);
 const layoutFaults=new Set(['CENTER_ACCOUNT_AMBIGUOUS','CENTER_ACCOUNT_NOT_FOUND']);
 const readyListeners=new Set(),pageListeners=new Set();
 let tabTimer=null,watchingTabs=false;
 function releaseTabs(){
  if(tabTimer!==null)root.clearTimeout?.(tabTimer);
  tabTimer=null;
  if(!watchingTabs)return;
  watchingTabs=false;
  api.tabs?.onUpdated?.removeListener?.(tabUpdated);
  api.tabs?.onRemoved?.removeListener?.(tabRemoved);
  api.tabs?.onAttached?.removeListener?.(tabAttached);
  api.tabs?.onDetached?.removeListener?.(tabDetached);
 }
 function tabUpdated(id,change,tab){
  if(tab?.windowId!==ownerWindowId||(!change?.url&&change?.status!=='complete'))return;
  if(!/^https:\/\/(?:os\.)?cor3\.gg\//.test(tab.url||change.url||'')&&lastTransient!=='CENTER_ACCOUNT_AMBIGUOUS')return;
  if(change.status==='complete'&&!fixed&&!invalid&&!closed&&!parked){
   for(const fn of pageListeners)Promise.resolve().then(fn).catch(()=>{});
  }
  wakeBinding();
 }
 function tabRemoved(id,info){if(info?.windowId===ownerWindowId&&!info?.isWindowClosing)wakeBinding();}
 function tabAttached(id,info){if(info?.newWindowId===ownerWindowId)wakeBinding();}
 function tabDetached(id,info){if(info?.oldWindowId===ownerWindowId)wakeBinding();}
 function wakeBinding(){
  if(!lastTransient||fixed||invalid||closed||parked||typeof root.setTimeout!=='function'||tabTimer!==null)return;
  tabTimer=root.setTimeout(()=>{
   tabTimer=null;
   if(!lastTransient||fixed||invalid||closed||parked)return;
   retryAfter=0;
   void initialize().catch(()=>{});
  },200);
 }
 function watchTabs(){
  if(watchingTabs||ownerWindowId===null||fixed||invalid||closed||parked)return;
  watchingTabs=true;
  api.tabs?.onUpdated?.addListener?.(tabUpdated);
  api.tabs?.onRemoved?.addListener?.(tabRemoved);
  api.tabs?.onAttached?.addListener?.(tabAttached);
  api.tabs?.onDetached?.addListener?.(tabDetached);
 }
 function onGamePage(fn){
  if(typeof fn!=='function'||closed||fixed||invalid)return ()=>{};
  pageListeners.add(fn);
  return ()=>pageListeners.delete(fn);
 }
 function onBound(fn){
  if(typeof fn!=='function'||closed||fixed||invalid)return ()=>{};
  readyListeners.add(fn);
  return ()=>readyListeners.delete(fn);
 }
 const pendingProofs=new Set();
 const viewCurrent=generation=>!closed&&!parked&&generation===viewGeneration;
 function checkView(generation=viewGeneration){if(!viewCurrent(generation))throw Error('CENTER_UI_CLOSED');}
 function queryBinding(message){
  const generation=viewGeneration;
  if(!viewCurrent(generation))return Promise.reject(Error('CENTER_UI_CLOSED'));
  let timer;
  let cancel;
  const deadline=new Promise((_,reject)=>{
   cancel=()=>reject(Error('CENTER_UI_CLOSED'));
   if(typeof root.setTimeout==='function')timer=root.setTimeout(()=>reject(Error('CENTER_PROBE_TIMEOUT')),10000);
  });
  pendingProofs.add(cancel);
  const request=Promise.resolve().then(()=>{
   checkView(generation);
   return api.runtime.sendMessage(message);
  }).then(result=>{
   checkView(generation);
   if(result===undefined)throw Error('CENTER_RECEIVER_UNAVAILABLE');
   return result;
  },()=>{throw Error(viewCurrent(generation)?'CENTER_RECEIVER_UNAVAILABLE':'CENTER_UI_CLOSED');});
  return Promise.race([request,deadline]).finally(()=>{
   pendingProofs.delete(cancel);
   if(timer!==undefined)root.clearTimeout(timer);
  });
 }
 const pause=ms=>new Promise((resolve,reject)=>{cancelRetry=()=>reject(Error('CENTER_UI_CLOSED'));retryTimer=root.setTimeout(()=>{retryTimer=null;cancelRetry=null;resolve();},ms);});
 function suspend(event){
  if(event?.isTrusted===false||closed)return;
  parked=event?.persisted===true&&!!fixed;
  closed=!parked;
  ++viewGeneration;
  releaseTabs();
  readyListeners.clear();
  pageListeners.clear();
  inflight=null;
  for(const cancel of pendingProofs)cancel();
  if(retryTimer!==null)root.clearTimeout?.(retryTimer);
  retryTimer=null;cancelRetry?.();cancelRetry=null;
  if(closed){unwatchDesk();root.removeEventListener?.('pagehide',suspend);root.removeEventListener?.('pageshow',restore);}
 }
 function restore(event){
  if(event?.isTrusted===false||event?.persisted!==true||!parked)return;
  parked=false;
 }
 root.addEventListener?.('pagehide',suspend);
 root.addEventListener?.('pageshow',restore);
 const detached=root.location?.href===api.runtime.getURL('popup.html?mode=popout');
 function deskNavigation(id,change){
  if(id===fixed?.tabId&&(change.status==='loading'||change.url!==undefined))markInvalid();
 }
 function deskRemoval(id){if(id===fixed?.tabId)markInvalid();}
 function deskFocus(){if(fixed&&!invalid&&!closed&&!parked)void binding().catch(()=>{});}
 function unwatchDesk(){
  if(!detached)return;
  api.tabs?.onUpdated?.removeListener?.(deskNavigation);
  api.tabs?.onRemoved?.removeListener?.(deskRemoval);
  root.removeEventListener?.('focus',deskFocus);
 }
 function markInvalid(){
  if(invalid)return;
  invalid=true;
  // A replacement page is a new authority. Reopen only the extension view, by
  // user gesture, without replaying old commands or refreshing the game tab.
  const reopen=!detached&&root.document?.getElementById('centerReopen');
  if(reopen&&typeof root.location?.reload==='function'){
   status('binding.pageChanged');
   reopen.hidden=false;
   reopen.onclick=event=>{
    if(!event.isTrusted||!invalid||closed||parked||reopen.disabled)return;
    reopen.disabled=true;
    try{root.location.reload();}catch{reopen.disabled=false;status('binding.reopen');}
   };
  }else status('binding.reopen');
  if(detached){
   unwatchDesk();
   const connection=root.document?.getElementById('centerConnectionStatus');
   if(connection)connection.hidden=true;
   const grid=root.document?.getElementById('popoutGrid');
   if(grid)grid.inert=true;
   root.document?.body?.classList?.add('desk-stale');
   if(typeof root.CustomEvent==='function')root.dispatchEvent?.(new root.CustomEvent('relay-desk-stale'));
  }
 }
 function fail(){markInvalid();throw Error('CENTER_UI_REOPEN_REQUIRED')}
 async function captureOwnerWindow(generation){
  const w=await api.windows.getCurrent({populate:false});
  checkView(generation);
  if(!Number.isSafeInteger(w?.id)||w.id<0||w.type!=='normal')throw Error('CENTER_WINDOW_UNAVAILABLE');
  ownerWindowId=w.id;
  return w;
 }
 function initialize(){const generation=viewGeneration;if(!viewCurrent(generation))return Promise.reject(Error('CENTER_UI_CLOSED'));if(initialization){if(!fixed&&lastTransient&&Date.now()>=retryAfter){initialization=null;lastTransient=null;}else return initialization;}initialization=(async()=>{
  try{
   if(root.location?.href===api.runtime.getURL('popup.html?mode=popout')){
    const w=await api.windows.getCurrent({populate:false});
    if(w?.type!=='popup')throw Error('CENTER_WINDOW_UNAVAILABLE');
    const r=await queryBinding({type:'relayDeskResolve'});
    if(!r?.ok||!r.tab)throw Error('CENTER_BINDING_REVOKED');
    checkView(generation);fixed=Object.freeze(Object.fromEntries(fields.map(k=>[k,r.tab[k]])));
    ownerWindowId=fixed.windowId;
    api.tabs?.onUpdated?.addListener?.(deskNavigation);
    api.tabs?.onRemoved?.addListener?.(deskRemoval);
    root.addEventListener?.('focus',deskFocus);
    status('binding.accountVerified',{account:fixed.accountId});return fixed;
   }
   if(root.location?.href===api.runtime.getURL('devtools-panel.html')){
    const id=api.devtools?.inspectedWindow?.tabId;
    if(!Number.isSafeInteger(id)||id<0)throw Error('CENTER_WINDOW_UNAVAILABLE');
    const before=await api.tabs.get(id);
    const r=await queryBinding({type:'centerResolve'});
    const b=r?.ok?r.tab:null;
    if(!b||before?.id!==id||before.windowId!==b.windowId||id!==b.tabId||before.url!==b.url||before.status==='loading')throw Error('CENTER_BINDING_UNAVAILABLE');
    const after=await api.tabs.get(id);
    const check=await queryBinding({type:'centerResolve'});
    if(after?.id!==id||after.windowId!==b.windowId||after.url!==b.url||after.status==='loading'||!check?.ok||!same(b,check.tab))throw Error('CENTER_BINDING_REVOKED');
    checkView(generation);fixed=Object.freeze(Object.fromEntries(fields.map(k=>[k,b[k]])));status('binding.devtoolsAttached');return fixed;
   }
   // This runs in the privileged popup context. No caller-supplied window or focus fallback.
   ownerWindow??=captureOwnerWindow(generation);
   const w=await ownerWindow;
   let r;
   for(let attempt=0;attempt<4;attempt++){
    checkView(generation);
    const current=await api.windows.getCurrent({populate:false});if(current?.id!==ownerWindowId||current.type!=='normal')throw Error('CENTER_WINDOW_UNAVAILABLE');
    try{r=await queryBinding({type:'cor3-center-auto-bind',windowId:ownerWindowId});}
    catch(e){r={ok:false,code:e.message};}
    checkView(generation);if(r?.ok&&r.tab)break;
    const code=r?.code||'CENTER_BINDING_UNAVAILABLE';
    if(!transient.has(code)||attempt===3||typeof root.setTimeout!=='function')throw Error(code);
    status('binding.retrying');await pause(250*2**attempt);
   }
   const after=await api.windows.getCurrent({populate:false});if(after?.id!==w.id||after.type!=='normal'||r.tab.windowId!==w.id)throw Error('CENTER_BINDING_REVOKED');
   checkView(generation);fixed=Object.freeze(Object.fromEntries(fields.map(k=>[k,r.tab[k]])));status('binding.accountVerified',{account:fixed.accountId});
   releaseTabs();
   for(const fn of readyListeners)Promise.resolve().then(()=>{if(viewCurrent(generation))return fn();}).catch(()=>{});
   readyListeners.clear();
   pageListeners.clear();
   return fixed;
  }catch(e){if(detached){markInvalid();throw e;}if(transient.has(e?.message)||layoutFaults.has(e?.message)){lastTransient=e.message;
    retryAfter=layoutFaults.has(e.message)?Infinity:Date.now()+2000;
    if(viewCurrent(generation))watchTabs();if(viewCurrent(generation)&&e.message==='CENTER_IDENTITY_FORMAT')void offerRecovery(generation);}if(viewCurrent(generation))status(Object.hasOwn(reasons,e?.message)?reasons[e.message]:'binding.unavailable');throw e;}
 })();initialization.catch(()=>{});return initialization;}
 async function pinnedBinding(){const generation=viewGeneration;checkView(generation);if(invalid)return fail();if(!fixed)await initialize();checkView(generation);if(invalid)return fail();return fixed;}
 async function binding(){
  const generation=viewGeneration;checkView(generation);if(invalid)return fail();if(inflight)return inflight;
  const proof=(async()=>{
   await pinnedBinding();checkView(generation);
   const r=await queryBinding({type:root.location?.href===api.runtime.getURL('popup.html?mode=popout')?'relayDeskResolve':'centerResolve'});
   checkView(generation);
   const b=r?.ok?r.tab:null;
   const browserDocument=typeof r?.browserDocumentId==='string'&&r.browserDocumentId?r.browserDocumentId:null;
   if(!same(fixed,b)||(fixedBrowserDocument&&fixedBrowserDocument!==browserDocument))return fail();
   fixedBrowserDocument=browserDocument;
   return fixed;
  })();
  inflight=proof;
  try{return await proof}finally{if(inflight===proof)inflight=null;}
 }
 function complete(p,cb){p.catch(()=>{});if(typeof cb==='function')p.then(v=>cb(v),()=>cb(undefined));return p}
 async function command(request){const generation=viewGeneration,b=await binding();checkView(generation);const r=await api.runtime.sendMessage({...request,centerExpectedBinding:b});checkView(generation);await binding();checkView(generation);return r;}
 async function recoveryTarget(generation){
  checkView(generation);
  const tabs=(await api.tabs.query({windowId:ownerWindowId})).filter(t=>
   [t.url,t.pendingUrl].some(url=>/^https:\/\/(?:os\.)?cor3\.gg\//.test(url)));
  const tab=tabs[0];
  if(tabs.length!==1||!tab.active||tab.windowId!==ownerWindowId||!Number.isSafeInteger(tab.id)||
     !/^https:\/\/(?:os\.)?cor3\.gg\//.test(tab.url)||tab.pendingUrl)throw Error('changed');
  const preview=await api.tabs.sendMessage(tab.id,{type:'cor3-center-recovery-preview'},{frameId:0});
  if(!preview?.display||!preview.token||!Array.isArray(preview.ids)||new Set(preview.ids).size<8||preview.ids.length>128)throw Error('unavailable');
  const {cor3CenterBrowserAccount:profile,cor3DesktopProofV1:proof}=await api.storage.local.get(['cor3CenterBrowserAccount','cor3DesktopProofV1']);
  checkView(generation);
  if(fixed||invalid||proof!==undefined||profile!==undefined&&(profile?.version!==1||!/^FREEL_[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}$/.test(profile.accountId)))throw Error('conflict');
  return {tabId:tab.id,url:tab.url,account:profile?.accountId,display:preview.display,token:preview.token,ids:preview.ids};
 }
 async function offerRecovery(generation){
  const box=root.document?.getElementById('profileRecovery');
  if(!box||!box.hidden||root.location?.href!==api.runtime.getURL('popup.html')||fixed||invalid||ownerWindowId===null)return;
  const label=root.document.getElementById('profileRecoveryText'),button=root.document.getElementById('profileRecoveryConfirm');
  const show=(key,values)=>root.Cor3UiLanguage.setMessage(label,'binding.'+key,values);
  try{
   const target=await recoveryTarget(generation);
   if(!viewCurrent(generation)||fixed)return;
   show(target.account?'restoreProfile':'newProfile',{account:target.account,name:target.display});
   box.hidden=false;button.hidden=false;button.disabled=false;
   button.onclick=async event=>{
    if(!event.isTrusted||button.disabled||!viewCurrent(generation))return;
    button.disabled=true;
    try{
     await root.navigator.locks.request('cor3-profile-enroll',async()=>{
      const fresh=await recoveryTarget(generation);
      if(JSON.stringify(fresh)!==JSON.stringify(target))throw Error('changed');
      const active=await api.tabs.get(target.tabId);
      checkView(generation);
      if(!active.active||active.windowId!==ownerWindowId||active.url!==target.url||active.pendingUrl||fixed||invalid)throw Error('changed');
      // Fresh installs have no historical game ID. Use a random local namespace
      // compatible with the retained settings store, never the display name.
      const account=target.account||'FREEL_FF'+root.crypto.randomUUID().slice(2,13).toUpperCase();
      const updates={cor3DesktopProofV1:{account,ids:target.ids}};
      if(!target.account)updates.cor3CenterBrowserAccount={version:1,accountId:account};
      await api.storage.local.set(updates);
     });
     if(viewCurrent(generation))root.location.reload();
    }catch{if(viewCurrent(generation)){show('profileChanged');button.hidden=true;}}
   };
  }catch(error){
   if(viewCurrent(generation)&&!fixed&&error.message==='conflict'){box.hidden=false;button.hidden=true;show('profileConflict');}
  }
 }
 const ready=initialize().catch(()=>null);
 const chromiumPanel=api.sidePanel;
 const geckoSidebar=root.browser?.sidebarAction||api.sidebarAction;
 const panelReady=ownerWindow&&(typeof chromiumPanel?.open==='function'||typeof geckoSidebar?.open==='function')
  ?ownerWindow.then(()=>viewCurrent(viewGeneration),()=>false):Promise.resolve(false);
 root.Cor3CenterUi=Object.freeze({ready,panelReady,binding,pinnedBinding,onBound,onGamePage,
  async resolve(){try{const b=await binding();return {...b,id:b.tabId}}catch(e){if(invalid)throw e;return null}},
  send(tabId,message,options,callback){if(typeof options==='function'){callback=options;options=undefined}const p=(async()=>{const generation=viewGeneration,b=await binding();checkView(generation);if(tabId!==b.tabId)return fail();const r=await api.runtime.sendMessage({type:'centerSend',tabId,message,options:options||{frameId:0},expectedBinding:b});checkView(generation);await binding();checkView(generation);if(!r?.ok)throw Error('CENTER_BINDING_UNAVAILABLE');return r.value})();return complete(p,callback)},
  command,master:paused=>command({action:'cor3SetHelperMode',paused}),
  async execute(options){
   const generation=viewGeneration,b=await binding();
   checkView(generation);
   if(options?.target?.tabId!==b.tabId)return fail();
   // Scope diagnostic reads and clears to this document where the browser supports it.
   const target=fixedBrowserDocument?{tabId:b.tabId,documentIds:[fixedBrowserDocument]}:{tabId:b.tabId,frameIds:[0]};
   const result=await api.scripting.executeScript({...options,target});
   checkView(generation);
   await binding();
   checkView(generation);
   return result;
  },
  // Retained compatibility method never opens the deprecated pairing webpage.
  openBinding:()=>binding(),
  async panel(event){
   checkView();
   if(event?.isTrusted!==true||ownerWindowId===null)throw Error('CENTER_SIDEBAR_UNAVAILABLE');
   // Call the native API in the click handler's user gesture, before any asynchronous proof.
   if(typeof chromiumPanel?.open==='function')return chromiumPanel.open({windowId:ownerWindowId});
   if(typeof geckoSidebar?.open==='function')return geckoSidebar.open();
   throw Error('CENTER_SIDEBAR_UNAVAILABLE');
  }
 });
})(globalThis);

