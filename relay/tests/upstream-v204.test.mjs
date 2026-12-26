import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import{readFileSync}from'node:fs';
const src=n=>readFileSync(new URL('../extension/'+n,import.meta.url),'utf8');
function algorithms(){const c=vm.createContext({});vm.runInContext(src('loadout-algorithms.js'),c);return c.Cor3LoadoutAlgorithms;}
test('decrypt-related conditions win over upload/download wrappers and plaintext targets',()=>{const a=algorithms(),job={conditions:[{type:'DownloadFile',fileExtension:'.bin'},{type:'UploadFile',fileExtension:'.dat'},{type:'DecryptDownloadedFile',details:{fileExtension:'.enc',files:[{name:'file.eb52x',extension:'.bin'}]}}]};assert.equal(a.fileType(job),'.eb52x');assert.equal(a.decryptionType(job,'file.bin'),'.eb52x');assert.equal(a.decryptionType(job,'file.eb54x'),'.eb54x');});
test('generic-only containers stay unknown until concrete downloaded format arrives',()=>{const a=algorithms(),job={conditions:[{type:'DecryptFile',details:{fileExtension:'.enc'}}]};assert.equal(a.isGenericEncryptedFileType(a.fileType(job)),true);assert.equal(a.decryptionType(job,'payload.12vvsh'),'.12vvsh');assert.equal(a.fileType({conditions:[{type:'UploadFile',fileExtension:'.dat'}]}),null);});
test('legacy untyped conditions and observed encrypted file types remain compatible',()=>{const a=algorithms();assert.equal(a.fileType({conditions:{items:[{fileExtension:'ab52p'}]}}),'.ab52p');assert.equal(a.decryptionType({fileType:'.eb52x',conditions:[{type:'DecryptFile',details:{files:[{name:'final.dat'}]}}]}),'.eb52x');});
function costContext(){const c=vm.createContext({});vm.runInContext(src('expedition-cost.js'),c);vm.runInContext(src('expedition-priority.js'),c);return c;}
test('explicit nested totals beat root initial hire fees; numeric zero is valid',()=>{const cost=costContext().Cor3ExpeditionCost;assert.deepEqual(JSON.parse(JSON.stringify(cost.totalCostInfo({cost:3000,selection:{totalCost:'5179'}}))),{total:5179,explicit:true});assert.equal(cost.totalCostInfo({total_cost:0}).total,0);assert.equal(cost.withinLimit({price:3000},4000),false);assert.equal(cost.withinLimit({totalPrice:5179},5000),false);assert.equal(cost.withinLimit({totalPrice:5179},6000),true);});
test('cyclic, malformed and negative costs cannot grant a valid budget',()=>{const cost=costContext().Cor3ExpeditionCost,x={totalCost:-1};x.self=x;assert.equal(cost.withinLimit(x,10000),false);for(const raw of ['',null,true,'not-a-number',Infinity])assert.equal(cost.withinLimit({totalCost:raw},10000),false);});
test('mercenary ranking and limit both use configured totals',()=>{const c=costContext(),mercs=[{id:'low-fee',status:'AVAILABLE'},{id:'real-cheap',status:'AVAILABLE'}],quotes={'low-fee':{cost:100,selection:{totalCost:6000}},'real-cheap':{cost:200,selection:{totalCost:4000}}};assert.equal(c.Cor3ExpeditionPriority.selectMercenary(mercs,quotes,{autoChooseMerc:true,applyMercCostLimiter:true,maxMercCost:5000}).id,'real-cheap');assert.equal(c.Cor3ExpeditionPriority.selectMercenary(mercs,quotes,{autoChooseMerc:true}).id,'real-cheap');});
function launchFixture(queueLaunch=false){let permitted=true,generation=1,seq=0,quoteClock=1000;const timers=new Map(),listeners=new Set(),sent=[],messages=[],queued=[];const w={__cor3MasterGate:{snapshot:()=>({generation})},__cor3PendingMercConfigures:[],addEventListener:(_n,fn)=>listeners.add(fn),removeEventListener:(_n,fn)=>listeners.delete(fn),postMessage:m=>messages.push(m)};
 const wsSend=(msg,onNotSent,_onUnconfirmed,_observer,beforeSend)=>{
  const packet=JSON.parse(msg.slice(2))[1];
  function send(){if(beforeSend&&!beforeSend()){onNotSent?.();return false;}sent.push(packet);return true;}
  if(queueLaunch&&packet.event.action==='launch'){queued.push(send);return true;}
  return send();
 };
 const c=vm.createContext({window:w,location:{origin:'https://cor3.gg'},console:{log(){}},cor3AutomationAllowed:()=>permitted,USOL_MARKET_ID:'usol',USOL_SERVER_ID:'usol-server',humanDelay:()=>0,wsSend,Date:{now:()=>quoteClock},setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id)});vm.runInContext(src('expedition-cost.js'),c);w.Cor3ExpeditionCost=c.Cor3ExpeditionCost;const body=src('content-early.js'),a=body.indexOf('  var expeditionLaunchPending=false'),b=body.indexOf('  window.__cor3OpenContainer',a);assert.ok(a>0&&b>a);vm.runInContext(body.slice(a,b),c);
 const config={mercenaryId:'merc',marketId:'home',locationConfigId:'loc',zoneConfigId:'zone',goalId:'goal',hasInsurance:true,maxTotalCost:5000};
 const emit=data=>{for(const fn of [...listeners])fn({source:w,origin:'https://cor3.gg',data});};
 const reply=(cost={},extra={},deliveryWait=0)=>{const pending=w.__cor3PendingMercConfigures.shift();if(pending)pending.receivedAt=quoteClock;quoteClock+=deliveryWait;emit({type:'COR3_WS_MERC_CONFIGURE',mercenaryId:pending?.mercenaryId,launchTicket:pending?.launchTicket,data:cost,...extra});};
 const fire=ms=>{for(const[id,t]of [...timers])if(t.ms===ms){timers.delete(id);t.fn();}};
 return {w,c,config,sent,messages,timers,queued,emit,reply,fire,advanceQuoteClock:ms=>quoteClock+=ms,stop:()=>{permitted=false;generation++;}};
}
test('production expedition launch waits for the exact configure reply and checks final total',()=>{const f=launchFixture();f.w.__cor3LaunchExpedition(f.config);assert.deepEqual(f.sent.map(x=>x.event.action),['configure']);assert.equal(f.sent[0].data.maxTotalCost,undefined);f.emit({type:'COR3_WS_MERC_CONFIGURE',mercenaryId:'merc',launchTicket:'other',data:{totalCost:1}});f.fire(500);assert.equal(f.sent.length,1);f.reply({cost:1000,selection:{totalCost:4900}});f.fire(500);assert.deepEqual(f.sent.map(x=>x.event.action),['configure','launch']);});
test('over-limit, estimated-only and rejected configurations never launch',()=>{for(const mode of ['over','estimated','error']){const f=launchFixture();f.w.__cor3LaunchExpedition(f.config);f.reply(mode==='over'?{totalCost:5001}:{cost:100},mode==='error'?{error:{message:'rejected'}}:{});f.fire(500);assert.equal(f.sent.length,1,mode);assert.match(f.messages.at(-1).error,/EXPEDITION_/);}});
test('unknown configure timeout cannot dispatch later or duplicate a launch',()=>{const f=launchFixture();f.w.__cor3LaunchExpedition(f.config);f.fire(10000);f.reply({totalCost:10});f.fire(500);assert.equal(f.sent.length,1);assert.match(f.messages.at(-1).error,/UNCONFIRMED/);f.w.__cor3LaunchExpedition(f.config);assert.equal(f.sent.length,2);});
test('generation revocation between configuration and launch prevents spending',()=>{const f=launchFixture();f.w.__cor3LaunchExpedition(f.config);f.reply({totalCost:100});f.stop();f.fire(500);assert.equal(f.sent.length,1);});
test('unconfirmed remote endpoint never falls through to configure or launch',()=>{const f=launchFixture();f.w.__cor3LaunchExpedition({...f.config,marketId:'usol'});assert.deepEqual(f.sent.map(x=>x.event.action),['set.endpoint']);f.fire(8000);assert.equal(f.sent.length,1);assert.match(f.messages.at(-1).error,/ENDPOINT_UNCONFIRMED/);});
test('smart dispatch checks the effective quote again at actual transport admission after a balance decrease',()=>{
 const f=launchFixture(true);
 f.c.noteMercBalance(15000);
 f.w.__cor3LaunchExpedition({...f.config,maxTotalCost:2800,minCreditsAfterLaunch:5000});
 assert.equal(f.sent[0].data.minCreditsAfterLaunch,undefined);
 f.reply({totalCost:2800,hasInsurance:true});f.fire(500);
 assert.equal(f.queued.length,1);assert.equal(f.sent.length,1);
 f.c.noteMercBalance(-100,true);
 assert.equal(f.queued[0](),false);assert.equal(f.sent.length,1);
 assert.equal(f.messages.at(-1).error,'EXPEDITION_TOTAL_OVER_LIMIT');
});
test('smart dispatch requires a current balance and rejects inconsistent quotes',()=>{
 for(const condition of ['healthy','unknown','insurance-mismatch']){
  const f=launchFixture();
  if(condition!=='unknown')f.c.noteMercBalance(15000);
  f.w.__cor3LaunchExpedition({...f.config,maxTotalCost:2800,minCreditsAfterLaunch:5000});
  f.reply({totalCost:2800,hasInsurance:condition!=='insurance-mismatch'});f.fire(500);
  assert.equal(f.sent.some(packet=>packet.event.action==='launch'),condition==='healthy');
  if(condition!=='healthy')assert.match(f.messages.at(-1).error,/UNCONFIRMED/);
 }
});

