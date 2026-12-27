/* Callback reads share one attempt per key. Callers retain the endpoint until a
 * terminal result. Endpoint changes require a response. Quotes can expire. */
(function(root){'use strict';
 // Undefined is the legacy anonymous receipt. Null is contradictory evidence
 // and must never be treated as an anonymous acknowledgement.
 function endpointId(row){
  const payload=row?.data;
  let id=row?.serverId??payload?.serverId??undefined;
  if(id!==undefined&&(typeof id!=='string'||!id||payload?.serverId!=null&&payload.serverId!==id))return null;
  for(const source of [row,payload]){
   if(!source||!Object.hasOwn(source,'servers'))continue;
   if(!Array.isArray(source.servers))return null;
   const selected=source.servers.filter(node=>node?.isEndpoint===true);
   const selectedId=selected[0]?.id;
   if(selected.length!==1||typeof selectedId!=='string'||!selectedId||id!==undefined&&id!==selectedId)return null;
   id=selectedId;
  }
  return id;
 }
 function create({epoch,allowed,listen,send,configure,retireConfigure=()=>{},pickConfig,trackMarket=()=>{},unreachable=()=>null,notify=()=>{},setTimer=setTimeout,clearTimer=clearTimeout,setPending=()=>{}}){
  const runs=new Map();
  let mercQuoteSerial=0;
  function begin(key,callback,context=null){
   let old=runs.get(key);if(old&&!old.valid())old.finish({status:'cancelled',code:'SCOPE_CHANGED'});
   old=runs.get(key);if(old){
    if(old.context!==context){
     if(typeof callback==='function')try{callback({status:'unavailable',code:'MERC_QUOTE_CONTEXT_BUSY'});}catch{}
    }else if(typeof callback==='function')old.callbacks.push(callback);
    return null;
   }
   const captured=epoch(),cleanups=new Set(),callbacks=typeof callback==='function'?[callback]:[];let closed=false;
   const valid=()=>!closed&&allowed()&&epoch()===captured;
   const report=(status,code,details={})=>{try{notify({key,status,code,...details});}catch{/* A failed status update must not interrupt a read. */}};
   const finish=result=>{if(closed)return;const effective=valid()?result:{status:'cancelled',code:'SCOPE_CHANGED'};closed=true;for(const cleanup of cleanups)cleanup();cleanups.clear();if(runs.get(key)===op)runs.delete(key);report(effective.status,effective.code||'READ_COMPLETE',Number.isSafeInteger(effective.jobsReadId)?{jobsReadId:effective.jobsReadId}:{});for(const cb of callbacks.splice(0)){try{cb(effective);}catch{}}};
   const cleanup=fn=>{
    const dispose=()=>{if(cleanups.delete(dispose))try{fn();}catch{/* Continue settling the other observers. */}};
    cleanups.add(dispose);
    return dispose;
   };
   const later=(fn,ms)=>{
    let id;
    const cancel=cleanup(()=>clearTimer(id));
    id=setTimer(()=>{if(!cleanups.delete(cancel))return;if(!valid()){finish({status:'cancelled',code:'SCOPE_CHANGED'});return;}fn();},ms);
    return cancel;
   };
   const on=(predicate,fn)=>{
    let listening=true;
    const off=listen(data=>{
     if(!listening)return;
     if(!valid()){finish({status:'cancelled',code:'SCOPE_CHANGED'});return;}
     if(predicate(data))fn(data);
    });
    return cleanup(()=>{listening=false;off();});
   };
   const packet=(name,action,data,watchDelivery=false,marketObserver)=>{
    if(!valid()){finish({status:'cancelled',code:'SCOPE_CHANGED'});return false;}
    const message='42'+JSON.stringify(['event',{event:{name,action},data}]);
    const notSent=()=>finish({status:'unavailable',code:'TRANSPORT_UNAVAILABLE'});
    let unconfirmed=false;
    // A queued packet may expire after send() has already returned true.
    // If the outcome is unknown, keep waiting for the endpoint acknowledgement.
    const ok=watchDelivery?send(message,notSent,()=>{unconfirmed=true;},marketObserver):send(message);
    if(ok===false&&!unconfirmed){notSent();return false;}
    return !closed;
   };
   const op={key,context,callbacks,valid,finish,later,on,packet,report,cleanup};runs.set(key,op);report('loading','READ_STARTED');return op;
  }
  let routeReadId=0,requireNamedEndpoint=false;
  function endpoint(op,spec,next,watchDelivery){
   if(!spec.serverId){next();return;}
   if(unreachable(spec.marketType)){op.finish({status:'unavailable',code:'MARKET_UNREACHABLE'});return;}
   setPending(spec.marketType,true);const clearPending=op.cleanup(()=>setPending(spec.marketType,false));
   let blocked=false,complete=false,proof=null;
   const relevant=data=>{
    if(data.type===spec.unreachableType)return !!spec.unreachableType;
    if(data.type==='COR3_WS_MAP_DATA')return proof!==null&&data.endpointProbe===proof;
    if(data.type!=='COR3_WS_ENDPOINT_RESULT')return false;
    const server=endpointId(data);
    return server===undefined?!requireNamedEndpoint:server===spec.serverId;
   };
   const remove=op.on(relevant,data=>{
    const fallback=data.type==='COR3_WS_MAP_DATA';
    if(fallback){
     if(!Array.isArray(data.servers)||endpointId(data)!==spec.serverId)return;
    }
    complete=true;
    remove();timeout();retry();expiry();clearPending();
    if(data.type===spec.unreachableType||data.success===false||data.error){op.finish({status:'unavailable',code:'MARKET_UNREACHABLE'});return;}
    if(blocked)op.report('loading','READ_RESUMED');
    next();
   });
   const timeout=op.later(()=>{blocked=true;op.report('blocked','ENDPOINT_UNCONFIRMED');},5000);
   const retry=op.later(()=>{
    // Read the in-game map once. A delayed route change is never sent twice.
    proof='relay-route-'+(++routeReadId);
    const valid=()=>op.valid()&&!complete;
    try{send('42'+JSON.stringify(['event',{event:{name:'network-map',action:'get.map'},data:{},requestId:proof}]),
     undefined,undefined,{endpointProbe:proof,valid},valid);}catch{}
   },16000);
   const expiry=op.later(()=>op.finish({status:'cancelled',code:'ENDPOINT_UNCONFIRMED'}),30000);
   op.cleanup(()=>{if(!complete&&blocked)requireNamedEndpoint=true;});
   op.packet('network-map','set.endpoint',{serverId:spec.serverId},watchDelivery);
  }
  function market(spec,callback){
   const op=begin('market:'+spec.marketType+':'+(spec.jobsOnly?'jobs':'all'),callback);if(!op)return true;
   endpoint(op,spec,()=>{
    trackMarket(spec.marketId);
    op.later(()=>op.finish({status:'partial',code:'MARKET_DATA_TIMEOUT'}),15000);
    if(!op.packet('market','get.options',{marketId:spec.marketId}))return;
    if(!spec.jobsOnly&&!op.packet('market','get.lots',{marketId:spec.marketId}))return;
    // Only the observer carried with this local send can complete this read.
    op.packet('market','get.jobs',{marketId:spec.marketId},true,{
     valid:op.valid,
     confirm:jobsReadId=>{
      if(op.valid()&&Number.isSafeInteger(jobsReadId)&&jobsReadId>0)op.finish({status:'ok',jobsReadId});
     }
    });
   },true);return true;
  }
  function mercenaries(spec,callback){
   const quoteContext=spec.rosterOnly?null:spec.mercQuote;
   const context=quoteContext?JSON.stringify([quoteContext.roundId,quoteContext.locationConfigId,quoteContext.hasInsurance]):null;
   const op=begin('merc:'+spec.marketType+(spec.rosterOnly?':roster':''),callback,context);if(!op)return true;
   endpoint(op,spec,()=>{
    let mercs=null,config=null,haveMercs=false,haveConfig=false,started=false;
    const timeout=op.later(()=>op.finish({status:'partial',code:'MERC_DATA_TIMEOUT'}),30000);
    const remove=op.on(d=>d.type===spec.mercType||d.type===spec.configType,data=>{
     if(data.type===spec.mercType){if(data.error){op.finish({status:'partial',code:'MERC_READ_FAILED'});return;}mercs=data.data;haveMercs=true;}
     if(data.type===spec.configType){
      const locations=data.data?.locations;
      if(data.error||!Array.isArray(locations)){op.finish({status:'partial',code:'CONFIG_READ_FAILED'});return;}
      try{config=pickConfig(locations,spec.marketType,quoteContext?.locationConfigId);}
      catch{op.finish({status:'partial',code:'CONFIG_READ_FAILED'});return;}
      haveConfig=true;
     }
     if(started||!haveMercs||!haveConfig)return;started=true;remove();timeout();
     const list=Array.isArray(mercs)?mercs:Array.isArray(mercs?.mercenaries)?mercs.mercenaries:null;
     if(!list){op.finish({status:'partial',code:'MERC_DATA_INVALID'});return;}
     if(spec.rosterOnly){op.finish({status:'ok'});return;}
     const eliteSlots=mercs?.eliteSlots;
     if(eliteSlots!=null&&!Array.isArray(eliteSlots)){op.finish({status:'partial',code:'MERC_DATA_INVALID'});return;}
     const auctionMercs=new Map();
     for(const row of list)if(typeof row?.id==='string'&&row.id)auctionMercs.set(row.id,{row,isElite:false});
     for(const slot of eliteSlots||[]){
      const row=slot?.mercenary;
      if(typeof row?.id==='string'&&row.id)auctionMercs.set(row.id,{row:auctionMercs.get(row.id)?.row??row,isElite:true});
     }
     const candidates=[...auctionMercs.values()].filter(({row})=>!quoteContext||row.status==='AVAILABLE');
     const completeConfig=config?.locationConfigId&&config.zoneConfigId&&config.goalId;
     const selection=completeConfig&&quoteContext?{
      marketId:spec.marketId,locationConfigId:config.locationConfigId,zoneConfigId:config.zoneConfigId,goalId:config.goalId,
      hasInsurance:quoteContext.hasInsurance
     }:null;
     const rows=[];
     const finish=()=>op.finish({status:'ok',...(quoteContext?{quoteBatch:{selection,rows}}:{})});
     if(quoteContext?.locationConfigId&&config?.locationConfigId!==quoteContext.locationConfigId){
      op.finish({status:'ok',quoteBatch:{selection:null,rows:[]}});
      return;
     }
     if(!candidates.length){finish();return;}
     if(!completeConfig){op.finish({status:'partial',code:'CONFIG_UNAVAILABLE'});return;}
     let index=0;
     function next(){
      if(!op.valid()){op.finish({status:'cancelled',code:'SCOPE_CHANGED'});return;}
      if(index>=candidates.length){finish();return;}
      const {row,isElite}=candidates[index++];
      const mercenaryId=row.id;
      const requestId=quoteContext?'relay-merc-quote-'+(++mercQuoteSerial):null;
      let blocked=false;
      const release=op.cleanup(()=>retireConfigure(mercenaryId,requestId,notSent));
      const expiry=op.later(()=>op.finish({status:'partial',code:'MERC_CONFIGURE_UNCONFIRMED'}),12500);
      const off=op.on(d=>d.type==='COR3_WS_MERC_CONFIGURE'&&d.mercenaryId===mercenaryId&&
       (requestId?d.quoteRequestId===requestId:!d.quoteRequestId&&!d.launchTicket),d=>{
       off();timer();expiry();release();
       if(d.error&&!quoteContext){op.finish({status:'partial',code:'MERC_CONFIGURE_FAILED'});return;}
       if(quoteContext&&!d.error&&d.data&&typeof d.data==='object'&&!Array.isArray(d.data)){
        const merc={id:mercenaryId,status:row.status,_isElite:isElite};
        for(const name of ['callsign','name','rank'])if(typeof row[name]==='string')merc[name]=row[name];
        rows.push({merc,quote:d.data});
       }
       if(blocked)op.report('loading','READ_RESUMED');op.later(next,200);
      });
      const timer=op.later(()=>{blocked=true;op.report('blocked','MERC_CONFIGURE_UNCONFIRMED');},5000);
      const notSent=()=>op.finish({status:'unavailable',code:'TRANSPORT_UNAVAILABLE'});
      const args=[mercenaryId,spec.marketId,config.locationConfigId,config.zoneConfigId,config.goalId,quoteContext?.hasInsurance,notSent];
      if(requestId)args.push(requestId);
      if(configure(...args)===false)notSent();
     }
     next();
    });
    if(!op.packet('expeditions','get.mercenaries',{marketId:spec.marketId}))return;
    op.later(()=>op.packet('expeditions','get.config',{marketId:spec.marketId}),500);
    op.later(()=>{
      if(started)return;
      if(!haveMercs&&!op.packet('expeditions','get.mercenaries',{marketId:spec.marketId}))return;
      if(!haveConfig)op.packet('expeditions','get.config',{marketId:spec.marketId});
    },10000);
   },spec.rosterOnly===true);return true;
  }
  function droneOptions(callback){
   const op=begin('drone:options',callback);if(!op)return true;
   op.on(d=>d.action==='get.options'&&(d.type==='COR3_WS_DRONE_OPTIONS'||d.type==='COR3_WS_DRONE_ERROR'),d=>{
    op.finish(d.type==='COR3_WS_DRONE_OPTIONS'?{status:'ok'}:{status:'partial',code:'DRONE_OPTIONS_FAILED'});
   });
   op.later(()=>op.finish({status:'partial',code:'DRONE_OPTIONS_TIMEOUT'}),15000);
   return op.packet('drone-missions','get.options',{},true);
  }
  return Object.freeze({market,mercenaries,droneOptions,cancelAll(){for(const op of [...runs.values()])op.finish({status:'cancelled',code:'READ_CANCELLED'});},active:()=>runs.size});
 }
 root.Cor3ReadRuntimeFactory=Object.freeze({create,endpointId});
})(globalThis);
