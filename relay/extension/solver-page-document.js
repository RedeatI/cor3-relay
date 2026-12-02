/* Isolated top-frame page-generation nonce; never reads account identity or DOM contents. */
(function(root){'use strict';if(root.window.top!==root.window||root.Cor3SolverPageDocument)return;const api=root.chrome||root.browser;
 const nonce=()=>Array.from(root.crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
 const original=root.location.href;let documentId=nonce(),parked=false,closed=false;
 const valid=()=>{try{const u=new URL(root.location.href);return !!documentId&&!parked&&!closed&&u.href===original&&u.protocol==='https:'&&['cor3.gg','os.cor3.gg'].includes(u.hostname)&&!u.port&&!u.username&&!u.password}catch{return false}};
 function revoke(){const old=documentId;documentId=null;if(old)try{Promise.resolve(api.runtime.sendMessage({type:'solverPageRevoked',documentId:old})).catch(()=>{})}catch{}}
 function close(){closed=true;revoke();}
 api.runtime.onMessage.addListener((m,s)=>{if(s?.id!==api.runtime.id||s.tab||m?.type!=='solverPageProbe'||Object.keys(m).sort().join('|')!=='nonce|type'||typeof m.nonce!=='string'||!/^[a-f0-9]{32}$/.test(m.nonce))return;if(!valid()){if(!parked)close();return;}return api.runtime.sendMessage({type:'solverPageObservation',nonce:m.nonce,documentId,url:original});});
 root.addEventListener('pagehide',event=>{
  if(event?.isTrusted===false||closed)return;
  if(event?.persisted===true){parked=true;revoke();}else close();
 });
 root.addEventListener('pageshow',event=>{
  if(event?.isTrusted===false||event?.persisted!==true||!parked||closed)return;
  if(root.location.href!==original){close();return;}
  parked=false;documentId=nonce();
 });
 for(const e of ['popstate','hashchange'])root.addEventListener(e,close,{once:true});
 root.Cor3SolverPageDocument=Object.freeze({snapshot(){if(!valid()){if(!parked)close();return null;}return Object.freeze({documentId,url:original});}});
})(globalThis);