test('expired or clock-reversed final expedition quotes cannot pay after transport waits', () => {
 for (const age of [0, -1, 5001]) {
  const f=launchFixture(true);
  f.w.__cor3LaunchExpedition(f.config,'ready:1');
  f.reply({totalCost:2500});
  assert.equal(f.queued.length,1);
  f.advanceQuoteClock(age);
  assert.equal(f.queued[0](),age===0);
  assert.deepEqual(f.sent.map(packet=>packet.event.action),age===0?['configure','launch']:['configure']);
  if(age!==0)assert.deepEqual({...f.messages.at(-1)},{
   type:'COR3_WS_EXPEDITION_LAUNCH_ERROR',error:'EXPEDITION_QUOTE_EXPIRED',
   mercDispatchId:'ready:1',confirmedNotSent:true
  });
 }
});

test('automatic expedition launches do not depend on a page timer and reject quotes delayed in delivery', () => {
 for (const deliveryWait of [1000, 60000]) {
  const f=launchFixture();
  f.w.__cor3LaunchExpedition(f.config,'ready:1');
  f.reply({totalCost:2500},{},deliveryWait);
  assert.equal(f.timers.size,0);
  assert.deepEqual(f.sent.map(packet=>packet.event.action),deliveryWait===1000?['configure','launch']:['configure']);
  if(deliveryWait>1000)assert.equal(f.messages.at(-1).error,'EXPEDITION_QUOTE_EXPIRED');
 }
});

