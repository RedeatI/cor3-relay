import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import{readFileSync}from'node:fs';
const src=n=>readFileSync(new URL('../extension/'+n,import.meta.url),'utf8');
function fixture({send,notify,setPending,pickConfig,failUnlisten=false}={}){let epoch=1,allowed=true,at=0,n=0,transport=true;const listeners=new Set(),timers=new Map(),packets=[],events=[],configured=[],marketObservers=[];
 const c=vm.createContext({setTimeout,clearTimeout});vm.runInContext(src('read-runtime.js'),c);
 const emit=d=>{for(const fn of [...listeners])fn(d);};const runtime=c.Cor3ReadRuntimeFactory.create({epoch:()=>epoch,allowed:()=>allowed,listen:fn=>{listeners.add(fn);return()=>{if(failUnlisten)throw Error('unlisten failed');listeners.delete(fn);};},send:(p,...callbacks)=>{packets.push(JSON.parse(p.slice(2))[1]);if(callbacks[2])marketObservers.push(callbacks[2]);return send?send(p,...callbacks):transport;},configure:(id,marketId)=>{configured.push({id,marketId});return transport;},pickConfig:pickConfig||(()=>({locationConfigId:'location',zoneConfigId:'zone',goalId:'goal'})),notify:x=>{events.push(x);notify?.(x);},setPending,setTimer:(fn,ms)=>{const id=++n;timers.set(id,{fn,at:at+ms});return id;},clearTimer:id=>timers.delete(id)});
 function advance(ms){const end=at+ms;for(let i=0;i<1000;i++){const next=[...timers.entries()].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;const[id,t]=next;timers.delete(id);at=t.at;t.fn();}at=end;}
 return {runtime,packets,events,configured,marketObservers,emit,advance,listeners,timers,revoke:()=>{epoch++;allowed=false;runtime.cancelAll();},resume:()=>{epoch++;allowed=true;},transport:x=>transport=x};
}
const home={marketType:'home',marketId:'home'},remote={marketType:'usol',marketId:'usol',serverId:'server-usol',unreachableType:'COR3_WS_USOL_MARKET_UNREACHABLE'};
const merc={...home,mercType:'MERC',configType:'CONFIG'};
function expeditionFixture(expeditions,{blocked=false,enabled=true,autoClaim=true,confirmation=[]}={}){
 const timers=[],posts=[],finished=[],listeners=new Set();
 const context=vm.createContext({
  cor3AutomationAllowed:()=>true,autoSendInProgress:false,_initialFetchDone:true,mercLaunchTask:null,
  autoSendExpeditionBlocked:blocked,initialMercsReady:true,_collectedExpeditionIds:new Set(),
  creditFloorBlocks:()=>false,getAutomationActive:()=>({type:'auto-send'}),
  _broadcastQueueStatus(){},expeditionLog(){},timedActivityRunning:()=>false,clearTimeout(){},setTimeout:fn=>timers.push(fn),
  console:{log(){}},location:{origin:'https://cor3.gg'},window:{addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn),postMessage:msg=>{
    posts.push(msg);
    if(msg.requireSnapshot&&confirmation)for(const fn of listeners)fn({source:context.window,origin:context.location.origin,data:{type:'COR3_WS_EXPEDITIONS',authoritative:true,partial:false,expeditions:confirmation}});
  }},
  Cor3CenterStore:{get:(_key,callback)=>callback({autoSendMerc:{enabled,autoClaim}}),remove(){}},
  _automationFinish:(owner,ticket)=>finished.push([owner,ticket]),
 });
 const script=src('content.js');
 vm.runInContext(script.slice(script.indexOf('  function mercExpeditionStatus('),script.indexOf('  function proceedWithMerc(')),context);
 context.checkAutoSendExclusive(expeditions,{id:'exp-ticket',valid:()=>true,onRelease() {}});
 for(const fn of timers)fn();
 return {context,posts,finished};
}
test('failed and expired expedition rows no longer block an empty slot',()=>{
 const f=expeditionFixture([{id:'failed',status:'FAILED'},{id:'expired',status:'EXPIRED'}],{blocked:true});
 assert.deepEqual(f.posts.map(msg=>msg.type),['COR3_REQUEST_EXPEDITIONS','COR3_REQUEST_MERCENARIES']);
 assert.equal(f.context.autoSendExpeditionBlocked,false);
 assert.deepEqual(f.finished,[]);
});
test('an empty cache cannot dispatch after an event, unclaimed success or missing active reply',()=>{
 for(const confirmation of [null,[{status:'EVENT'}],[{status:'SUCCESS'}]]){
  const f=expeditionFixture([],{confirmation});
  assert.deepEqual(f.posts.map(msg=>msg.type),['COR3_REQUEST_EXPEDITIONS']);
  assert.deepEqual(f.finished,[['auto-send','exp-ticket']]);
 }
 const f=expeditionFixture([{status:'ARCHIVED'}],{confirmation:[{status:'ARCHIVED'}]});
 assert.deepEqual(f.posts.map(msg=>msg.type),['COR3_REQUEST_EXPEDITIONS','COR3_REQUEST_MERCENARIES']);
});
test('an active, unclaimed, or unknown slot cannot launch another expedition',()=>{
 for(const row of [{status:'IN_PROGRESS'},{status:'COMPLETED'},{status:'FUTURE_STATE'},null]){
  const f=expeditionFixture([{status:'FAILED'},row],{blocked:true,autoClaim:false});
  assert.deepEqual(f.posts,[]);
  assert.deepEqual(f.finished,[['auto-send','exp-ticket']]);
 }
 const f=expeditionFixture([{status:'EXPIRED'}],{enabled:false});
 assert.deepEqual(f.posts,[]);
});
function mercRewardFixture({expeditionContainerAttempt, autoClaim, status='COMPLETED', paid=false, spendingHeld=false, failReconciliation}={}) {
 const posts=[],timers=new Map(),logs=[];
 const expedition={id:'exp-one',status,containerOpenedAt:paid?'2030-01-01T00:00:00Z':null};
 const state={expeditionContainerAttempt,autoSendMerc:{enabled:true,autoClaim},expeditionsData:[expedition]};
 let scope={accountId:'FREEL_FF000001-0001',documentId:'document-one'},finished=0,release,serial=0,busy=false;
 const task={id:'ticket',valid:()=>!!scope&&!finished,finish:()=>{if(!finished++)release?.();},onRelease:fn=>{release=fn;}};
 const context=vm.createContext({mercClaim:null,mercClaimReadAt:0,autoSendInProgress:false,
  autoSendExpeditionBlocked:false,_initialFetchDone:true,_collectedExpeditionIds:new Set(),
  cor3AutomationAllowed:()=>!!scope,networkScope:()=>scope,sameRecoveryScope:(a,b)=>!!a&&a===b,
  timedActivityRunning:()=>busy,checkAutoSendOnExpeditionData:()=>{},creditFloorBlocks:()=>false,
  confirmMercConnectionRead:()=>{},confirmMercLaunchFromExpeditions:()=>{},
  console:{log(){}},location:{origin:'https://cor3.gg'},window:{postMessage:msg=>posts.push(msg)},expeditionLog:code=>logs.push(code),
  setTimeout:(fn,ms)=>{timers.set(++serial,{fn,ms});return serial;},clearTimeout:id=>timers.delete(id),
  Cor3CenterStore:{
   get:(_keys,callback)=>callback?callback(state):Promise.resolve(state),
   set(value){
    if(failReconciliation==='write'&&Array.isArray(value.expeditionsData)&&!value.expeditionsData.length){failReconciliation=null;throw Error('cache write failed');}
    Object.assign(state,value);
   },
   remove(key){
    if(failReconciliation==='remove'&&key==='expeditionContainerAttempt'){failReconciliation=null;throw Error('hold removal failed');}
    delete state[key];
   }
  },
  _automationFinish:()=>task.finish(),deferMercCredits:async()=>{}
 });
 const script=src('content.js');
 const section=(start,end)=>script.slice(script.indexOf(start),script.indexOf(end));
 vm.runInContext(section('  function currentMercClaim(', '  function setInitialFetchDone(')+
  section('  function checkAutoSendExclusive(', '  function currentMercDispatch(')+
  `function receive(event){${section("      if (event.origin === location.origin && event.data?.type === 'COR3_WS_CONTAINER_OPENED')", '      if (event.data && event.data.type === "COR3_WS_INSUFFICIENT_CREDITS")')}
   ${section("      if (event.origin === location.origin && event.data?.type === 'COR3_MAIL_CLAIMED'", '      if (event.data && event.data.type === "COR3_WS_GAMEPLAY")')}}`,context);
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 context.checkAutoSendExclusive([expedition],task,spendingHeld);
 return {state,posts,logs,busy:()=>{busy=true;},revoke:()=>{scope=null;release?.();},finished:()=>finished,
  recoveryAt:()=>context.mercClaimReadAt,
  receive:async data=>{context.receive({origin:'https://cor3.gg',data});await settle();},
  observe:(rows,authoritative,partial)=>context.observeMercExpeditions(rows,authoritative,partial,Date.now()),
  time:async (ms)=>{for(const [id,timer] of [...timers])if(timer.ms<=ms){timers.delete(id);timer.fn();}await settle();}};
}
test('claim defaults on, preserves explicit off, and rechecks settings and timed activity before payment',async()=>{
 const on=mercRewardFixture();await on.time(11000);
 assert.equal(on.state.expeditionContainerAttempt,'exp-one');assert.equal(on.posts[0].type,'COR3_OPEN_CONTAINER');
 const off=mercRewardFixture({autoClaim:false});await off.time(11000);assert.equal(off.posts.length,0);
 const switched=mercRewardFixture();switched.state.autoSendMerc.autoClaim=false;await switched.time(11000);assert.equal(switched.posts.length,0);
 const busy=mercRewardFixture();busy.busy();await busy.time(11000);assert.equal(busy.posts.length,0);
 const old=mercRewardFixture();old.revoke();await old.time(11000);assert.equal(old.posts.length,0);
});
test('uncorrelated and ambiguous open responses cannot claim or issue another payment',async()=>{
 const f=mercRewardFixture();await f.time(11000);
 await f.receive({type:'COR3_WS_CONTAINER_OPENED',expeditionId:'exp-other',data:{id:'exp-other'}});
 assert.equal(f.posts.length,1);
 await f.receive({type:'COR3_WS_CONTAINER_OPENED',expeditionId:'exp-one',error:{message:'operation pending'}});
 await f.time(60000);assert.equal(f.posts.length,1);assert.equal(f.finished(),1);
 const next=mercRewardFixture({expeditionContainerAttempt:f.state.expeditionContainerAttempt});
 await next.time(60000);assert.equal(next.posts.length,0);
});
test('the game partial success and full success statuses enter the existing claim flow', async()=>{
 for (const status of ['PARTIAL_SUCCESS','FULL_SUCCESS']) {
  const f=mercRewardFixture({status});
  await f.time(11000);
  assert.deepEqual(f.posts.map(msg=>msg.type),['COR3_OPEN_CONTAINER']);
 }
});
test('only an authoritative closed expedition clears its unresolved payment hold', async()=>{
 const f=mercRewardFixture({expeditionContainerAttempt:'exp-one'});
 await f.observe([{id:'exp-one',status:'EXPIRED'}],true,true);
 assert.equal(f.state.expeditionContainerAttempt,'exp-one');
 await f.observe([{id:'exp-one',status:'FUTURE_STATE'}],true,false);
 assert.equal(f.state.expeditionContainerAttempt,'exp-one');
 await f.observe([{id:'exp-one',status:'EXPIRED'}],true,false);
 assert.equal(f.state.expeditionContainerAttempt,undefined);
 assert.deepEqual(f.posts,[]);
});
test('only the matching confirmed mailbox result advances a paid expedition',async()=>{
 const f=mercRewardFixture({paid:true,expeditionContainerAttempt:'exp-one',spendingHeld:true});
 assert.deepEqual(f.posts.map(msg=>msg.type),['COR3_CHECK_MAIL']);
 await f.receive({type:'COR3_MAIL_CLAIMED',source:'EXPEDITION',sourceId:'exp-one',assumed:true});
 await f.receive({type:'COR3_MAIL_CLAIMED',source:'EXPEDITION',sourceId:'exp-other'});
 assert.equal(f.finished(),0);
 await f.receive({type:'COR3_MAIL_CLAIMED',source:'EXPEDITION',sourceId:'exp-one',assumed:false});
 assert.equal(f.finished(),1);assert.equal(f.state.expeditionContainerAttempt,undefined);
});
test('a proven unsent open is released only for the matching automation ticket',async()=>{
 const f=mercRewardFixture();await f.time(11000);
 await f.receive({type:'COR3_CONTAINER_NOT_SENT',expeditionId:'exp-one',claimTicket:'other'});
 assert.equal(f.finished(),0);
 await f.receive({type:'COR3_CONTAINER_NOT_SENT',expeditionId:'exp-one',claimTicket:'ticket'});
 assert.equal(f.finished(),1);assert.equal(f.state.expeditionContainerAttempt,undefined);
});
test('a late confirmed mailbox completion settles its previous payment after the queue lease is released',async()=>{
 const f=mercRewardFixture();await f.time(11000);await f.time(45000);
 assert.equal(f.finished(),1);assert.equal(f.state.expeditionContainerAttempt,'exp-one');
 await f.receive({type:'COR3_MAIL_CLAIMED',source:'EXPEDITION',sourceId:'exp-one',assumed:false});
 assert.equal(f.finished(),1);assert.equal(f.state.expeditionContainerAttempt,undefined);
});
for(const failure of ['write','remove'])test('a completed mercenary reward releases its hold after a local '+failure+' failure',async()=>{
 const f=mercRewardFixture({paid:true,expeditionContainerAttempt:'exp-one',spendingHeld:true,failReconciliation:failure});
 const retained=f.state.expeditionsData[0];
 await f.time(45000);
 await f.receive({type:'COR3_MAIL_CLAIMED',source:'EXPEDITION',sourceId:'exp-one',assumed:false});
 assert.equal(f.state.expeditionContainerAttempt,'exp-one');
 assert.ok(f.recoveryAt()>Date.now());
 await f.observe([retained],true,true);
 assert.equal(f.state.expeditionContainerAttempt,'exp-one');
 await f.observe([retained],true,false);
 assert.equal(f.state.expeditionContainerAttempt,undefined);
 assert.deepEqual(f.posts.map(post=>post.type),['COR3_CHECK_MAIL']);
});
test('a partial update cannot discard other occupied expeditions or release an unknown payment',async()=>{
 const f=mercRewardFixture({expeditionContainerAttempt:'exp-one'});
 await f.observe([{id:'exp-other',status:'IN_PROGRESS'}],false,true);
 assert.deepEqual(Array.from(f.state.expeditionsData,row=>row.id),['exp-one','exp-other']);
 assert.equal(f.state.expeditionContainerAttempt,'exp-one');
 await f.observe([{id:'exp-other',status:'IN_PROGRESS'}],true,false);
 assert.equal(f.state.expeditionContainerAttempt,undefined);
});
test('the expedition refresh still requests a complete snapshot after a partial room update', async () => {
 const code=src('content-early.js');
 const run=(partial)=>{
  const posts=[],listeners=new Set(),timers=[];
  const location={origin:'https://cor3.gg'};
  const window={addEventListener(_type,fn){listeners.add(fn);},removeEventListener(_type,fn){listeners.delete(fn);}};
  const ctx=vm.createContext({
   window,location,console:{log(){}},packetStamp:()=>({}),packetValid:()=>true,
   enterRooms:async()=>true,wsSend:packet=>posts.push(JSON.parse(packet.slice(2))[1].event.action),
   setTimeout:fn=>timers.push(fn)
  });
  vm.runInContext(code.slice(code.indexOf('  window.__cor3RequestExpeditions ='),code.indexOf('  window.__cor3RespondDecision =')),ctx);
  window.__cor3RequestExpeditions();
  return {posts,settle:async()=>{
   await Promise.resolve();
   for(const listener of [...listeners])listener({source:window,origin:location.origin,data:{
    type:'COR3_WS_EXPEDITIONS',expeditions:[{id:'synthetic',status:'COMPLETED'}],partial
   }});
   for(const timer of timers)timer();
   assert.equal(listeners.size,0);
  }};
 };
 const partial=run(true),full=run(false);
 await partial.settle();
 await full.settle();
 assert.deepEqual(partial.posts,['get.active']);
 assert.deepEqual(full.posts,[]);
});

