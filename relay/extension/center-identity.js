/* Isolated top-frame identity observer. Fixed diagnostic codes only; no DOM text diagnostics. */
(function(root){'use strict';
 if(root.window.top!==root.window||root.Cor3CenterIdentity)return;
 const api=root.chrome||root.browser,selector='[data-component-name="UserIdentityUserNameText"]';
 const nonce=()=>Array.from(root.crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
 const clock=()=>root.performance?.now?.()??Date.now();
 const stableCheckMs=60000,unreadyCheckMs=15000,firstRetryMs=2000,maxRetryMs=30000;
 let documentId=null,last=null,hard=false,historyParked=false,observedIdentity=null,scanTimer=null,nextBindingRepair=0;
 let desktop=null,resizeTimer=null,lastResizeAttempt=0,temporaryZoom=0,layoutFlight=false;
 const bad=(code,count=0)=>({code,count});
 // Desktop slots move. Match full item UUIDs only inside the already bound profile.
 const profileKey='cor3CenterBrowserAccount',proofKey='cor3DesktopProofV1';
 const canonical=/^FREEL_[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}$/;
 const itemPattern=/^\d+\.([a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/i;
 let binding=null,pending=false,epoch=0,nextRead=0,matched=[],nextWrite=0;
 function forgetProof(){epoch++;binding=null;matched=[];pending=false;nextRead=nextWrite=0;}
 function readProof(){
  if(!api.storage?.local?.get||pending||binding||clock()<nextRead)return;
  const token=epoch;
  pending=true;nextRead=clock()+5000;
  Promise.resolve().then(()=>api.storage.local.get([profileKey,proofKey])).then(data=>{
   if(token!==epoch||hard||historyParked)return;
   const profile=data[profileKey];
   if(profile?.version!==1||!canonical.test(profile.accountId))return;
   const account=profile.accountId;
   const saved=data[proofKey];
   const proof=saved;
   if(proof!==undefined&&(proof?.account!==account||!Array.isArray(proof.ids)||proof.ids.length>128||
      !proof.ids.every(id=>typeof id==='string'&&itemPattern.test('1.'+id))))return;
   binding={account,ids:new Set(proof?.ids),stored:saved!==undefined};
   check();
  }).catch(()=>{}).finally(()=>{if(token===epoch)pending=false;});
 }
 function itemId(node){return node.isConnected&&itemPattern.exec(node.id)?.[1].toLowerCase();}
 function desktopItems(){
  const items=new Map();
  for(const node of root.document.querySelectorAll('[role="button"][id*="."]')){
   const id=itemId(node);
   if(id)items.set(id,node);
   if(items.size>=512)break;
  }
  return items;
 }
 function recoveryPreview(){
  // Reuse the normal visibility, origin and single-identity checks. Never expose
  // the nickname or item IDs through a diagnostic or through the page bridge.
  if(inspect().code!=='CENTER_IDENTITY_FORMAT'||!observedIdentity)return null;
  const display=observedIdentity.textContent.trim();
  if(!display||display.length>128||canonical.test(display)||/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(display))return null;
  const ids=[...desktopItems().keys()].sort().slice(0,128);
  if(ids.length<8)return null;
  return {display,ids,token:recoveryToken??=nonce()};
 }
 let recoveryToken=null;
 function desktopMatches(display){
  if(!binding){readProof();return false;}
  const {account,ids}=binding;
  if(canonical.test(display)&&display!==account)return false;
  if(matched.length===5&&matched.every(([node,id])=>itemId(node)===id))return true;
  if(!ids.size&&display!==account)return false;
  const items=desktopItems();
  if(!ids.size&&display===account&&!binding.stored&&items.size>=8){
   for(const id of items.keys()){ids.add(id);if(ids.size===128)break;}
  }
  matched=[];
  for(const [id,node] of items)if(ids.has(id)){
   matched.push([node,id]);if(matched.length===5)break;
  }
  if(matched.length!==5)return false;
  if(!binding.stored&&clock()>=nextWrite){
   nextWrite=clock()+15000;
   const current=binding;
   Promise.resolve().then(()=>{
    if(binding!==current||hard||historyParked)return;
    return api.storage.local.set({[proofKey]:{account,ids:[...ids]}}).then(()=>{current.stored=true;});
   }).catch(()=>{});
  }
  return true;
 }
 function inspect(){try{
  if(hard||historyParked)return bad('CENTER_IDENTITY_REVOKED');
  const u=new URL(root.location.href);if(u.protocol!=='https:'||!['cor3.gg','os.cor3.gg'].includes(u.hostname)||u.port||u.username||u.password)return bad('CENTER_IDENTITY_UNAVAILABLE');
  const list=root.document.querySelectorAll(selector);observedIdentity=list.length===1?list[0]:null;const count=Math.min(list.length,2);
  if(!list.length)return bad('CENTER_IDENTITY_SELECTOR_MISSING');if(list.length!==1)return bad('CENTER_IDENTITY_SELECTOR_MULTIPLE',count);
  const el=list[0];if(!el.isConnected||!el.getClientRects().length)return bad('CENTER_IDENTITY_HIDDEN',1);
  let p=el,n=0;while(p){const s=root.getComputedStyle(p);if(++n>64||p.hidden||p.getAttribute('aria-hidden')==='true'||p.hasAttribute('inert')||s.display==='none'||['hidden','collapse'].includes(s.visibility)||Number(s.opacity)===0)return bad('CENTER_IDENTITY_HIDDEN',1);p=p.parentElement;}
  const r=el.getBoundingClientRect();if(!(r.width>0&&r.height>0&&r.bottom>0&&r.right>0&&r.top<root.innerHeight&&r.left<root.innerWidth))return bad('CENTER_IDENTITY_HIDDEN',1);
  const display=el.textContent.trim();
  if(!display||display.length>128)return bad('CENTER_IDENTITY_FORMAT',1);
  const direct=canonical.test(display);
  if(!desktopMatches(display)&&!direct)return bad('CENTER_IDENTITY_FORMAT',1);
  return {account:direct?display:binding.account,url:u.href};
 }catch{return bad('CENTER_IDENTITY_UNAVAILABLE')}}
 function invalidate(code='CENTER_ACCOUNT_NOT_READY'){
  connection={code};const old=documentId;if(!old)return;
  ++noticeSequence;announced=null;documentId=null;last=null;nextBindingRepair=0;resetRetry();cancelAnnouncement?.();schedule();
  try{Promise.resolve(api.runtime.sendMessage({type:'cor3-center-revoked',documentId:old})).catch(()=>{})}catch{}
 }
 function refresh(){const current=inspect();if(current.code){invalidate(current.code);return current;}if(last&&(last.account!==current.account||last.url!==current.url))invalidate();if(!documentId){documentId=nonce();schedule();}last=current;return {...current,documentId};}
 function layoutBusy(){
  return !root.Cor3PageLifetime||root.Cor3PageLifetime.timedWindows().length||
   !!root.document.querySelector?.('dialog[open],[role="timer"],[aria-modal="true"]');
 }
 function requestLayout(message){
  layoutFlight=true;
  lastResizeAttempt=clock()||1;
  Promise.resolve().then(()=>api.runtime.sendMessage(message)).then(result=>{
   if(hard||historyParked||!result?.ok)return;
   if(message.type==='cor3-center-restore-zoom')temporaryZoom=0;
   else if(result.zoom>=0.5&&result.zoom<=0.8)temporaryZoom=result.zoom;
   resize();
  }).catch(()=>{}).finally(()=>{layoutFlight=false;});
 }
 function recoverCompactWindow(current){
  if(layoutFlight)return;
  if(temporaryZoom){
   // Use the native window width, not the larger CSS viewport produced by zoom.
   if(current.documentId&&current.documentId===announced&&root.outerWidth>=1440&&
      root.screen?.availWidth>=1440&&!layoutBusy())
    requestLayout({type:'cor3-center-restore-zoom',documentId:current.documentId,zoom:temporaryZoom});
   return;
  }
  if(lastResizeAttempt&&clock()-lastResizeAttempt<15000)return;
  if(current.code!=='CENTER_IDENTITY_SELECTOR_MISSING'||!desktop||
     desktop.url!==root.location.href||root.innerWidth>=1200||!(root.outerWidth>0&&root.outerWidth<1280)||
     !root.document.getElementById?.('app')||layoutBusy())return;
  const {availWidth,availHeight}=root.screen||{};
  const width=Math.max(1600,Math.min(desktop.width,availWidth||desktop.width));
  const height=Math.max(1000,Math.min(desktop.height,availHeight||desktop.height));
  const collapsed=desktop.availWidth>=1440&&availWidth>=800&&availWidth<1280&&root.innerWidth>=800&&root.innerHeight>=480;
  requestLayout({type:'cor3-center-compact-window',documentId:desktop.documentId,
   width:Math.round(width),height:Math.round(height),
   ...(collapsed?{compactWidth:Math.floor(root.innerWidth)}:{})});
 }
 let announced=null, announcementFlight=false, nextAttempt=0, retryMs=firstRetryMs, noticeSequence=0, reconnectRequested=false,cancelAnnouncement=null;
 let connection={code:'CENTER_ACCOUNT_NOT_READY'};
 function resetRetry(){nextAttempt=0;retryMs=firstRetryMs;}
 function schedule(){
  clearTimeout(scanTimer);scanTimer=null;
  if(hard||historyParked||announcementFlight)return;
  const delay=!documentId?unreadyCheckMs:documentId===announced?stableCheckMs:Math.max(0,nextAttempt-clock());
  scanTimer=setTimeout(()=>{scanTimer=null;check();},delay);scanTimer?.unref?.();
 }
 function retry(){nextAttempt=clock()+retryMs;retryMs=Math.min(maxRetryMs,retryMs*2);}
 function announce(current){
  if(current.code||announcementFlight||current.documentId===announced||clock()<nextAttempt)return;
  const sequence=++noticeSequence, id=current.documentId;
  let deadline;
  announcementFlight=true;
  const request=Promise.resolve().then(()=>api.runtime.sendMessage({type:'cor3-center-page-ready',documentId:id}));
  const timeout=new Promise(resolve=>{
   cancelAnnouncement=()=>resolve({ok:false,code:'CENTER_IDENTITY_REVOKED'});
   deadline=setTimeout(()=>resolve({ok:false,code:'CENTER_PROBE_TIMEOUT'}),10000);
  });
  Promise.race([request,timeout]).then(result=>{
   if(sequence!==noticeSequence||hard||historyParked)return;
   connection={code:result?.ok?'CENTER_CONNECTED':result?.code||'CENTER_RECEIVER_UNAVAILABLE'};
   if(result?.ok){announced=id;resetRetry();rememberDesktop(current);if(temporaryZoom)resize();}else retry();
  },()=>{
   if(sequence===noticeSequence&&!hard&&!historyParked){connection={code:'CENTER_RECEIVER_UNAVAILABLE'};retry();}
  }).finally(()=>{clearTimeout(deadline);announcementFlight=false;cancelAnnouncement=null;if(reconnectRequested&&!hard&&!historyParked){reconnectRequested=false;announced=null;resetRetry();check();}else schedule();});
 }
 function rememberDesktop(current){
  if(current.documentId!==announced||!(root.innerWidth>=1440)||!(root.outerWidth>=1440&&root.outerWidth<=8192)||
     !(root.outerHeight>=600&&root.outerHeight<=8192))return;
  const availWidth=root.screen?.availWidth;
  if(desktop?.documentId===current.documentId&&desktop.availWidth>=1440&&availWidth<1280)return;
  desktop={documentId:current.documentId,url:current.url,width:root.outerWidth,height:root.outerHeight,availWidth};
  if(!temporaryZoom)lastResizeAttempt=0;
 }
 function check(){if(!hard&&!historyParked){const current=refresh();rememberDesktop(current);recoverCompactWindow(current);announce(current);schedule();}}
 function resize(){
  clearTimeout(resizeTimer);
  resizeTimer=setTimeout(()=>{resizeTimer=null;check();},450);
 }
 function reconnect(){announced=null;resetRetry();if(announcementFlight)reconnectRequested=true;else check();}
 // The worker may have lost a binding that this document previously announced.
 function recheckBinding(expectedDocument){
  if(hard||historyParked||announcementFlight||connection.code!=='CENTER_CONNECTED'||!expectedDocument||
     expectedDocument!==announced||clock()<nextBindingRepair)return;
  if(refresh().documentId!==expectedDocument)return;
  nextBindingRepair=clock()+maxRetryMs;
  connection={code:'CENTER_ACCOUNT_NOT_READY'};
  reconnect();
 }
 function visible(){if(!root.document.hidden)check();}
 function revoke(){if(hard)return;hard=true;desktop=null;clearTimeout(resizeTimer);invalidate('CENTER_IDENTITY_REVOKED');cancelAnnouncement?.();observer.disconnect();schedule();root.document.removeEventListener?.('visibilitychange',visible);root.removeEventListener?.('resize',resize);}
 function hide(event){
  if(event?.isTrusted===false||hard)return;
  if(event?.persisted!==true){revoke();return;}
  recoveryToken=null;forgetProof();historyParked=true;reconnectRequested=false;desktop=null;clearTimeout(resizeTimer);
  invalidate('CENTER_IDENTITY_REVOKED');cancelAnnouncement?.();observer.disconnect();schedule();
 }
 function show(event){
  if(event?.isTrusted===false||hard)return;
  if(historyParked&&event?.persisted===true){historyParked=false;startObserver();reconnect();}
  else check();
 }
 const listener=(m,sender,respond)=>{
  if(m?.type==='cor3-center-recovery-preview'){
   if(sender?.id!==api.runtime.id||sender.tab||sender.url!==api.runtime.getURL('popup.html')||Object.keys(m).length!==1)return;
   respond(recoveryPreview());return;
  }
  if(sender?.id===api.runtime.id&&!sender.tab&&m?.type==='cor3-center-page-active'&&!hard&&!historyParked){reconnect();return;}
  if(sender?.id!==api.runtime.id||sender.tab||!m||Object.keys(m).sort().join('|')!=='nonce|type'||m.type!=='cor3-center-probe'||typeof m.nonce!=='string'||!/^[a-f0-9]{32}$/.test(m.nonce))return;
  const current=refresh();
  const reply=current.code?{type:'cor3-center-diagnostic',nonce:m.nonce,code:current.code,count:current.count}:{type:'cor3-center-observation',nonce:m.nonce,account:current.account,documentId:current.documentId,url:current.url};
  try{return Promise.resolve(api.runtime.sendMessage(reply)).catch(()=>undefined)}catch{return undefined}
 };
 function identityAffected(records){
  if(!Array.isArray(records)||!records.length)return true;
  const hasIdentity=node=>node===observedIdentity||!!node?.contains?.(observedIdentity)||!!node?.matches?.(selector)||!!node?.querySelector?.(selector);
  return records.some(record=>{const target=record.target;if(target?.closest?.('#cor3-helper-shell,#cor3-helper-controls,#cor3-helper-diagnostics'))return false;
   if(record.type==='attributes')return record.attributeName==='data-component-name'||target===observedIdentity||!!target?.contains?.(observedIdentity);
   if(record.type==='characterData')return target===observedIdentity||!!observedIdentity?.contains?.(target);
   if(record.type==='childList')return target===observedIdentity||!!observedIdentity?.contains?.(target)||[...(record.addedNodes||[]),...(record.removedNodes||[])].some(hasIdentity);
   return true;
  });
 }
 const observer=new root.MutationObserver(records=>{if(identityAffected(records))check();});const startObserver=()=>observer.observe(root.document.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','aria-hidden','inert','style','class','data-component-name']});startObserver();
 api.storage?.onChanged?.addListener((changes,area)=>{
  if(!hard&&!historyParked&&area==='local'&&(changes[profileKey]||changes[proofKey])){
   const value=changes[proofKey]?.newValue;
   if(!changes[profileKey]&&binding&&value?.account===binding.account&&Array.isArray(value.ids)&&
      value.ids.length===binding.ids.size&&[...binding.ids].every((id,i)=>id===value.ids[i]))binding.stored=true;
   else{forgetProof();check();}
  }
  if(!hard&&!historyParked&&area==='local'&&changes.cor3CenterRuntimeEpoch)reconnect();
 });
 api.runtime.onMessage.addListener(listener);root.addEventListener('pagehide',hide);
 for(const e of ['popstate','hashchange'])root.addEventListener(e,revoke,{once:true});
 root.addEventListener('focus',check);root.addEventListener('resize',resize);root.addEventListener('pageshow',show);root.document.addEventListener?.('visibilitychange',visible);
 root.Cor3CenterIdentity=Object.freeze({recheckBinding,status:()=>({...connection}),snapshot(){const current=refresh();return current.code?null:Object.freeze({accountId:current.account,documentId:current.documentId,url:current.url});}});
 check();
})(globalThis);