test('ordinary reserve uses the whole verified allowance and rechecks it at actual transport admission',()=>{
 for(const lateDecrease of [false,true]){
  const f=launchFixture(true);
  f.c.noteMercBalance(14000);
  f.w.__cor3LaunchExpedition({...f.config,minCreditsAfterLaunch:10000,reserveBudgetMode:'fixed'});
  assert.equal(f.sent[0].data.minCreditsAfterLaunch,undefined);
  assert.equal(f.sent[0].data.reserveBudgetMode,undefined);
  f.reply({totalCost:4000,hasInsurance:true});f.fire(500);
  assert.equal(f.queued.length,1);
  if(lateDecrease)f.c.noteMercBalance(-1,true);
  assert.equal(f.queued[0](),!lateDecrease);
  assert.deepEqual(f.sent.map(p=>p.event.action),lateDecrease?['configure']:['configure','launch']);
  if(lateDecrease)assert.equal(f.messages.at(-1).error,'EXPEDITION_TOTAL_OVER_LIMIT');
  else assert.deepEqual(f.sent[1].data,{mercenaryId:'merc',marketId:'home',locationConfigId:'loc',zoneConfigId:'zone',goalId:'goal',hasInsurance:true});
 }
});

test('ordinary reserve rejects unknown balance and exact quote mismatch without sending a launch',()=>{
 for(const reason of ['unknown balance','estimated total','different location']){
  const f=launchFixture();
  if(reason!=='unknown balance')f.c.noteMercBalance(14000);
  f.w.__cor3LaunchExpedition({...f.config,minCreditsAfterLaunch:10000,reserveBudgetMode:'fixed'});
  f.reply(reason==='estimated total'?{cost:1}:{totalCost:1000,...(reason==='different location'?{locationConfigId:'different-location'}:{})});
  f.fire(500);
  assert.deepEqual(f.sent.map(p=>p.event.action),['configure']);
  assert.match(f.messages.at(-1).error,reason==='unknown balance'?/BALANCE_UNCONFIRMED/:/TOTAL_UNCONFIRMED/);
 }
});