test('duplicate mercenary readers share one request and both callbacks settle exactly once',()=>{const f=fixture(),a=[],b=[];f.runtime.mercenaries(merc,x=>a.push(x));f.runtime.mercenaries(merc,x=>b.push(x));assert.equal(f.packets.length,1);f.emit({type:'MERC',data:{mercenaries:[]}});f.advance(500);f.emit({type:'CONFIG',data:{locations:[]}});assert.equal(a.length,1);assert.equal(b.length,1);assert.equal(a[0].status,'ok');assert.equal(f.runtime.active(),0);assert.equal(f.timers.size,0);assert.equal(f.listeners.size,0);});
test('late data timeout is partial and cannot become a false empty success',()=>{const f=fixture(),r=[];f.runtime.mercenaries(merc,x=>r.push(x));f.advance(30000);assert.equal(r[0].status,'partial');assert.equal(r[0].code,'MERC_DATA_TIMEOUT');assert.equal(f.listeners.size,0);});
test('remote endpoint rejection never starts market reads or path-through',()=>{const f=fixture(),r=[];f.runtime.market(remote,x=>r.push(x));f.emit({type:'COR3_WS_ENDPOINT_RESULT',success:false,error:{message:'no-path'}});assert.equal(r[0].status,'unavailable');assert.equal(f.packets.length,1);assert.equal(f.listeners.size,0);});
test('an unacknowledged endpoint holds the attempt and resumes on its late acknowledgement',()=>{const f=fixture(),r=[];f.runtime.market(remote,x=>r.push(x));f.advance(10000);assert.equal(r.length,0);assert.equal(f.packets.length,1);assert.equal(f.events.at(-1).code,'ENDPOINT_UNCONFIRMED');f.emit({type:'COR3_WS_ENDPOINT_RESULT',success:true,serverId:'server-usol'});assert.equal(f.packets.length,4);f.marketObservers.at(-1).confirm(11);assert.equal(r[0].status,'ok');assert.equal(f.runtime.active(),0);});
test('another endpoint or market cannot settle the current read',()=>{const f=fixture(),r=[];f.runtime.market(remote,x=>r.push(x));f.emit({type:'COR3_WS_ENDPOINT_RESULT',success:true,serverId:'other'});assert.equal(f.packets.length,1);f.emit({type:'COR3_MARKET_FETCH_COMPLETE',marketType:'home',marketId:'home'});assert.equal(r.length,0);});
test('jobs-only refresh omits lots and settles only its matching market',()=>{const f=fixture(),r=[];f.runtime.market({...home,jobsOnly:true},x=>r.push(x));assert.deepEqual(f.packets.map(p=>p.event.action),['get.options','get.jobs']);f.marketObservers.at(-1).confirm(11);assert.equal(r[0].status,'ok');});
test('a missing socket reports unavailable and stops the read without more packets',()=>{const f=fixture(),r=[];f.transport(false);f.runtime.market(home,x=>r.push(x));f.advance(30000);assert.equal(r[0].status,'unavailable');assert.equal(f.packets.length,1);assert.equal(f.listeners.size,0);});
test('mercenary configure acknowledgements must match the individual mercenary',()=>{const f=fixture(),r=[];f.runtime.mercenaries(merc,x=>r.push(x));f.emit({type:'MERC',data:{mercenaries:[{id:'one'},{id:'two'}]}});f.emit({type:'CONFIG',data:{locations:[]}});assert.equal(f.configured.length,1);f.emit({type:'COR3_WS_MERC_CONFIGURE',mercenaryId:'other',data:{}});f.advance(6000);assert.equal(f.configured.length,1);assert.equal(r.length,0);assert.equal(f.events.at(-1).code,'MERC_CONFIGURE_UNCONFIRMED');f.emit({type:'COR3_WS_MERC_CONFIGURE',mercenaryId:'one',data:{}});f.advance(200);assert.equal(f.configured.length,2);f.emit({type:'COR3_WS_MERC_CONFIGURE',mercenaryId:'two',data:{}});f.advance(200);assert.equal(r[0].status,'ok');});
test('epoch revocation cancels waiters and removes timers; resume cannot revive old reads',()=>{const f=fixture(),r=[];f.runtime.mercenaries(merc,x=>r.push(x));f.revoke();assert.equal(r[0].status,'cancelled');assert.equal(f.listeners.size,0);assert.equal(f.timers.size,0);f.resume();f.advance(60000);f.emit({type:'CONFIG',data:{locations:[]}});assert.equal(f.packets.length,1);assert.equal(f.configured.length,0);});
test('one read instance cannot cancel another browser/account instance',()=>{const a=fixture(),b=fixture(),results=[];a.runtime.market(home,()=>{});b.runtime.market(home,x=>results.push(x));a.revoke();b.marketObservers.at(-1).confirm(11);assert.equal(results[0].status,'ok');});
test('callback failure does not prevent another waiter or cleanup',()=>{const f=fixture(),results=[];f.runtime.market(home,()=>{throw Error('caller-failed');});f.runtime.market(home,x=>results.push(x));f.marketObservers.at(-1).confirm(11);assert.equal(results[0].status,'ok');assert.equal(f.runtime.active(),0);});
test('read telemetry cannot prevent dispatch or any joined completion callback',()=>{
 const f=fixture({notify:()=>{throw Error('telemetry-unavailable');}}),results=[];
 f.runtime.droneOptions(x=>results.push(x));f.runtime.droneOptions(x=>results.push(x));
 assert.equal(f.packets.length,1);
 f.emit({type:'COR3_WS_DRONE_OPTIONS',action:'get.options'});
 assert.deepEqual(results.map(x=>x.status),['ok','ok']);
 assert.equal(f.runtime.active(),0);assert.equal(f.timers.size,0);assert.equal(f.listeners.size,0);
});
test('finishing a remote read does not clear a later endpoint wait after the first wait was acknowledged',()=>{
 const pending=[],f=fixture({setPending:(type,value)=>pending.push([type,value])});
 f.runtime.market(remote,()=>{});
 f.emit({type:'COR3_WS_ENDPOINT_RESULT',success:true,serverId:'server-usol'});
 f.runtime.market({...remote,jobsOnly:true},()=>{});
 f.emit({type:'COR3_MARKET_FETCH_COMPLETE',marketType:'usol',marketId:'usol'});
 assert.deepEqual(pending,[['usol',true],['usol',false],['usol',true]]);
 f.revoke();
 assert.deepEqual(pending.slice(3),[['usol',false]]);
});
test('overlapping drone status readers share one packet and a timeout allows a later read',()=>{
 const f=fixture(),replies=[];for(let i=0;i<10;i++)f.runtime.droneOptions(result=>replies.push(result));
 assert.equal(f.packets.length,1);assert.equal(f.packets[0].event.action,'get.options');
 f.emit({type:'COR3_WS_DRONE_ERROR',action:'launch'});assert.equal(replies.length,0);
 f.advance(15000);assert.equal(replies.length,10);assert.ok(replies.every(x=>x.code==='DRONE_OPTIONS_TIMEOUT'));
 f.runtime.droneOptions(result=>replies.push(result));f.emit({type:'COR3_WS_DRONE_OPTIONS',action:'get.options'});
 assert.equal(f.packets.length,2);assert.equal(replies.at(-1).status,'ok');assert.equal(f.runtime.active(),0);
});

