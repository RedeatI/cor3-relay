/* Three-solver scope: unique verified top-level game page in one window, independent of FREEL identity. */
(function(root){'use strict';const HEX=/^[a-f0-9]{32}$/,err=code=>Object.assign(Error(code),{code});
 const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===[...ks].sort().join('|');
 const safe=u=>{try{const x=new URL(u);return typeof u==='string'&&x.protocol==='https:'&&['cor3.gg','os.cor3.gg'].includes(x.hostname)&&!x.port&&!x.username&&!x.password}catch{return false}};
 const frameSafe=u=>{try{const x=new URL(u);return x.protocol==='https:'&&x.hostname==='svc-corie.cor3.gg'&&!x.port&&!x.username&&!x.password&&x.pathname.startsWith('/games/simple-hack')}catch{return false}};
 function create({api=root.chrome||root.browser,profile=root.Cor3SolverProfile,nonce=()=>Array.from(root.crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join(''),setTimer=setTimeout,clearTimer=clearTimeout}={}){
  let scope=null,epoch=0,flight=null,closed=false;const pending=new Map(),childChecks=new Set(),hooks=new Set(),bound=new Set();const snapshot=()=>scope?Object.freeze({...scope}):null;
  const same=(a,b)=>!!a&&!!b&&['windowId','tabId','url','documentId','epoch'].every(k=>a[k]===b[k]);const isCurrent=s=>!closed&&same(s,scope);
  function revoke(){const old=scope;scope=null;epoch++;for(const [n,p]of pending){pending.delete(n);clearTimer(p.timer);p.reject(err('SOLVER_SCOPE_STALE'));}for(const finish of childChecks)finish(err('SOLVER_SCOPE_STALE'));if(old){try{Promise.resolve(api.tabs.sendMessage(old.tabId,{type:'cor3SolverScopeRevoked',scope:old})).catch(()=>{})}catch{}for(const h of hooks)try{Promise.resolve(h(old)).catch(()=>{})}catch{}}}
  async function candidate(windowId){
   if(closed||!Number.isSafeInteger(windowId)||windowId<0)throw err('SOLVER_WINDOW_UNAVAILABLE');
   const w=await api.windows.get(windowId);if(w?.id!==windowId||w.type!=='normal')throw err('SOLVER_WINDOW_UNAVAILABLE');
   const all=await api.tabs.query({windowId});
   if(!Array.isArray(all)||all.some(t=>t.windowId!==windowId||!Number.isSafeInteger(t.id)||typeof t.url!=='string'))throw err('SOLVER_WINDOW_UNAVAILABLE');
   const games=all.filter(t=>safe(t.url)||safe(t.pendingUrl));
   if(games.length!==1)throw err(games.length?'SOLVER_PAGE_AMBIGUOUS':'SOLVER_GAME_PAGE_REQUIRED');
   const t=games[0];if(!safe(t.url)||t.status==='loading'||(t.pendingUrl&&t.pendingUrl!==t.url))throw err('SOLVER_PAGE_LOADING');
   return {windowId,tabId:t.id,url:t.url};
  }
  const equalPage=(a,b)=>a&&b&&a.windowId===b.windowId&&a.tabId===b.tabId&&a.url===b.url;
  async function probe(t){const start=epoch,n=nonce();if(!HEX.test(n)||pending.has(n))throw err('SOLVER_PROBE_UNAVAILABLE');return new Promise((resolve,reject)=>{const p={...t,start,resolve,reject,timer:setTimer(()=>{if(pending.get(n)!==p)return;pending.delete(n);reject(err('SOLVER_PROBE_TIMEOUT'));},2500)};pending.set(n,p);Promise.resolve().then(()=>api.tabs.sendMessage(t.tabId,{type:'solverPageProbe',nonce:n},{frameId:0})).catch(()=>{if(pending.get(n)!==p)return;pending.delete(n);clearTimer(p.timer);reject(err('SOLVER_RECEIVER_UNAVAILABLE'));});});}
  async function verify(s){if(!isCurrent(s))throw err('SOLVER_SCOPE_STALE');const a=await candidate(s.windowId);if(!equalPage(a,s))throw err('SOLVER_SCOPE_STALE');const o=await probe(a);const b=await candidate(s.windowId);if(!isCurrent(s)||!equalPage(a,b)||o.documentId!==s.documentId)throw err('SOLVER_SCOPE_STALE');return s;}
  async function resolve(){const s=snapshot();if(!s)return null;try{return await verify(s)}catch{if(isCurrent(s))revoke();return null}}
  async function guard(tabId,fn,s=snapshot()){if(s?.tabId!==tabId)throw err('SOLVER_SCOPE_STALE');await verify(s);const result=await fn(s);await verify(s);return result;}
  async function ensure(windowId){if(scope){if(scope.windowId!==windowId)throw err('SOLVER_OTHER_WINDOW_ACTIVE');if(await resolve())return snapshot();throw err('SOLVER_SCOPE_STALE');}if(flight){if(flight.windowId!==windowId)throw err('SOLVER_SCOPE_BUSY');return flight.promise;}const start=epoch;const check=()=>{if(closed||epoch!==start||scope)throw err('SOLVER_SCOPE_STALE');};const promise=(async()=>{const a=await candidate(windowId);check();const one=await probe(a);check();const b=await candidate(windowId);check();const two=await probe(b);check();if(!equalPage(a,b)||one.documentId!==two.documentId)throw err('SOLVER_SCOPE_STALE');const verifyUnpublished=async()=>{check();const t=await candidate(windowId);check();if(!equalPage(a,t))throw err('SOLVER_SCOPE_STALE');const o=await probe(t);check();const end=await candidate(windowId);check();if(!equalPage(a,end)||o.documentId!==two.documentId)throw err('SOLVER_SCOPE_STALE');};await profile.initialize(verifyUnpublished);await verifyUnpublished();scope=Object.freeze({...a,documentId:two.documentId,epoch:++epoch});const s=snapshot();try{Promise.resolve(api.tabs.sendMessage(s.tabId,{type:'cor3SolverScopeChanged',scope:s})).catch(()=>{})}catch{}for(const h of bound)try{Promise.resolve(h(s)).catch(()=>{})}catch{}return s;})();flight={windowId,promise};try{return await promise}finally{if(flight?.promise===promise)flight=null;}}
  const popup=s=>s?.id===api.runtime.id&&['popup.html','popup.html?mode=sidepanel','popup.html?mode=popout'].map(p=>api.runtime.getURL(p)).includes(s.url)&&(s.frameId===undefined||s.frameId===0);
  function probeChild(tabId,frameId,documentId){
   return new Promise((resolve,reject)=>{
    function finish(error,proof){
     if(!childChecks.delete(finish))return;
     clearTimer(timer);
     if(error)reject(error);else resolve(proof);
    }
    const timer=setTimer(()=>finish(err('SOLVER_PROBE_TIMEOUT')),2500);
    childChecks.add(finish);
    Promise.resolve().then(()=>{
     if(!childChecks.has(finish))return;
     return api.tabs.sendMessage(tabId,{action:'cor3SolverDocumentProbe',expectedContentDocumentId:documentId},{frameId});
    }).then(proof=>finish(null,proof),()=>finish(err('SOLVER_RECEIVER_UNAVAILABLE')));
   });
  }
  async function admission(sender,documentId){try{if(sender?.id!==api.runtime.id||!Number.isSafeInteger(sender.tab?.id)||!Number.isSafeInteger(sender.tab?.windowId)||!Number.isSafeInteger(sender.frameId)||!HEX.test(documentId))return {allowed:false,scope:null};let s;if(sender.frameId===0){if(!safe(sender.url)||sender.tab.url!==sender.url)return {allowed:false,scope:null};s=await ensure(sender.tab.windowId);if(s.tabId!==sender.tab.id||s.url!==sender.url||s.documentId!==documentId)return {allowed:false,scope:null};}else {s=snapshot();if(!s||s.tabId!==sender.tab.id||s.windowId!==sender.tab.windowId||!frameSafe(sender.url))return {allowed:false,scope:null};await verify(s);const proof=await probeChild(s.tabId,sender.frameId,documentId);if(proof?.documentId!==documentId||proof.url!==sender.url)return {allowed:false,scope:null};}await verify(s);const values=await profile.get();await verify(s);return {allowed:true,scope:s,values};}catch(e){return {allowed:false,scope:null,code:codes.has(e?.code)?e.code:'SOLVER_SCOPE_UNAVAILABLE'};}}
  const codes=new Set(['SOLVER_WINDOW_UNAVAILABLE','SOLVER_ACTIVE_PAGE_REQUIRED','SOLVER_PAGE_AMBIGUOUS','SOLVER_GAME_PAGE_REQUIRED','SOLVER_PAGE_LOADING','SOLVER_SCOPE_STALE','SOLVER_OTHER_WINDOW_ACTIVE','SOLVER_SCOPE_BUSY','SOLVER_PROBE_UNAVAILABLE','SOLVER_PROBE_TIMEOUT','SOLVER_RECEIVER_UNAVAILABLE','SOLVER_MIGRATION_REVIEW_REQUIRED','SOLVER_MIGRATION_INCOMPLETE','SOLVER_PREFERENCES_UNKNOWN','SOLVER_PREFERENCES_INVALID']);
  async function ui(m,sender){if(!popup(sender))throw err('SOLVER_SCOPE_STALE');let s;if(m.type==='solverPageResolve'&&(exact(m,['type','windowId'])||exact(m,['type','windowId','expectedScope']))){if(sender.url===api.runtime.getURL('popup.html?mode=popout')?!await root.Cor3DeskWindow?.verify(sender,m.windowId):sender.tab&&sender.tab.windowId!==m.windowId)throw err('SOLVER_SCOPE_STALE');if(Object.hasOwn(m,'expectedScope')){if(m.expectedScope?.windowId!==m.windowId)throw err('SOLVER_SCOPE_STALE');s=await verify(m.expectedScope);}else s=await ensure(m.windowId);const values=await profile.get();await verify(s);return {ok:true,scope:s,values};}if(m.type==='solverProfileSet'&&exact(m,['type','expectedScope','values'])){s=m.expectedScope;if(sender.url===api.runtime.getURL('popup.html?mode=popout')&&!await root.Cor3DeskWindow?.verify(sender,s?.windowId))throw err('SOLVER_SCOPE_STALE');await verify(s);const values=await profile.set(m.values,()=>verify(s));await verify(s);return {ok:true,scope:s,values};}throw err('SOLVER_PREFERENCES_INVALID');}
  async function readStatus(sender, documentId) {
   const current = snapshot();
   if (!current || sender?.id !== api.runtime.id || sender.frameId !== 0 ||
       sender.tab?.id !== current.tabId || sender.tab.windowId !== current.windowId ||
       sender.tab.url !== current.url || sender.url !== current.url || documentId !== current.documentId) {
    return { ok: false };
   }
   const values = await guard(current.tabId, () => profile.get(), current);
   return { ok: true, values };
  }
  function message(m,sender,respond){if(['solverPageResolve','solverProfileSet'].includes(m?.type)){ui(m,sender).then(respond,e=>respond({ok:false,code:codes.has(e?.code)?e.code:'SOLVER_SCOPE_UNAVAILABLE'}));return true;}if(m?.type==='cor3SolverStatus'&&exact(m,['type','documentId'])){readStatus(sender,m.documentId).then(respond,()=>respond({ok:false}));return true;}if(m?.type==='cor3SolverAdmission'&&exact(m,['type','documentId'])){admission(sender,m.documentId).then(respond,()=>respond({allowed:false,scope:null}));return true;}if(sender?.id!==api.runtime.id||sender.frameId!==0||!Number.isSafeInteger(sender.tab?.id)||!Number.isSafeInteger(sender.tab?.windowId)||!safe(sender.url))return;if(m?.type==='solverPageRevoked'&&exact(m,['type','documentId'])&&HEX.test(m.documentId)){if((scope?.tabId===sender.tab.id&&scope.documentId===m.documentId)||[...pending.values()].some(p=>p.tabId===sender.tab.id&&p.windowId===sender.tab.windowId))revoke();return;}if(m?.type!=='solverPageObservation'||!exact(m,['type','nonce','documentId','url'])||!HEX.test(m.nonce)||!HEX.test(m.documentId))return;const p=pending.get(m.nonce);if(!p||p.start!==epoch||p.tabId!==sender.tab.id||p.windowId!==sender.tab.windowId||p.url!==sender.url||m.url!==p.url)return;pending.delete(m.nonce);clearTimer(p.timer);p.resolve({documentId:m.documentId});}
  function pageReady(tabId) {
   try { Promise.resolve(api.tabs.sendMessage(tabId,{type:'cor3SolverPageReady'},{frameId:0})).catch(()=>{}); } catch {}
  }
  function checkWindow(windowId){const s=snapshot();if(!s||s.windowId!==windowId)return;void candidate(windowId).then(t=>{if(isCurrent(s)&&!equalPage(t,s))revoke();},()=>{if(isCurrent(s))revoke();});}
  const activated=i=>{checkWindow(i.windowId);pageReady(scope?.windowId===i.windowId?scope.tabId:i.tabId);};
  const updated=(id,c,tab)=>{if((c.status==='loading'||c.url!==undefined)&&((scope&&scope.tabId===id)||[...pending.values()].some(p=>p.tabId===id)))revoke();else if(c.url!==undefined&&tab?.windowId!==undefined)checkWindow(tab.windowId);if(c.status==='complete')pageReady(id);};
  const created=tab=>checkWindow(tab.windowId),attached=(id,info)=>checkWindow(info.newWindowId);
  const removed=id=>{if(scope?.tabId===id||[...pending.values()].some(p=>p.tabId===id))revoke();};
  const windowRemoved=id=>{if(scope?.windowId===id||[...pending.values()].some(p=>p.windowId===id))revoke();};
  api.runtime.onMessage.addListener(message);api.tabs.onActivated?.addListener(activated);api.tabs.onCreated?.addListener(created);api.tabs.onAttached?.addListener(attached);api.tabs.onUpdated.addListener(updated);api.tabs.onRemoved.addListener(removed);api.tabs.onDetached?.addListener(removed);api.windows.onRemoved?.addListener(windowRemoved);
  profile.onChanged(()=>{const s=snapshot();if(s)try{Promise.resolve(api.tabs.sendMessage(s.tabId,{type:'cor3SolverScopeChanged',scope:s})).catch(()=>{})}catch{}});
  return Object.freeze({snapshot,isCurrent,resolve,guard,admission,ensure,revoke,onBound(f){bound.add(f);return()=>bound.delete(f)},onRevoke(f){hooks.add(f);return()=>hooks.delete(f)},close(){revoke();closed=true;}});
 }
 root.Cor3SolverPageScopeFactory=Object.freeze({create,safe,frameSafe});if((root.chrome||root.browser)?.runtime?.onMessage)root.Cor3SolverPageScope=create();
})(globalThis);
