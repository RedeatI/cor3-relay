/* Three page-local preferences never wait for account identity. This UI pins one page generation. */
(function(root){'use strict';const api=root.chrome||root.browser;let fixed=null,invalid=false,initial=null;const fields=['windowId','tabId','url','documentId','epoch'];const keys=['autoDecryptEnabled','autoIceWallEnabled','autoSimpleDecryptEnabled','helperMode'];
const same=(a,b)=>a&&b&&fields.every(k=>a[k]===b[k]);
function status(id,fallback){
 const el=root.document?.getElementById('centerConnectionStatus');
 if(!el)return;
 if(root.Cor3UiLanguage?.setMessage)root.Cor3UiLanguage.setMessage(el,id);
 else if(root.Cor3UiLanguage?.setText)root.Cor3UiLanguage.setText(el,fallback);
 else el.textContent=fallback;
}
function fail(code){invalid=true;status('solver.scopeChanged','当前游戏页面已变化，请重新打开插件。三个开关未改到其他页面。');throw Error(code||'SOLVER_SCOPE_STALE')}
function unavailable(code){
 if(fixed&&code==='SOLVER_SCOPE_STALE')return fail(code);
 if(fixed)status('solver.statusUnread','当前游戏页状态尚未读取');
 throw Error(code);
}
function checked(r){
 if(invalid)return fail();
 if(!r?.ok||!r.scope||!r.values)return unavailable(r?.code||'SOLVER_PAGE_UNAVAILABLE');
 if(keys.some(k=>typeof r.values[k]!=='boolean'))return unavailable('SOLVER_PREFERENCES_UNKNOWN');
 return r;
}
async function request(message){
 let reply;
 try{reply=await api.runtime.sendMessage(message);}
 catch(error){return unavailable(error?.message||'SOLVER_PAGE_UNAVAILABLE');}
 return checked(reply);
}
async function current(){if(invalid)return fail();if(!fixed){if(!initial)initial=(async()=>{const w=await api.windows.getCurrent({populate:false});if(!Number.isSafeInteger(w?.id)||w.id<0||w.type!=='normal')throw Error('SOLVER_WINDOW_UNAVAILABLE');const r=await request({type:'solverPageResolve',windowId:w.id});const after=await api.windows.getCurrent({populate:false});if(after?.id!==w.id||r.scope.windowId!==w.id)return fail();fixed=Object.freeze({...r.scope});return r})();try{await initial}catch(e){initial=null;if(!invalid)status('solver.openGameTab','请在当前 COR3 游戏标签页打开插件。三个解密功能不需要账号身份探测。');throw e}}
const r=await request({type:'solverPageResolve',windowId:fixed.windowId,expectedScope:fixed});if(!same(fixed,r.scope))return fail();status('solver.connected','三个解密功能已连接当前游戏页面，无需识别账号。其他功能单独核验账号。');return r}
async function set(values){if(!values||Object.keys(values).some(k=>!keys.includes(k)||typeof values[k]!=='boolean'))throw Error('SOLVER_PREFERENCE_INVALID');const before=await current();const r=await request({type:'solverProfileSet',expectedScope:fixed,values});if(!same(fixed,r.scope))return fail();const after=await current();return {savedOnly:before.values.helperMode||after.values.helperMode,modeChanged:before.values.helperMode!==after.values.helperMode,ok:true,paused:after.values.helperMode,values:after.values,scope:fixed}}
root.Cor3SolverPopup=Object.freeze({current,async get(key){if(!keys.includes(key))throw Error('SOLVER_PREFERENCE_INVALID');const r=await current();return {[key]:r.values[key]}},set,master:paused=>set({helperMode:paused})});
})(globalThis);