test('the real drone polling adapter skips fresh responses and in-flight callbacks from a previous document',()=>{
 const code=src('content.js');let at=100000,scope={accountId:'FREEL_FF000009-0009',documentId:'first'},reply,reads=0;const messages=[];
 const c={networkScope:()=>scope,isContextValid:()=>true,cor3AutomationAllowed:()=>true,Date:{now:()=>at},lastDroneOptionsRead:{...scope,at},_droneRateLimit:null,Cor3CenterStore:{get(_key,callback){++reads;reply=callback;}},window:{postMessage:m=>messages.push(m)}};
 vm.runInNewContext(code.slice(code.indexOf('  function pollDroneOptions('),code.indexOf('  setInterval(pollDroneOptions')),c);
 c.pollDroneOptions();assert.equal(reads,0);
 at+=60000;c.pollDroneOptions();assert.equal(reads,1);scope={...scope,documentId:'second'};
 reply({autoDrone:{enabled:true}});assert.equal(messages.length,0);
 c.pollDroneOptions();reply({autoDrone:{enabled:true}});assert.equal(messages.length,1);
});
test('the real configure adapter removes an unsent pending ID instead of waiting forever',()=>{const code=src('content-early.js'),w={__cor3PendingMercConfigures:[]},c={window:w,HOME_MARKET_ID:'home',wsSend:()=>false,console:{log(){}}};vm.runInNewContext(code.slice(code.indexOf('  window.__cor3RequestMercConfigure ='),code.indexOf('  window.__cor3RequestUsolMercenaries =')),c);assert.equal(w.__cor3RequestMercConfigure('merc','home','location','zone','goal'),false);assert.equal(w.__cor3PendingMercConfigures.length,0);});
function transportFixture(){let at=10000,epoch=1,abort=1,socket=true;const sent=[],warnings=[],scheduled=[];const ws={readyState:1,send:m=>sent.push(m)};
 const c=vm.createContext({window:{__cor3MasterGate:{snapshot:()=>({generation:epoch}),permitsPacket:()=>true},postMessage:m=>warnings.push(m)},location:{origin:'https://cor3.gg'},Cor3MasterCore:{isReadOnlyPacket:m=>m==='read'},Date:{now:()=>at},getMarketRefreshAbortId:()=>abort,getActiveSocket:()=>socket?ws:null,setActiveSocket(){},OrigWebSocket:{OPEN:1},trackedSockets:[],socketLastActivity:new Map(),WS_THROTTLE_MS:200,WS_QUEUE_MAX:3,wsSendLastTime:0,wsSendQueue:[],wsSendFlushTimer:null,scheduleFlush:ms=>scheduled.push(ms),relaySocketSends:new WeakSet(),noteMarketReadRequest(){}});
 const code=src('content-early.js');vm.runInContext(code.slice(code.indexOf('  function packetStamp('),code.indexOf('  function queueRetryOp(')),c);return {c,sent,warnings,advance:ms=>at+=ms,pause:()=>epoch++,change:()=>abort++,disconnect:()=>socket=false,ws};
}
test('old queued packets cannot cross a pause/resume generation',()=>{const f=transportFixture();f.c.wsSendLastTime=10000;f.c.wsSend('mutation');f.pause();f.advance(500);f.c.wsSendFlush();assert.equal(f.sent.length,0);assert.equal(f.warnings.at(-1).code,'PACKET_EXPIRED');});
test('queued wallet-sensitive mutations are authorized at transport flush, not when enqueued',()=>{
 const f=transportFixture();let budgetValid=true,checks=0,unsent=0;
 f.c.wsSendLastTime=10000;
 assert.equal(f.c.wsSend('mutation',()=>{unsent++;},undefined,undefined,()=>{checks++;return budgetValid;}),true);
 assert.equal(checks,0);
 budgetValid=false;
 f.advance(250);f.c.wsSendFlush();
 assert.deepEqual(f.sent,[]);assert.equal(checks,1);assert.equal(unsent,1);
});
test('a queued USOL roster endpoint that never left releases its read and queue ticket',()=>{
 const transport=transportFixture(),results=[];
 const f=fixture({send:transport.c.wsSend});
 const c=vm.createContext({});
 vm.runInContext(src('network-coordinator.js'),c);
 const queue=c.Cor3NetworkCoordinator.create({
  scope:()=>({accountId:'FREEL_FF000009-0009',documentId:'fixture-document'}),
  allowed:()=>true
 });
 transport.c.wsSendLastTime=10000;
 queue.enqueue('manual-market:roster-usol',ticket=>{
  f.runtime.mercenaries({...merc,...remote,rosterOnly:true},result=>{
   results.push(result);
   ticket.finish();
  });
 });
 let nextReadStarted=false;
 queue.enqueue('status-refresh',ticket=>{nextReadStarted=true;ticket.finish();});
 f.advance(5100);
 assert.equal(f.events.at(-1).code,'ENDPOINT_UNCONFIRMED');
 assert.equal(nextReadStarted,false);
 transport.advance(5100);transport.c.wsSendFlush();
 assert.equal(transport.warnings.at(-1).code,'PACKET_EXPIRED');
 assert.equal(transport.sent.length,0);
 assert.equal(results.length,1);
 assert.equal(results[0].code,'TRANSPORT_UNAVAILABLE');
 assert.equal(nextReadStarted,true);
 assert.equal(queue.current(),null);
 assert.equal(f.runtime.active(),0);
 f.emit({type:'COR3_WS_ENDPOINT_RESULT',success:true,serverId:remote.serverId});
 assert.equal(f.packets.length,1);
 assert.equal(f.listeners.size,0);
 assert.equal(f.timers.size,0);
});
test('a roster endpoint with an uncertain send holds until its matching acknowledgement',()=>{
 const transport=transportFixture(),results=[];
 const originalSend=transport.ws.send;
 transport.ws.send=()=>{throw Error('outcome unknown');};
 const f=fixture({send:transport.c.wsSend});
 f.runtime.mercenaries({...merc,...remote,rosterOnly:true},result=>results.push(result));
 assert.equal(transport.warnings.at(-1).code,'SEND_UNCONFIRMED');
 transport.ws.send=originalSend;
 f.advance(10000);
 assert.equal(f.events.at(-1).code,'ENDPOINT_UNCONFIRMED');
 assert.equal(results.length,0);
 assert.equal(f.runtime.active(),1);
 f.emit({type:'COR3_WS_ENDPOINT_RESULT',success:true,serverId:'another-server'});
 assert.equal(f.packets.length,1);
 f.emit({type:'COR3_WS_ENDPOINT_RESULT',success:true,serverId:remote.serverId});
 f.emit({type:'MERC',data:{mercenaries:[]}});
 transport.advance(500);f.advance(500);
 f.emit({type:'CONFIG',data:{locations:[]}});
 assert.equal(results.length,1);
 assert.equal(results[0].status,'ok');
 assert.equal(f.configured.length,0);
});
test('a queued remote market endpoint that expires never reports a market receipt',()=>{
 const transport=transportFixture(),results=[];
 const f=fixture({send:transport.c.wsSend});
 transport.c.wsSendLastTime=10000;
 f.runtime.market(remote,result=>results.push(result));
 f.advance(5100);
 assert.equal(f.events.at(-1).code,'ENDPOINT_UNCONFIRMED');
 transport.advance(5100);transport.c.wsSendFlush();
 assert.equal(transport.warnings.at(-1).code,'PACKET_EXPIRED');
 assert.equal(transport.sent.length,0);
 assert.equal(results.length,1);
 assert.equal(results[0].code,'TRANSPORT_UNAVAILABLE');
 f.emit({type:'COR3_WS_ENDPOINT_RESULT',success:true,serverId:remote.serverId});
 f.emit({type:'COR3_MARKET_FETCH_COMPLETE',marketType:remote.marketType,marketId:remote.marketId,jobsReadId:12});
 assert.equal(results.length,1);
 assert.equal(f.packets.length,1);
 assert.equal(f.listeners.size,0);
 assert.equal(f.timers.size,0);
});
test('an uncertain remote market endpoint holds until a correlated acknowledgement',()=>{
 const transport=transportFixture(),results=[];
 const originalSend=transport.ws.send;
 transport.ws.send=()=>{throw Error('outcome unknown');};
 const f=fixture({send:transport.c.wsSend});
 f.runtime.market({...remote,jobsOnly:true},result=>results.push(result));
 assert.equal(transport.warnings.at(-1).code,'SEND_UNCONFIRMED');
 transport.ws.send=originalSend;
 f.advance(15000);
 assert.equal(results.length,0);
 f.emit({type:'COR3_WS_ENDPOINT_RESULT',success:true,serverId:'other-market'});
 assert.equal(f.packets.length,1);
 f.emit({type:'COR3_WS_ENDPOINT_RESULT',success:true,serverId:remote.serverId});
 f.marketObservers.at(-1).confirm(12);
 assert.equal(results[0].status,'ok');
 assert.equal(results[0].jobsReadId,12);
});
test('a queued drone options read ends when its socket vanished before send',()=>{
 const transport=transportFixture(),results=[];
 const f=fixture({send:transport.c.wsSend});
 transport.c.wsSendLastTime=10000;
 f.runtime.droneOptions(result=>results.push(result));
 transport.disconnect();transport.advance(250);transport.c.wsSendFlush();
 assert.equal(transport.warnings.at(-1).code,'SOCKET_UNAVAILABLE');
 assert.equal(results[0].code,'TRANSPORT_UNAVAILABLE');
 assert.equal(f.runtime.active(),0);
 assert.equal(f.timers.size,0);
 assert.equal(f.listeners.size,0);
});
test('an uncertain drone options send stays attached to its read until acknowledgement',()=>{
 const transport=transportFixture(),results=[];
 transport.ws.send=()=>{throw Error('outcome unknown');};
 const f=fixture({send:transport.c.wsSend});
 f.runtime.droneOptions(result=>results.push(result));
 assert.equal(transport.warnings.at(-1).code,'SEND_UNCONFIRMED');
 f.advance(10000);
 f.emit({type:'COR3_WS_DRONE_OPTIONS',action:'repair'});
 assert.equal(results.length,0);
 f.runtime.droneOptions(result=>results.push(result));
 assert.equal(f.packets.length,1);
 f.emit({type:'COR3_WS_DRONE_OPTIONS',action:'get.options'});
 assert.equal(results.length,2);
 assert.equal(results[0].status,'ok');
 assert.equal(f.runtime.active(),0);
});
test('queued packets retain original session generation and finite lifetime',()=>{for(const change of ['change','expire']){const f=transportFixture();f.c.wsSendLastTime=10000;f.c.wsSend('mutation');if(change==='change')f.change();f.advance(change==='expire'?6000:500);f.c.wsSendFlush();assert.equal(f.sent.length,0);}});
test('missing sockets fail rather than replaying commands when another socket appears',()=>{const f=transportFixture();f.disconnect();assert.equal(f.c.wsSend('mutation'),false);assert.equal(f.c.wsSendQueue.length,0);assert.equal(f.sent.length,0);});
test('a thrown send stays unconfirmed and never enters a retry queue',()=>{const f=transportFixture();f.ws.send=()=>{throw Error('unknown-socket-outcome');};assert.equal(f.c.wsSend('mutation'),false);assert.equal(f.c.wsSendQueue.length,0);assert.equal(f.warnings.at(-1).code,'SEND_UNCONFIRMED');assert.ok(!JSON.stringify(f.warnings).includes('mutation'));});
test('queue overflow rejects the new command without silently dropping an earlier step',()=>{const f=transportFixture();f.c.wsSendLastTime=10000;for(const cmd of ['a','b','c'])f.c.wsSend(cmd);assert.equal(f.c.wsSend('d'),false);assert.deepEqual(Array.from(f.c.wsSendQueue,x=>x.msg),['a','b','c']);});