test('quote inspection stops at its traversal budget and rejects inherited totals',()=>{
 const cost=costContext().Cor3ExpeditionCost;
 assert.equal(cost.withinLimit(Object.create({totalCost:0}),1234),false);
 const huge={price:4,children:Array.from({length:11000},()=>null)};
 Object.defineProperty(huge.children,10999,{enumerable:true,get(){assert.fail('walk passed its property budget');}});
 assert.equal(cost.totalCostInfo(huge).total,4);
 assert.equal(cost.totalCostInfo(huge).explicit,false);
});

test('an automatic-setting change prevents a launch in the transport queue and ignores an old cancellation',()=>{
 const f=launchFixture(true);
 f.w.__cor3LaunchExpedition(f.config,'11:1');
 f.reply({totalCost:2500});f.fire(500);
 f.c.cancelAutomaticMercLaunch('older:1');
 assert.equal(f.messages.length,0);
 f.c.cancelAutomaticMercLaunch('11:1');
 assert.deepEqual({...f.messages.at(-1)},{
  type:'COR3_WS_EXPEDITION_LAUNCH_ERROR',error:'EXPEDITION_SETTINGS_CHANGED',mercDispatchId:'11:1',confirmedNotSent:true
 });
 f.w.__cor3LaunchExpedition(f.config,'12:2');
 assert.equal(f.queued[0](),false);
 assert.equal(f.messages.length,1);
 f.reply({totalCost:2500});f.fire(500);
 assert.equal(f.queued[1](),true);
 assert.deepEqual(f.sent.map(p=>p.event.action),['configure','configure','launch']);
 assert.equal(f.sent.at(-1).requestId,'relay-merc-12:2');
 assert.equal(f.messages.at(-1).type,'COR3_AUTO_MERC_LAUNCH_ATTEMPTED');
});

test('a cancelled configure reply cannot launch or erase a later request',()=>{
 const f=launchFixture();
 f.w.__cor3LaunchExpedition(f.config,'11:1');
 f.c.cancelAutomaticMercLaunch('11:1');
 f.reply({totalCost:1000});f.fire(500);
 assert.equal(f.sent.length,1);
 f.w.__cor3LaunchExpedition(f.config,'12:2');
 f.reply({totalCost:1200});f.fire(500);
 assert.equal(f.sent.at(-1).event.action,'launch');
 const count=f.messages.length;
 f.c.cancelAutomaticMercLaunch('12:2');
 assert.equal(f.messages.length,count,'do not cancel a launch after it was handed to the socket');
});

test('the isolated settings callback cancels the actual dispatch ID and rejects stale and unrelated replies',()=>{
 const body=src('content.js'),start=body.indexOf('  let mercLaunchTask='),end=body.indexOf('  function proceedWithMerc(',start);
 assert.ok(start>=0&&end>start);
 const posts=[],scope='https://cor3.gg',ticket={id:'77',type:'auto-send'};
 const c=vm.createContext({window:{postMessage:msg=>posts.push(msg)},location:{origin:scope},currentMercDispatch:t=>t===ticket});
 vm.runInContext(body.slice(start,end),c);
 c.postMercAutoLaunch(ticket,{mercenaryId:'selected',marketId:'core'},{enabled:true,maxMercCost:1000});
 const id=posts.at(-1).mercDispatchId;
 assert.equal(id,'77:1');
 c.cancelMercAutoLaunch({enabled:true,maxMercCost:1000});
 assert.equal(posts.length,1);
 c.cancelMercAutoLaunch({enabled:true,maxMercCost:10});
 assert.equal(posts.at(-1).type,'COR3_CANCEL_AUTO_MERC_LAUNCH');
 assert.equal(posts.at(-1).mercDispatchId,id);
 assert.equal(c.matchesMercLaunch({origin:scope,data:{requestId:'game-generated',data:{mercenary:{id:'someone-else'}}}},ticket),false);
 assert.equal(c.matchesMercLaunch({origin:scope,data:{mercDispatchId:'late:1'}},ticket),false);
 assert.equal(c.matchesMercLaunch({origin:scope,data:{requestId:'relay-merc-'+id}},ticket),true);
 assert.equal(c.matchesMercLaunch({origin:'https://example.test',data:{mercDispatchId:id}},ticket),false);
 vm.runInContext('mercLaunchAttempt.attemptedAt=Date.now();',c);
 assert.equal(c.matchesMercLaunch({origin:scope,data:{requestId:'game-generated',data:{mercenary:{id:'someone-else'}}}},ticket),false);
 assert.equal(c.matchesMercLaunch({origin:scope,data:{requestId:'game-generated',data:{mercenary:{id:'selected'}}}},ticket),true);
});

