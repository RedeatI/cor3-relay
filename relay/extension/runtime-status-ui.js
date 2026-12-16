/* Read only, using the popup's pinned account binding. No automatic tab selection. */
(() => {'use strict';
 const details=document.getElementById('runtimeStatus'),output=document.getElementById('runtimeStatusText');
 if(!details||!output)return;
 output.setAttribute?.('data-language-raw','');
 const keys=['networkRuntimeStatus','automationRunLogs','dailyHackNextCheckAt'];
 const sameDocument=(a,b)=>a&&b&&a.documentId===b.documentId&&a.accountId===b.accountId;
 const sameBinding=(a,b)=>sameDocument(a,b)&&['epoch','tabId','windowId','url'].every(key=>a[key]===b[key]);
 const language=globalThis.Cor3UiLanguage;
 const message=(id,fallback,values)=>language?.message?.(id,values)??fallback;
 const operation=code=>language?.activity?.('operation',code)??code;
 const unconfirmed=()=>message('runtime.unconfirmed','当前页面许可或账号未确认');
 const unread=()=>message('runtime.unread','当前游戏页状态尚未读取');
 const timedOut=()=>message('runtime.readTimeout','后台读取超时，可重新展开状态');
 const notRead=()=>message('runtime.notRead','未读取');
 const validDate=stamp=>Number.isFinite(stamp)&&Math.abs(stamp)<=8.64e15;
 const localTime=(stamp,timeOnly=false)=>{
  const date=new Date(stamp), tag=language?.locale?.()?.formatTag||'en-US';
  const options={timeZone:'Asia/Shanghai',hour12:false};
  return timeOnly?date.toLocaleTimeString(tag,options):date.toLocaleString(tag,options);
 };
 let generation=0,reading=false,pending=false,parked=false,disposed=false,changeTimer=null;
 const canRead=()=>!disposed&&!parked&&details.open&&document.visibilityState!=='hidden';
 let display=null;
 function repaint(){
  const text=display?.()??'';
  if(output.textContent!==text)output.textContent=text;
 }
 function show(render){display=render;repaint();}
 const stopLanguage=language?.onChanged?.(repaint);
 function format(data,binding){
  const state=data?.networkRuntimeStatus,logs=data?.automationRunLogs;
  if(!sameDocument(state,binding))return unread();
  const idle=message('runtime.idle','空闲');
  const active=state.active===null?idle:typeof state.active==='string'&&state.active?operation(state.active):notRead();
  const queued=Array.isArray(state.queued)&&state.queued.every(item=>typeof item==='string'&&item)
   ?state.queued.map(operation).join(' → ')||message('runtime.none','无'):notRead();
  const owner=state.lease?.owner;
  const endpoint=state.lease===null?idle:typeof owner==='string'&&owner?operation(owner):notRead();
  const blocked=state.blocked&&(language?.activity?.('blocked',state.blocked)??state.blocked);
  const entries=sameDocument(logs,binding)&&Array.isArray(logs.entries)?logs.entries.slice(-8).filter(x=>validDate(x?.at)):[];
  const at=state.updatedAt,lastRead=validDate(at)&&at>0?localTime(at):'';
  const daily=validDate(data.dailyHackNextCheckAt)?localTime(data.dailyHackNextCheckAt):notRead();
  const lease=state.lease?.expired
   ?message('runtime.endpointExpired',`端点：${endpoint}（超时，等待结束确认）`,{state:endpoint})
   :message('runtime.endpoint',`端点：${endpoint}`,{state:endpoint});
  return [
   lastRead?message('runtime.lastRead',`最近读数：${lastRead}`,{time:lastRead}):'',
   message('runtime.active',`执行：${active}`,{state:active}),
   message('runtime.queued',`排队：${queued}`,{state:queued}),
   lease,
   blocked?message('runtime.blocked',`等待：${blocked}`,{reason:blocked}):'',
   message('runtime.dailyNext',`Daily 下次：${daily}`,{time:daily}),
   ...entries.map(x=>{
    const text=language?.logText?.(x.code,x.message,undefined,x.mailCounts,true)??[x.code,x.message].filter(Boolean).join(" ");
    return `${localTime(x.at,true)} ${text}`;
   })
  ].filter(Boolean).join('\n');
 }
 async function refresh(){
  if(!canRead())return;
  pending=true;
  if(reading)return;
  reading=true;
  try{
   while(pending&&canRead()){
    pending=false;
    const ticket=generation;
    const visible=()=>canRead()&&ticket===generation;
    try{
     const binding=await Cor3CenterUi.binding();
     if(!visible())continue;
     const data=await Cor3CenterStore.get(keys);
     if(!visible())continue;
     const after=await Cor3CenterUi.binding();
     if(visible())show(sameBinding(binding,after)?()=>format(data,binding):unconfirmed);
    }catch(error){
     if(visible())show(['CENTER_STORE_TIMEOUT','CENTER_PROBE_TIMEOUT'].includes(error?.message)?timedOut:unconfirmed);
    }
   }
  }finally{reading=false;}
 }
 function cancelChangeRefresh(){
  if(changeTimer===null)return;
  clearTimeout(changeTimer);
  changeTimer=null;
 }
 function onChange(changes){
  if(!canRead()||changeTimer!==null||!keys.some(key=>Object.hasOwn(changes,key)))return;
  changeTimer=setTimeout(()=>{changeTimer=null;void refresh();},250);
 }
 function resetView(clear=true){
  ++generation;
  pending=false;
  cancelChangeRefresh();
  if(clear)show(null);
 }
 function refreshVisible(){
  resetView();
  if(canRead())void refresh();
 }
 function park(event){
  if(event?.isTrusted===false)return;
  parked=event?.persisted===true;
  resetView(parked);
  if(parked)return;
  disposed=true;
  details.removeEventListener?.('toggle',refreshVisible);
  document.removeEventListener?.('visibilitychange',refreshVisible);
  globalThis.removeEventListener?.('pagehide',park);
  globalThis.removeEventListener?.('pageshow',restore);
  Cor3CenterStore.onChanged.removeListener(onChange);
  stopLanguage?.();
 }
 function restore(event){
  if(event?.isTrusted===false||!event?.persisted||!parked)return;
  parked=false;
  refreshVisible();
 }
 details.addEventListener('toggle',refreshVisible);
 document.addEventListener?.('visibilitychange',refreshVisible);
 globalThis.addEventListener?.('pagehide',park);
 globalThis.addEventListener?.('pageshow',restore);
 Cor3CenterStore.onChanged.addListener(onChange);
 if(canRead())void refresh();
})();