test('repair acknowledges only repair while a joined status read waits for actual options',()=>{
 const f=fixture(), received=[];
 const c={window:{postMessage:m=>f.emit(m)}};
 const main=src('content-early.js');
 vm.runInNewContext(main.slice(main.indexOf('  function handleDroneMessage('),main.indexOf('  window.__cor3RequestDroneOptions')),c);
 f.runtime.droneOptions(result=>received.push(result));
 c.handleDroneMessage('drone-missions',{event:{action:'repair'},data:{durability:10}});
 f.emit({type:'COR3_WS_DRONE_OPTIONS'});
 assert.equal(received.length,0);
 c.handleDroneMessage('drone-missions',{event:{action:'get.options'},data:{drone:null}});
 assert.equal(received[0].status,'ok');assert.equal(f.packets.length,1);
});

test('session expiry affects only the reporting game socket and repeated or puzzle events do not reset the page',()=>{
 let allowed=true, resets=0,notices=0;
 const socket=()=>({readyState:1,closed:0,close(){this.closed++;}});
 const a=socket(),b=socket(),puzzle=socket();puzzle.__cor3IsMinigame=true;
 const c={trackedSockets:[a,b],expiredSockets:new WeakSet(),cor3AutomationAllowed:()=>allowed,setCapturedBearerToken(){},
  setTokenExpiredFlag(){},bumpMarketRefreshAbortId:()=>++resets,console:{log(){}},OrigWebSocket:{OPEN:1},queueRetryOp(){},
  window:{postMessage(){notices++;}}};
 const main=src('content-early.js'),start=main.indexOf('    if (eventName === "error" && payload && payload.message === "token-expired")');
 vm.runInNewContext('function receive(socket,eventName,payload){'+main.slice(start,main.indexOf('    if (eventName === "specialists"',start))+'}',c);
 for(const ws of [puzzle,socket(),a,a])c.receive(ws,'error',{message:'token-expired'});
 assert.deepEqual([a.closed,b.closed,puzzle.closed,resets,notices],[1,0,0,1,1]);
 allowed=false;c.receive(b,'error',{message:'token-expired'});assert.equal(b.closed,0);assert.equal(resets,1);
});