function autoInsuranceTrip(ceiling=5000,queue=false){
 const f=launchFixture(queue);
 vm.runInContext(src('mercenary-value.js'),f.c);
 f.c.noteMercBalance(10000);
 const clean={isInsuranceAvailable:true,totalCost:4000,prepaymentAmount:1600,insuranceCost:0,hasInsurance:false,
  outcomeChances:{deathChance:10,failureSurviveChance:15}};
 const insured=fee=>({...clean,totalCost:4000+fee,insuranceCost:fee,hasInsurance:true});
 const plan=f.c.Cor3MercenaryValue.baseline(clean);
 f.w.__cor3LaunchExpedition({...f.config,maxTotalCost:ceiling,minCreditsAfterLaunch:0,reserveBudgetMode:'fixed',
  hasInsurance:false,insurancePlan:plan,valuePlan:{method:'odds'}},'test:cover');
 assert.equal(f.sent[0].data.hasInsurance,true);
 return {...f,clean,insured};
}
test('price insurance for just the selected hire and launch once, stripping local decision rules',()=>{
 for(const [fee,accepted] of [[0,true],[144,true],[145,false],[1001,false]]){
  const f=autoInsuranceTrip();
  f.reply(f.insured(fee));
  if(!accepted){
   assert.deepEqual(f.sent.map(row=>row.event.action),['configure','configure']);
   assert.equal(f.sent[1].data.hasInsurance,false);
   f.reply(f.clean);
  }
  assert.equal(f.sent.at(-1).event.action,'launch');
  assert.equal(f.sent.at(-1).data.hasInsurance,accepted);
  assert.equal(f.messages.at(-1).decision.total,4000+(accepted?fee:0));
  assert.equal(f.messages.at(-1).decision.cover,accepted);
  for(const {data} of f.sent)assert.deepEqual(Object.keys(data).sort(),['goalId','hasInsurance','locationConfigId','marketId','mercenaryId','zoneConfigId']);
  f.reply(f.insured(fee));f.fire(10000);
  assert.equal(f.sent.filter(x=>x.event.action==='launch').length,1);
 }
});
test('a higher uninsured price, mismatched destination, stale reply or blocked transport cannot spend',()=>{
 for(const mode of ['changed','tuple','timeout','revoke','late-budget','fees','late-cover']){
  const f=autoInsuranceTrip(4100,true);
  if(mode==='timeout')f.fire(10000);
  f.reply({...f.insured(mode==='changed'||mode==='fees'||mode==='late-cover'?120:100),...(mode==='tuple'?{goalId:'other'}:{})});
  if(['changed','fees','late-cover'].includes(mode))f.reply({...f.clean,
   ...(mode==='fees'?{insurancePrice:50}:mode==='late-cover'?{hasInsurance:true}:{totalCost:4001})});
  if(mode==='revoke')f.stop();
  if(mode==='late-budget')f.c.noteMercBalance(4050);
  for(const send of f.queued)send();
  assert.equal(f.sent.filter(x=>x.event.action==='launch').length,0,mode);
 }
});
test('explicitly unavailable cover may fall back once, unrelated errors cannot',()=>{
 for(const error of ['INSURANCE_UNAVAILABLE','NOT_AUTHORIZED']){
  const f=autoInsuranceTrip();
  f.reply({}, {error:{code:error}});
  f.reply(f.clean);
  assert.equal(f.sent.filter(x=>x.event.action==='launch').length,error==='INSURANCE_UNAVAILABLE'?1:0);
 }
});

test('a duplicate dispatch cannot abort the original or spend twice, including after release',()=>{
 const f=autoInsuranceTrip();
 f.w.__cor3LaunchExpedition(f.config,'test:cover');
 assert.equal(f.messages.filter(m=>m.confirmedNotSent).length,0);
 f.reply(f.insured(100));
 f.w.__cor3LaunchExpedition(f.config,'test:cover');
 assert.deepEqual(f.sent.map(x=>x.event.action),['configure','launch']);
});
test('the final insured quote must not silently increase the failure probability',()=>{
 const f=autoInsuranceTrip();
 f.reply({...f.insured(100),outcomeChances:{deathChance:10,failureSurviveChance:89}});
 assert.equal(f.sent.some(x=>x.event.action==='launch'),false);
 assert.equal(f.messages.at(-1).confirmedNotSent,true);
});