test('a market jobs receipt carries the list revision into the verified completion event',()=>{
 const f=fixture(),finished=[];
 f.runtime.market(home,x=>finished.push(x));
 f.marketObservers.at(-1).confirm(413);
 assert.equal(finished[0].jobsReadId,413);
 assert.equal(f.events.at(-1).jobsReadId,413);
 assert.equal(f.events.at(-1).status,'ok');
});


test('a jobs reply follows its own socket request even if a different market was opened meanwhile',()=>{
 const source=src('content-early.js');
 const end=source.indexOf('  function installWebSocketProxy(');
 const isolated=source.slice(source.indexOf('  const marketReadRequests'),end);
 const marketRules=source.slice(source.indexOf('    if (eventName === "market" && payload && payload.data)'),source.indexOf('    if (eventName === "updater"'));
 const ids={
  home:'019d3ea4-85bd-7389-904d-8f7c85841134',
  dark:'019d3ea4-85bd-7389-904d-908ba9194aa0',
  soyuz:'019da731-2db5-7d76-9447-1ea3b9b78001',
  usol:'019e4065-6ae8-760d-8724-58ab4f2cf7d7'
 };
 const sent=[],browser={
  __cor3CurrentMarketFetch:ids.usol,
  __cor3HomeMarketCache:{jobs:[]},
  __cor3UsolMarketCache:{jobs:[]},
  postMessage(event){sent.push(structuredClone(event));}
 };
 const c=vm.createContext({window:browser,location:{origin:'https://cor3.gg'},Date,
  HOME_MARKET_ID:ids.home,DARK_MARKET_ID:ids.dark,SOYUZ_MARKET_ID:ids.soyuz,USOL_MARKET_ID:ids.usol});
 vm.runInContext(isolated+'let marketJobsReadSerial=0; function publish(eventName,payload,socket){'+marketRules+'}',c);
 const first={},second={};
 const request=(socket,id)=>c.noteMarketReadRequest(socket,'42'+JSON.stringify(['event',{event:{name:'market',action:'get.jobs'},data:{marketId:id}}]));
 request(first,ids.home);
 assert.equal(c.matchMarketReadReply(second,'get.jobs',{}),null);
 c.publish('market',{event:{action:'get.jobs'},data:{jobs:[{id:'synthetic-home'}]}},first);
 assert.equal(sent.at(-1).marketType,'home');
 assert.equal(sent.at(-1).jobsReadId,sent.at(-2).market.relayJobsReadId);
 assert.equal(sent.at(-2).jobsReadId,sent.at(-1).jobsReadId);
 assert.equal(sent.at(-2).hasRecentJobs,false);
 assert.equal(browser.__cor3HomeMarketCache.jobs[0].id,'synthetic-home');
 assert.equal(browser.__cor3UsolMarketCache.jobs.length,0);
 const current=browser.__cor3HomeMarketCache.relayJobsReadId;
 c.publish('market',{event:{action:'get.options'},data:{market:{id:ids.home,marketName:'CORE'}}},second);
 assert.equal(browser.__cor3HomeMarketCache.relayJobsReadId,current);
 assert.equal(sent.at(-1).jobsReadId,undefined);

 request(first,ids.home);
 c.publish('market',{event:{action:'get.jobs'},data:{jobs:[],recentJobs:[],nextJobsResetAt:'2026-12-09T00:00:00Z'}},first);
 assert.equal(sent.at(-2).hasRecentJobs,true);

 request(first,ids.home);
 request(first,ids.usol);
 assert.equal(c.matchMarketReadReply(first,'get.jobs',{}),null);
 assert.equal(c.matchMarketReadReply(first,'get.jobs',{}),null);
 assert.equal(c.matchMarketReadReply(first,'get.jobs',{marketId:ids.usol})?.marketId,ids.usol);
});

test('lots respect their own socket and stale or malformed lists do not alter market freshness',()=>{
 const source=src('content-early.js'),sent=[];
 const ids={home:'019d3ea4-85bd-7389-904d-908ba9194a99',dark:'019d3ea4-85bd-7389-904d-908ba9194aa0',
   soyuz:'019da731-2db5-7d76-9447-1ea3b9b78001',usol:'019e4065-6ae8-760d-8724-58ab4f2cf7d7'};
 const fixtureWindow={__cor3CurrentMarketFetch:ids.usol, __cor3HomeMarketCache:{jobs:[{id:'existing'}]},
   __cor3UsolMarketCache:{},postMessage:event=>sent.push(event)};
 const ctx={window:fixtureWindow,location:{origin:'https://fixture.invalid'},HOME_MARKET_ID:ids.home,
   DARK_MARKET_ID:ids.dark,SOYUZ_MARKET_ID:ids.soyuz,USOL_MARKET_ID:ids.usol,Date};
 const rules=source.slice(source.indexOf('  const marketReadRequests'),source.indexOf('  function installWebSocketProxy('));
 const handler=source.slice(source.indexOf('    if (eventName === "market" && payload && payload.data) {'),source.indexOf('    if (eventName === "updater"'));
 vm.runInNewContext(rules+'let marketJobsReadSerial=0; function publish(eventName,payload,socket){'+handler+'}',ctx);
 const request=(socket,action,marketId)=>ctx.noteMarketReadRequest(socket,'42'+JSON.stringify(['event',{event:{name:'market',action},data:{marketId}}]));
 const socket={},other={};
 request(socket,'get.lots',ids.home);
 request(socket,'get.jobs',ids.usol);
 const lots={event:{action:'get.lots'},data:{lots:[{id:'lot'}]}};
 ctx.publish('market',lots,other);
 assert.equal(sent.length,0);
 ctx.publish('market',lots,socket);
 assert.equal(fixtureWindow.__cor3HomeMarketCache.lots[0].id,'lot');
 assert.equal(fixtureWindow.__cor3UsolMarketCache.lots,undefined);

 const before=sent.length;
 request(socket,'get.jobs',ids.home);
 for(const data of [{marketId:ids.home},{marketId:ids.home,jobs:{}},{marketId:ids.home,jobs:[],recentJobs:{}}])
  ctx.publish('market',{event:{action:'get.jobs'},data},socket);
 ctx.publish('market',{event:{action:'get.jobs'},data:{marketId:ids.home,jobs:[]},error:{message:'fixture'}},socket);
 assert.equal(sent.length,before);
 assert.equal(fixtureWindow.__cor3HomeMarketCache.jobs[0].id,'existing');
 ctx.publish('market',{event:{action:'get.jobs'},data:{marketId:ids.home,jobs:[]}},socket);
 assert.equal(sent.at(-1).type,'COR3_MARKET_FETCH_COMPLETE');
 assert.equal(fixtureWindow.__cor3HomeMarketCache.jobs.length,0);
});


test('MessagePack market traffic retains request identity through the actual send and proxy paths exactly once',()=>{
 const source=src('content-early.js');
 const ids={home:'synthetic-home',dark:'synthetic-dark',soyuz:'synthetic-soyuz',usol:'synthetic-usol'};
 class Socket {
  static OPEN=1;
  readyState=1;
  sent=[];
  send(packet){this.sent.push(packet);}
  addEventListener(){}
 }
 let active;
 const c=vm.createContext({OrigWebSocket:Socket,Date,ArrayBuffer,Uint8Array,DataView,Blob,
  HOME_MARKET_ID:ids.home,DARK_MARKET_ID:ids.dark,SOYUZ_MARKET_ID:ids.soyuz,USOL_MARKET_ID:ids.usol,
  trackedSockets:[],socketLastActivity:new Map(),getActiveSocket:()=>active,setActiveSocket:s=>active=s,
  Cor3MasterCore:{isReadOnlyPacket:()=>true},getMarketRefreshAbortId:()=>0,
  __cor3MasterGate:{snapshot:()=>({generation:1}),permitsPacket:()=>true},
  postMessage(){},location:{origin:'https://cor3.gg'},wsSendLastTime:0,console:{log(){}}});
 c.window=c;
 c.self=c;
 vm.runInContext(src('notepack.min.js'),c);
 vm.runInContext(src('msgpack-codec.js'),c);
 const wraps=source.slice(source.indexOf('  function decodeBinaryMsg('),source.indexOf('  // src/content-early/ws-send.js'));
 const sends=source.slice(source.indexOf('  function packetStamp('),source.indexOf('  function wsSendFlush('));
 vm.runInContext(wraps+sends,c);
 c.installWebSocketProxy(()=>{});
 active=new c.window.WebSocket('wss://example.cor3.gg/socket');
 assert.equal(c.__cor3MsgpackCodec.isReady(),true);
 const packet=id=>'42'+JSON.stringify(['event',{event:{name:'market',action:'get.jobs'},data:{marketId:id}}]);

 assert.equal(c.wsSendRaw(packet(ids.home)),true);
 assert.equal(typeof active.sent[0],'object');
 assert.equal(c.matchMarketReadReply(active,'get.jobs',{})?.marketId,ids.home);
 assert.equal(c.matchMarketReadReply(active,'get.jobs',{}),null);

 active.send(c.__cor3MsgpackCodec.stringToPacketBuffer(packet(ids.dark)));
 assert.equal(c.matchMarketReadReply(active,'get.jobs',{})?.marketId,ids.dark);
 assert.equal(c.matchMarketReadReply(active,'get.jobs',{}),null);

 const send=active.send;
 active.send=()=>{throw Error('not sent');};
 assert.equal(c.wsSendRaw(packet(ids.usol)),false);
 assert.equal(c.matchMarketReadReply(active,'get.jobs',{}),null);
 active.send=send;
});

test('startup roster reads complete without issuing per-mercenary quotes',()=>{
 const f=fixture(),result=[];
 f.runtime.mercenaries({...merc,rosterOnly:true},r=>result.push(r));
 f.emit({type:'MERC',data:{mercenaries:[{id:'one'}]}});
 f.advance(500);
 f.emit({type:'CONFIG',data:{locations:[]}});
 assert.equal(result[0].status,'ok');
 assert.equal(f.configured.length,0);
 assert.equal(f.runtime.active(),0);
 assert.equal(f.listeners.size,0);
 assert.equal(f.timers.size,0);
});
test('a quote queued for transport releases only when it was definitely not sent',()=>{
 const f=transportFixture(),reason=[];
 f.c.wsSendLastTime=10000;
 f.c.wsSend('quote',()=>reason.push('unsent'),()=>reason.push('unknown'));
 f.advance(6000);f.c.wsSendFlush();
 assert.deepEqual(reason,['unsent']);assert.equal(f.sent.length,0);
 f.ws.send=()=>{throw Error('send outcome unknown');};
 f.c.wsSend('quote',()=>reason.push('wrong'),()=>reason.push('unknown'));
 assert.deepEqual(reason,['unsent','unknown']);
});
test('a quote still awaiting acknowledgement cannot be completed by a roster read',()=>{
 const f=fixture(),quote=[],roster=[];
 f.runtime.mercenaries(merc,r=>quote.push(r));
 f.emit({type:'MERC',data:{mercenaries:[{id:'one'}]}});
 f.advance(500);f.emit({type:'CONFIG',data:{locations:[]}});
 f.advance(5000);
 f.runtime.mercenaries({...merc,rosterOnly:true},r=>roster.push(r));
 f.emit({type:'MERC',data:{mercenaries:[{id:'one'}]}});
 f.advance(500);f.emit({type:'CONFIG',data:{locations:[]}});
 assert.equal(quote.length,0);assert.equal(roster[0].status,'ok');
 assert.equal(f.configured.length,1);
 f.emit({type:'COR3_WS_MERC_CONFIGURE',mercenaryId:'one'});f.advance(200);
 assert.equal(quote[0].status,'ok');
});

test('empty USOL rosters retain their market and an ambiguous empty reply is ignored',()=>{
 const main=src('content-early.js'),events=[],w={postMessage:x=>events.push(x),__cor3UsolMercFetchInProgress:true};
 const start=main.indexOf('    if (eventName === "expeditions" && payload && payload.event && payload.event.action === "get.mercenaries")');
 const end=main.indexOf('    if (eventName === "expeditions" && payload && payload.event && payload.event.action === "get.config")',start);
 const ctx={window:w,USOL_MARKET_ID:'usol'};
 vm.runInNewContext('function roster(eventName,payload){'+main.slice(start,end)+'}',ctx);
 const reply={event:{action:'get.mercenaries'},data:{mercenaries:[]}};
 ctx.roster('expeditions',reply);assert.equal(events.at(-1).type,'COR3_WS_USOL_MERCENARIES');
 w.__cor3CoreMercFetchInProgress=true;ctx.roster('expeditions',reply);assert.equal(events.length,1);
 ctx.roster('expeditions',{...reply,marketId:'home'});assert.equal(events.at(-1).type,'COR3_WS_MERCENARIES');
});

test('backward clock correction drops the old packet and admits a fresh read', () => {
 const f = transportFixture();
 f.c.wsSendLastTime = 10000;
 f.c.wsSend('mutation');
 f.advance(-5000);
 f.c.wsSend('read');
 f.c.wsSendFlush();
 assert.deepEqual(f.sent, []);
 assert.equal(f.warnings.at(-1).code, 'PACKET_EXPIRED');
 f.advance(200);
 f.c.wsSendFlush();
 assert.deepEqual(f.sent, ['read']);
});

test('expedition decision inputs retain explicit zero and accept current and legacy modifier shapes', () => {
 const script = src('content.js');
 const c = vm.createContext({});
 vm.runInContext(script.slice(script.indexOf('  function optionLoot('), script.indexOf('  // src/content/auto-choose.js')), c);
 const a = {id:'a', lootDelta:5, risk:17, riskDelta:2};
 const b = {id:'b', effect:{lootDelta:3,riskDelta:-1}};
 assert.equal(c.decisionRisk([a,b]), 15);
 assert.equal(c.decisionRisk([a,b], undefined, 0), 0);
 assert.equal(c.optionRisk({...a,riskModifier:0}), 0);
 assert.equal(c.optionLoot({...a,lootModifier:null}), 5);
 assert.equal(c.pickBestOption([b,a],true).id, 'a');
 assert.equal(c.pickBestOption([a,b],false).id, 'b');
});

test('a malformed optional elite roster ends the read and releases every waiter',()=>{
 const f=fixture(),results=[];
 f.runtime.mercenaries(merc,result=>results.push(result));
 f.runtime.mercenaries(merc,result=>results.push(result));
 f.emit({type:'MERC',data:{mercenaries:[{id:'fixture'}],eliteSlots:{unexpected:[]}}});
 f.advance(500);
 assert.doesNotThrow(()=>f.emit({type:'CONFIG',data:{locations:[]}}));
 assert.deepEqual(results.map(r=>[r.status,r.code]),[['partial','MERC_DATA_INVALID'],['partial','MERC_DATA_INVALID']]);
 assert.equal(f.runtime.active(),0);
 assert.equal(f.listeners.size,0);
 assert.equal(f.timers.size,0);
 assert.equal(f.configured.length,0);
});

test('passive and incomplete notices cannot verify a newer market read',()=>{
 const f=fixture(),results=[];
 f.runtime.market(home,result=>results.push(result));
 const old=f.marketObservers.at(-1);
 f.advance(15000);
 assert.equal(results[0].status,'partial');
 f.runtime.market(home,result=>results.push(result));
 const current=f.marketObservers.at(-1);
 assert.equal(old.valid(),false);
 assert.equal(current.valid(),true);
 f.emit({type:'COR3_MARKET_FETCH_COMPLETE',marketType:'home',marketId:'home',jobsReadId:21});
 old.confirm(21);
 current.confirm(0);
 assert.equal(results.length,1);
 current.confirm(22);
 assert.equal(results.length,2);
 assert.equal(results[1].jobsReadId,22);
});

test('expired, competing and order-reversed market requests cannot refresh the wrong cache',()=>{
 const source=src('content-early.js');
 const ids={home:'HOME',dark:'DARK',soyuz:'SOYUZ',usol:'USOL'};
 let time=0;
 const ctx=vm.createContext({performance:{now:()=>time},HOME_MARKET_ID:ids.home,DARK_MARKET_ID:ids.dark,
  SOYUZ_MARKET_ID:ids.soyuz,USOL_MARKET_ID:ids.usol});
 vm.runInContext(source.slice(source.indexOf('  const marketReadRequests'),source.indexOf('  function installWebSocketProxy(')),ctx);
 const request=(socket,action,marketId)=>ctx.noteMarketReadRequest(socket,'42'+JSON.stringify(['event',{event:{name:'market',action},data:{marketId}}]));
 const current={},older={},reconnected={};
 request(current,'get.jobs',ids.home);
 time=46000;
 request(current,'get.jobs',ids.usol);
 assert.equal(ctx.matchMarketReadReply(current,'get.jobs',{}),null);
 assert.equal(ctx.matchMarketReadReply(current,'get.jobs',{marketId:ids.usol})?.marketId,ids.usol);
 assert.equal(ctx.matchMarketReadReply(current,'get.jobs',{marketId:ids.home}),null);
 assert.equal(ctx.matchMarketReadReply(reconnected,'get.jobs',{marketId:ids.home}),null);
 request(current,'get.lots',ids.home);
 request(current,'get.lots',ids.home);
 assert.equal(ctx.matchMarketReadReply(current,'get.lots',{marketId:ids.home}),null);
 assert.equal(ctx.matchMarketReadReply(current,'get.lots',{marketId:ids.home}),null);
 request(older,'get.jobs',ids.home);
 request(current,'get.jobs',ids.home);
 assert.equal(ctx.acceptMarketRead(ctx.matchMarketReadReply(current,'get.jobs',{}),'get.jobs'),true);
 assert.equal(ctx.acceptMarketRead(ctx.matchMarketReadReply(older,'get.jobs',{}),'get.jobs'),false);
});

test('cancelled or partial market attempts release busy UI without advancing the last successful refresh',()=>{
 const source=src('content.js'),writes=[],busy=[];
 const ctx={location:{origin:'https://fixture.invalid'},setMarketRefreshInProgress:value=>busy.push(value),
   Cor3CenterStore:{set:record=>writes.push(record)},Date:{now:()=>12345}};
 const start=source.indexOf('      if (event.origin === location.origin && event.data?.type === "COR3_ALL_MARKETS_REFRESHED"');
 const end=source.indexOf('      if (event.data && event.data.type === "COR3_TOKEN_EXPIRED")',start);
 assert.ok(start>=0&&end>start);
 vm.runInNewContext('function receive(event){'+source.slice(start,end)+'}',ctx);
 for(const [origin,status] of [['https://elsewhere.invalid','ok'],['https://fixture.invalid','unknown'],['https://fixture.invalid','partial'],['https://fixture.invalid','cancelled']]){
  ctx.receive({origin,data:{type:'COR3_ALL_MARKETS_REFRESHED',status}});
 }
 assert.deepEqual(busy,[false,false]);assert.equal(writes.length,0);
 ctx.receive({origin:'https://fixture.invalid',data:{type:'COR3_ALL_MARKETS_REFRESHED',status:'ok'}});
 assert.equal(writes[0]._allMarketsRefreshed,12345);
});

test('malformed expedition config settles each waiting roster reader with a partial result',()=>{
 for(const [data,pickConfig] of [[{locations:'bad'},()=>assert.fail('malformed array')],[{locations:[null]},()=>{throw Error('bad location')}]]){
  const f=fixture({pickConfig}),results=[];
  f.runtime.mercenaries({...merc,rosterOnly:true},r=>results.push(r));
  f.runtime.mercenaries({...merc,rosterOnly:true},r=>results.push(r));
  f.emit({type:'MERC',data:{mercenaries:[]}});
  f.advance(500);
  f.emit({type:'CONFIG',data});
  assert.deepEqual(results.map(r=>r.code),['CONFIG_READ_FAILED','CONFIG_READ_FAILED']);
  assert.equal(f.runtime.active(),0);
  assert.equal(f.timers.size,0);
 }
});
test('a failed cleanup cannot retain an active read or consume a later callback through its old listener',()=>{
 const f=fixture({failUnlisten:true}),results=[];
 f.runtime.droneOptions(r=>results.push(r));
 f.runtime.droneOptions(r=>results.push(r));
 f.emit({type:'COR3_WS_DRONE_OPTIONS',action:'get.options'});
 assert.deepEqual(results.map(r=>r.status),['ok','ok']);
 assert.equal(f.runtime.active(),0);
 assert.equal(f.timers.size,0);
 f.runtime.droneOptions(r=>results.push(r));
 f.advance(15000);
 assert.deepEqual(results.map(r=>r.code),[undefined,undefined,'DRONE_OPTIONS_TIMEOUT']);
});
test('the actual default-location selector tolerates missing rows and retains named precedence',()=>{
 const content=src('content-early.js'),window={};
 vm.runInNewContext(content.slice(content.indexOf('  var DEFAULT_LOCATION_NAMES ='),content.indexOf('  window.__cor3WebVersion = null;')), {window});
 const fallback={id:'valid',name:'Custom'},preferred={id:'sky',name:'Skylift Remains'};
 assert.equal(window.__cor3PickDefaultLocation([null,{},fallback]),fallback);
 assert.equal(window.__cor3PickDefaultLocation([null,fallback,preferred]),preferred);
 assert.equal(window.__cor3PickDefaultLocation([null,'invalid',{}]),null);
 assert.equal(window.__cor3PickDefaultLocation({length:2}),null);
});

test('a lost market read cannot poison a later quiet cycle or misroute an old list',()=>{
 const source=src('content-early.js'),socket={};let now=0;
 const ctx=vm.createContext({performance:{now:()=>now},HOME_MARKET_ID:'home',DARK_MARKET_ID:'dark',
  SOYUZ_MARKET_ID:'soyuz',USOL_MARKET_ID:'usol',window:{__cor3HomeMarketCache:{recentJobs:[{id:'previous'}]}}});
 vm.runInContext(source.slice(source.indexOf('  const marketReadRequests'),source.indexOf('  function installWebSocketProxy(')),ctx);
 const read=marketId=>ctx.noteMarketReadRequest(socket,'42'+JSON.stringify(['event',{event:{name:'market',action:'get.jobs'},data:{marketId}}]));
 read('home');now=46000;read('dark');
 assert.equal(ctx.matchMarketReadReply(socket,'get.jobs',{jobs:[]}),null);
 now=140000;read('soyuz');
 assert.equal(ctx.matchMarketReadReply(socket,'get.jobs',{jobs:[{id:'previous'}]}),null);
 assert.equal(ctx.matchMarketReadReply(socket,'get.jobs',{jobs:[{id:'new'}]}).marketId,'soyuz');
});

test('lost first jobs reply permits only the exact admitted detail, never a cache receipt for overlapping requests',()=>{
 const source=src('content-early.js'),socket={},sent=[];
 const ctx=vm.createContext({performance:{now:()=>100},HOME_MARKET_ID:'home',DARK_MARKET_ID:'dark',
  SOYUZ_MARKET_ID:'soyuz',USOL_MARKET_ID:'usol',location:{origin:'https://fixture.invalid'},window:{postMessage:m=>sent.push(m)}});
 const rules=source.slice(source.indexOf('  const marketReadRequests'),source.indexOf('  function installWebSocketProxy('));
 const handler=source.slice(source.indexOf('    if (eventName === "market" && payload && payload.data) {'),source.indexOf('    if (eventName === "updater"'));
 vm.runInContext(rules+'let marketJobsReadSerial=0; function publish(eventName,payload,socket){'+handler+'}',ctx);
 let valid=true;
 for(const readAt of [10,80])ctx.noteMarketReadRequest(socket,'42'+JSON.stringify(['event',{event:{name:'market',action:'get.jobs'},data:{marketId:'soyuz'}}]),{detailId:'one',readAt,valid:()=>valid});
 const row={id:'one',status:'TAKEN'},data={jobs:[],recentJobs:[row]};
 assert.equal(ctx.pendingJobDetail({},data),null);
 assert.equal(ctx.pendingJobDetail(socket,{...data,marketId:'dark'}),null);
 assert.equal(ctx.pendingJobDetail(socket,{...data,jobs:[row]}),null);
 assert.equal(ctx.pendingJobDetail(socket,{...data,recentJobs:[row,row]}),null);
 valid=false;assert.equal(ctx.pendingJobDetail(socket,data),null);valid=true;
 ctx.publish('market',{event:{action:'get.jobs'},data},socket);
 assert.equal(sent.length,1);assert.equal(sent[0].type,'COR3_AUTOJOB_ACCEPTED_ROW');
 assert.equal(sent[0].readAt,80);assert.equal(sent[0].row,row);
 assert.equal(ctx.window.__cor3SoyuzMarketCache,undefined);
});

test('a missing in-game route receipt uses one matched read-only proof, never a second route change',()=>{
 const f=fixture(),r=[];f.runtime.market(remote,x=>r.push(x));f.advance(16001);
 assert.deepEqual(f.packets.map(p=>p.event.action),['set.endpoint','get.map']);
 const check=f.packets.at(-1).requestId;
 for(const [endpointProbe,id] of [[undefined,remote.serverId],['old',remote.serverId],[check,'other']]){
   f.emit({type:'COR3_WS_MAP_DATA',endpointProbe,servers:[{id,isEndpoint:true}]});
 }
 assert.equal(f.packets.length,2);
 f.emit({type:'COR3_WS_MAP_DATA',endpointProbe:check,servers:[{id:remote.serverId,isEndpoint:true}]});
 assert.equal(f.packets.at(-1).event.action,'get.jobs');
 f.marketObservers.at(-1).confirm(31);
 f.advance(45000);
 assert.deepEqual(r.map(x=>x.status),['ok']);
 assert.equal(f.runtime.active(),0);
});
test('a silent endpoint expires and its anonymous late acknowledgement cannot advance another read',()=>{
 const f=fixture(),r=[];f.runtime.market(remote,x=>r.push(x));f.advance(30001);
 assert.equal(r[0].code,'ENDPOINT_UNCONFIRMED');assert.equal(r[0].status,'cancelled');
 assert.equal(f.runtime.active(),0);assert.equal(f.listeners.size,0);
 f.runtime.market(remote,x=>r.push(x));f.emit({type:'COR3_WS_ENDPOINT_RESULT',success:true});
 assert.equal(f.packets.at(-1).event.action,'set.endpoint');
 f.emit({type:'COR3_WS_ENDPOINT_RESULT',success:true,serverId:remote.serverId});
 assert.equal(f.packets.at(-1).event.action,'get.jobs');
});

const routeMap=(id=remote.serverId)=>Array.from({length:47},(_,i)=>({id:i?'node-'+i:id,isEndpoint:i===0}));
function routeWire(){
 const source=src('content-early.js'),socket={},posted=[];
 let time=0,serial=0;
 const f=fixture({send:(packet,fail,unknown,observer,check,done)=>{
  if(check&&!check(socket))return false;
  ctx.noteMarketReadRequest(socket,packet,observer);done?.();return true;
 }});
 const ctx=vm.createContext({getActiveSocket:()=>socket,performance:{now:()=>time},location:{origin:'https://example.test'},
  window:{postMessage:msg=>{posted.push(msg);f.emit(msg);}},USOL_MARKET_ID:remote.marketId,HOME_MARKET_ID:'home',SOYUZ_MARKET_ID:'soyuz',DARK_MARKET_ID:'dark'});
 vm.runInContext(src('read-runtime.js'),ctx);
 vm.runInContext(source.slice(source.indexOf('  const marketReadRequests'),source.indexOf('  function installWebSocketProxy('))+
  'function publish(payload,socket){ const eventName="network-map";'+
  source.slice(source.indexOf('    if (eventName === "network-map" && payload && payload.event)'),source.indexOf('    if (eventName === "sai" && payload && payload.event)'))+'}',ctx);
 return {...f,posted,advance:ms=>{time+=ms;f.advance(ms);},
  external:action=>ctx.noteMarketReadRequest(socket,'42'+JSON.stringify(['event',{event:{name:'network-map',action},data:{}}])),
  reply:(action,data={},requestId='b0065500-5501-4123-8898-'+String(++serial).padStart(12,'0'),from=socket)=>ctx.publish({event:{action},data,requestId},from)};
}
test('replayed map and endpoint UUIDs cannot authorize a later request or consume its live response',()=>{
 for(const action of ['set.endpoint','get.map']){
  const f=routeWire(),id='12345678-1111-4222-8111-0123456789ab';
  f.external(action);f.reply(action,{servers:routeMap()},id);
  f.external('set.endpoint');f.reply('set.endpoint',{servers:routeMap('other')});
  f.runtime.market(remote);if(action==='get.map')f.advance(16001);
  f.reply(action,{servers:routeMap()},id.toUpperCase());
  assert.equal(f.packets.some(p=>p.event.action==='get.jobs'),false,action);
  f.reply(action,{servers:routeMap()});
  assert.equal(f.packets.at(-1).event.action,'get.jobs',action);
  f.marketObservers.at(-1).confirm(11);
  assert.equal(f.runtime.active(),0);
 }
});
test('Chrome map-shaped endpoint receipts still finish after an earlier route timeout, including subsequent jobs reads',()=>{
 const f=routeWire(),results=[];
 f.runtime.market(remote,r=>results.push(r));f.advance(30001);
 f.runtime.market(remote,r=>results.push(r));
 const valid=routeMap();
 for(const data of [{},{servers:[]},{servers:routeMap('elsewhere')},{servers:[...valid,{id:'another',isEndpoint:true}]},
  {serverId:remote.serverId,servers:routeMap('elsewhere')},{serverId:remote.serverId,servers:[]},{servers:[null]},{servers:null}]){
  f.reply('set.endpoint',data);
 }
 f.reply('set.endpoint',{servers:valid},undefined,{});
 assert.equal(f.packets.length,3);
 f.reply('set.endpoint',{servers:valid});
 assert.equal(f.posted.at(-1).serverId,remote.serverId);
 assert.deepEqual(f.packets.slice(3).map(p=>p.event.action),['get.options','get.lots','get.jobs']);
 f.marketObservers.at(-1).confirm(13);f.advance(40000);
 assert.deepEqual(results.map(r=>r.code||r.status),['ENDPOINT_UNCONFIRMED','ok']);
 assert.equal(f.runtime.active(),0);
});
test('an endpoint snapshot naming a different node is never an anonymous success, even on a clean page',()=>{
 const f=fixture();f.runtime.market(remote);
 for(const data of [{servers:[]},{servers:routeMap('other')},{servers:routeMap(),serverId:'other'}])
  f.emit({type:'COR3_WS_ENDPOINT_RESULT',success:true,data});
 assert.equal(f.packets.length,1);
 f.emit({type:'COR3_WS_ENDPOINT_RESULT',success:true,data:{servers:routeMap()}});
 assert.equal(f.packets.at(-1).event.action,'get.jobs');
});
test('a single on-wire map probe can use a server-assigned UUID, only for the same socket and route',()=>{
 const f=routeWire();f.runtime.market(remote);
 f.reply('get.map',{servers:routeMap()});f.advance(16001);
 f.reply('get.map',{servers:routeMap()},undefined,{});
 assert.equal(f.packets.length,2);
 f.reply('get.map',{servers:routeMap()});
 assert.deepEqual(f.packets.map(p=>p.event.action),['set.endpoint','get.map','get.options','get.lots','get.jobs']);
 f.reply('get.map',{servers:routeMap()});
 assert.equal(f.posted.at(-1).endpointProbe,null);
 f.marketObservers.at(-1).confirm(14);
 assert.equal(f.runtime.active(),0);
});
test('a missing map receipt cannot permanently quarantine the next live probe',()=>{
 for(const mode of ['uuid','echo']){
  const f=routeWire();
  f.runtime.market(remote);f.advance(16001);f.advance(14000);
  f.runtime.market(remote);
  if(mode==='echo')f.external('get.map');
  f.advance(16001);const id=f.packets.at(-1).requestId;
  f.reply('get.map',{servers:routeMap()},mode==='echo'?id:undefined);
  assert.equal(f.packets.at(-1).event.action,'get.jobs');
  f.marketObservers.at(-1).confirm(52);assert.equal(f.runtime.active(),0);
 }
});
test('overlap, route changes, stale proof and wrong endpoints never grant the read-only fallback',()=>{
 for(const scenario of ['earlier','later','switch','stale','wrong','cancel','expired']){
  const f=routeWire();f.runtime.market(remote);
  if(scenario==='earlier')f.external('get.map');
  f.advance(16001);
  if(scenario==='later')f.external('get.map');
  if(scenario==='switch')f.external('set.endpoint');
  if(scenario==='cancel')f.revoke();
  if(scenario==='expired')f.advance(15000);
  f.reply('get.map',{servers:routeMap(scenario==='wrong'?'other':undefined)},scenario==='stale'?'relay-route-99':undefined);
  f.reply('get.map',{servers:routeMap()});
  assert.equal(f.packets.length,2,scenario);
 }
});
test('known network links update the map and its summary together without an out-of-scope clock',()=>{
 const s=src('content.js'),saved=[];
 const ctx=vm.createContext({location:{origin:'test'},Cor3CenterStore:{set:x=>saved.push(x)},Date:{now:()=>12345}});
 const start=s.indexOf('      if (event.origin===location.origin && event.data?.type === "COR3_WS_MAP_DATA")');
 vm.runInContext('function store(event){'+s.slice(start,s.indexOf('      if (event.data && event.data.type === "COR3_DEV_TC_REACH_PROGRESS")',start))+'}',ctx);
 const data={type:'COR3_WS_MAP_DATA',servers:routeMap(),connections:[{isHidden:true},{}],linksKnown:true};
 ctx.store({origin:'foreign',data});ctx.store({origin:'test',data});
 assert.equal(saved.length,1);
 assert.deepEqual({...saved[0].networkMapSummaryV1},{servers:47,links:2,hidden:1,at:12345});
 assert.equal(saved[0].networkMapUpdatedAt,12345);
 ctx.store({origin:'test',data:{...data,linksKnown:false}});
 assert.equal(saved[1].networkMapSummaryV1,null);
});
