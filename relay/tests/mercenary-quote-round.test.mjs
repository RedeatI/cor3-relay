import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const src=name=>readFileSync(new URL('../extension/'+name,import.meta.url),'utf8');
const available=id=>({id,status:'AVAILABLE',callsign:id});
const quote=(id,totalCost,durationSeconds=30)=>({merc:available(id),quote:{totalCost,durationSeconds}});
const selection=(marketId='core',locationConfigId='target',hasInsurance=true)=>({
    marketId,locationConfigId,zoneConfigId:'first-zone-of-'+locationConfigId,goalId:'first-goal-of-'+locationConfigId,hasInsurance
});
const empty={selection:null,rows:[]};

function harness(patch={}) {
    const posts=[],finished=[],timers=new Map(),recheck=[];
    let serial=0,settings={enabled:true,locationConfigId:'target',hasInsurance:true,goal:'fast',
        applyMercCostLimiter:true,maxMercCost:5000,...patch};
    const ticket={id:'dispatch',type:'auto-send',valid:()=>true};
    const ctx=vm.createContext({
        window:{postMessage:value=>posts.push(structuredClone(value))},location:{origin:'https://cor3.gg'},
        getAutomationActive:()=>ticket,cor3AutomationAllowed:()=>true,autoSendInProgress:true,mercClaim:null,
        observedCredits:100000,creditFloorBlocks:()=>false,timedActivityRunning:()=>false,expeditionLog(){},
        setAutoSendInProgress:()=>{},_automationFinish:(...args)=>finished.push(args),
        setAutoSendMercRetryCount(){},checkAutoSendOnExpeditionData:entries=>recheck.push(entries),
        Cor3CenterStore:{get(key,cb){
            const value=key==='expeditionsData'?{expeditionsData:[]}:{autoSendMerc:settings};
            if(cb)cb(value);
            return Promise.resolve(value);
        },set(){},remove(){}},console:{log(){}},
        setTimeout:(fn,ms)=>{const id=++serial;timers.set(id,{fn,ms});return id;},
        clearTimeout:id=>timers.delete(id)
    });
    for(const name of ['expedition-cost.js','expedition-goals.js','expedition-priority.js'])vm.runInContext(src(name),ctx);
    ctx.expeditionRules=ctx.Cor3ExpeditionPriority;
    const body=src('content.js');
    const sliceStart=body.indexOf('  function currentMercDispatch(');
    const sliceEnd=body.indexOf('  var _initialFetchDone, autoSendInProgress',sliceStart);
    vm.runInContext(body.slice(sliceStart,sliceEnd),ctx);
    return {
        posts,finished,recheck,
        start(){ctx.requestCoreMercQuotes(ticket,settings);return posts.at(-1).mercQuote;},
        patch(value){settings={...settings,...value};},
        balance(value){ctx.observedCredits=value;},
        receive(market,round,quoteBatch,status='ok'){
            ctx.receiveMercQuoteBatch({origin:'https://cor3.gg',data:{status,mercQuoteRoundId:round.roundId,mercDispatchTicket:ticket.id,quoteBatch}},market);
        },
        async runDelay(maximum){
            for(const [id,timer] of [...timers])if(timer.ms<=maximum){timers.delete(id);await timer.fn();}
        },
        launches:()=>posts.filter(p=>p.type==='COR3_LAUNCH_EXPEDITION')
    };
}

test('current selected-site quotes apply the budget and carry the exact selected tuple to launch',async()=>{
    const f=harness({smartBudgetEnabled:true}),r=f.start();
    assert.deepEqual(r,{roundId:'dispatch:1',locationConfigId:'target',hasInsurance:true});
    f.receive('core',r,{selection:selection(),rows:[quote('cheap-at-target',2000),quote('cheap-at-default',7000,10)]});
    await f.runDelay(500);
    assert.deepEqual(f.posts.at(-1).mercQuote,r);
    f.receive('usol',r,empty);
    await f.runDelay(2000);
    assert.deepEqual(f.launches()[0]?.config,{...selection(),mercenaryId:'cheap-at-target',maxTotalCost:5000,minCreditsAfterLaunch:0});
});

test('renown sprint passes its selected quote as the final cost ceiling',async()=>{
    const f=harness({goal:'sprint',smartBudgetEnabled:true,pauseBelowCredits:true,minCredits:20000}),r=f.start();
    const priced=(id,total,duration,riskScore)=>{
        const row=quote(id,total,duration);
        row.quote.riskScore=riskScore;
        return row;
    };
    f.receive('core',r,{selection:selection(),rows:[priced('reliable',1995,240,1)]});
    await f.runDelay(500);
    f.receive('usol',r,{selection:selection('usol'),rows:[priced('risky',1000,120,9)]});
    await f.runDelay(2000);
    assert.deepEqual(f.launches().map(request=>request.config),[
        {...selection(),mercenaryId:'reliable',maxTotalCost:1995,minCreditsAfterLaunch:20000}
    ]);
});

test('a destination only listed by USOL launches with the USOL configuration and its own insured quote',async()=>{
    const f=harness(),r=f.start();
    f.receive('core',r,empty);
    await f.runDelay(500);
    assert.equal(f.posts.at(-1).type,'COR3_REQUEST_USOL_MERCENARIES');
    f.receive('usol',r,{selection:selection('usol'),rows:[quote('remote',2500)]});
    await f.runDelay(2000);
    assert.deepEqual(f.launches()[0]?.config,{...selection('usol'),mercenaryId:'remote',maxTotalCost:5000});
});

test('late batches from a former attempt using the same endpoint ticket do not influence a new round',async()=>{
    const f=harness(),old=f.start(),current=f.start();
    f.receive('core',old,{selection:selection(),rows:[quote('old',1)]});
    await f.runDelay(500);
    assert.equal(f.posts.length,2);
    f.receive('core',current,{selection:selection(),rows:[quote('current',2500)]});
    await f.runDelay(500);
    f.receive('usol',old,{selection:selection('usol'),rows:[quote('stale-remote',1)]});
    await f.runDelay(2000);
    assert.equal(f.launches().length,0);
    f.receive('usol',current,empty);
    await f.runDelay(2000);
    assert.equal(f.launches()[0]?.config.mercenaryId,'current');
});

test('changing destination or insurance discards the old quote round and requests a fresh cycle',async()=>{
    for(const patch of [{locationConfigId:'new-target'},{hasInsurance:false}]){
        const f=harness(),r=f.start();
        f.receive('core',r,{selection:selection(),rows:[quote('old',1)]});
        await f.runDelay(500);
        f.patch(patch);
        f.receive('usol',r,empty);
        await f.runDelay(60000);
        assert.equal(f.launches().length,0);
        assert.deepEqual(f.finished,[['auto-send','dispatch']]);
        assert.deepEqual(f.recheck,[[]]);
    }
});

test('invalid or missing pinned selections never fall back to a different place',async()=>{
    const f=harness(),r=f.start();
    f.receive('core',r,{selection:selection('core','default'),rows:[quote('wrong',1)]});
    await f.runDelay(60000);
    assert.equal(f.launches().length,0);
    assert.deepEqual(f.finished,[['auto-send','dispatch']]);
});

test('the same mercenary ID in both pools keeps each market quote and tuple independent',async()=>{
    const f=harness(),r=f.start();
    f.receive('core',r,{selection:selection('core'),rows:[quote('same-id',1000,100)]});
    await f.runDelay(500);
    f.receive('usol',r,{selection:selection('usol'),rows:[quote('same-id',7000,10)]});
    await f.runDelay(2000);
    assert.equal(f.launches()[0]?.config.marketId,'core');
});


test('a cancelled USOL read cannot launch with a quote from a retired network generation',async()=>{
    const f=harness(),r=f.start();
    f.receive('core',r,{selection:selection(),rows:[quote('core',1)]});
    await f.runDelay(500);
    f.receive('usol',r,null,'cancelled');
    await f.runDelay(2000);
    assert.equal(f.launches().length,0);
    assert.deepEqual(f.finished,[['auto-send','dispatch']]);
});

test('a destination change during the final human delay restarts quoting without launching the old pin',async()=>{
    const f=harness(),r=f.start();
    f.receive('core',r,{selection:selection(),rows:[quote('cheap-at-target',2000)]});
    await f.runDelay(500);
    f.receive('usol',r,empty);
    f.patch({locationConfigId:'new-target'});
    await f.runDelay(2000);
    assert.equal(f.launches().length,0);
    assert.deepEqual(f.recheck,[[]]);
});


test('an ordinary reserve constrains ranking and sends the lower current allowance after the dispatch delay',async()=>{
    const f=harness({smartBudgetEnabled:false,pauseBelowCredits:true,minCredits:5000});
    f.balance(9000);
    const round=f.start();
    f.receive('core',round,{selection:selection(),rows:[quote('above-reserve',4200,1),quote('affordable',2500,50)]});
    await f.runDelay(500);
    f.receive('usol',round,empty);
    f.balance(7600);
    await f.runDelay(2000);
    assert.deepEqual(f.launches()[0]?.config,{
        ...selection(),mercenaryId:'affordable',maxTotalCost:2600,minCreditsAfterLaunch:5000,reserveBudgetMode:'fixed'
    });
});


function outcomeHarness({attempted=true,manualTimers=null}={}) {
    const body=src('content.js');
    const origin='https://cor3.gg', active={id:'ticket',type:'auto-send'};
    const scope={accountId:'FREEL_FF010101-0101',documentId:'fixture-doc'};
    const posts=[],logs=[],finished=[],faults=[],cache={autoSendMerc:{enabled:true}};
    let afterFallbackDelay=()=>{};
    const ctx=vm.createContext({
        autoSendInProgress:true, mercClaim:null, getAutomationActive:()=>active,
        window:{postMessage:message=>posts.push(structuredClone(message))}, location:{origin},
        cor3AutomationAllowed:()=>true, networkScope:()=>scope, sameRecoveryScope:(first,second)=>first===second,
        currentMercClaim:()=>false, confirmMercConnectionRead(){}, checkAutoSendOnExpeditionData(){},
        clearMercConnectionRetry(){}, expeditionLog:value=>logs.push(value), setAutoSendMercRetryCount(){},
        _automationFinish:(...args)=>finished.push(args),
        finishMercQuoteRound(ticket){finished.push(['auto-send',ticket.id]);ctx.autoSendInProgress=false;},
        timedActivityRunning:()=>false, expeditionRules:{hasDispatchConstraints:policy=>policy.pauseBelowCredits===true},
        setTimeout(callback,delay){if(manualTimers)return manualTimers.push({callback,delay});queueMicrotask(()=>{afterFallbackDelay();callback();});},
        Cor3CenterStore:{
            async get(key){return Object.fromEntries([key].flat().map(name=>[name,cache[name]]));},
            async set(update){Object.assign(cache,update);},
            async remove(key){delete cache[key];}
        }
    });
    ctx.setAutoSendInProgress=value=>{ctx.autoSendInProgress=value;};
    const copy=(first,last)=>{
        const start=body.indexOf(first), end=body.indexOf(last,start);
        assert.ok(start>=0&&end>start);
        return body.slice(start,end);
    };
    vm.runInContext(copy('  function currentMercDispatch(', '  let mercQuoteRound')+
        copy('  async function observeMercExpeditions(', '  function setInitialFetchDone'),ctx);
    const receipts=copy('      if (event.data && event.data.type === "COR3_WS_EXPEDITION_LAUNCHED")',
        '      if (event.data && event.data.type === "COR3_WS_EXPEDITION_RETRY_LAUNCH")');
    vm.runInContext('globalThis.receipt=event=>{'+receipts+'}',ctx);
    vm.runInContext('globalThis.manualRead=(request,sendResponse)=>{'+copy('      if (request.action === "requestExpeditions") {',
        ' else if (request.action === "requestNetworkMap")')+'}',ctx);
    const config={...selection(),mercenaryId:'selected-merc'};
    ctx.postMercAutoLaunch(active,config,{enabled:true});
    ctx.task={...active,fail:value=>faults.push(value)};
    vm.runInContext('mercLaunchTask=task;',ctx);
    const attempt=()=>vm.runInContext('mercLaunchAttempt.attemptedAt=Date.now();',ctx);
    if(attempted)attempt();
    return {
        cache, logs, finished, faults, posts, config, attempt,
        setBusy(value){ctx.timedActivityRunning=()=>value;},
        replacePage(){ctx.networkScope=()=>({...scope,documentId:'other'});},
        onFallbackDelay(fn){afterFallbackDelay=fn;},
        manualRead(){ctx.manualRead({action:'requestExpeditions'},()=>{});},
        receipt(type,update={}){ctx.receipt({origin,data:{type,...update}});},
        dispatchId:posts[0].mercDispatchId,
        observation(rows,{full=true,partial=false,at=Date.now()+100}={}) {
            return ctx.observeMercExpeditions(rows,full,partial,at);
        }
    };
}

test('unconfirmed launch retains its lease through empty, partial and unrelated observations',async()=>{
    const f=outcomeHarness({attempted:false}), error={error:'EXPEDITION_LAUNCH_UNCONFIRMED',confirmedNotSent:false,mercDispatchId:f.dispatchId};
    f.manualRead();
    assert.equal(f.posts.at(-1).requireSnapshot,false);
    f.attempt();
    f.receipt('COR3_WS_EXPEDITION_LAUNCH_ERROR',error);
    f.receipt('COR3_WS_EXPEDITION_LAUNCH_ERROR',error);
    f.manualRead();
    assert.deepEqual(f.posts.at(-1),{type:'COR3_REQUEST_EXPEDITIONS',requireSnapshot:true});
    assert.deepEqual(f.faults,['mercenary-launch-unconfirmed']);
    assert.deepEqual(f.logs,['mercenary-launch-unconfirmed']);
    const match={id:'expedition',...f.config,status:'IN_PROGRESS'};
    await f.observation([]);
    await f.observation([match],{full:false,partial:true});
    await f.observation([match],{at:0});
    await f.observation([{...match,mercenaryId:'other-merc'},{...match,marketId:'other-market'},{...match,status:'COMPLETED'}]);
    assert.deepEqual(f.finished,[]);
    await f.observation([match]);
    assert.deepEqual(f.finished,[['auto-send','ticket']]);
    assert.deepEqual(f.logs,['mercenary-launch-unconfirmed','mercenary-launch-reconciled']);
    assert.equal(f.cache.expeditionsData[0].id,match.id);
});

test('a silent handoff can settle via a positive full observation without an explicit error',async()=>{
    const f=outcomeHarness({attempted:false});
    const match={id:'expedition',...f.config,status:'PREPARING'};
    await f.observation([match]);
    assert.deepEqual(f.finished,[]);
    f.attempt();
    f.manualRead();
    assert.equal(f.posts.at(-1).requireSnapshot,true);
    await f.observation([match],{at:0});
    await f.observation([{...match,locationConfigId:'other-location'}]);
    await f.observation([]);
    assert.deepEqual(f.finished,[]);
    await f.observation([match]);
    assert.deepEqual(f.finished,[['auto-send','ticket']]);
    assert.deepEqual(f.logs,['mercenary-launch-reconciled']);
});

test('unconfirmed launch accepts a late exact receipt without accepting a different request',()=>{
    const f=outcomeHarness();
    f.receipt('COR3_WS_EXPEDITION_LAUNCH_ERROR',{error:'EXPEDITION_LAUNCH_UNCONFIRMED',mercDispatchId:f.dispatchId});
    f.receipt('COR3_WS_EXPEDITION_LAUNCHED',{requestId:'relay-merc-old-ticket',data:{id:'stale',...f.config,status:'PREPARING'}});
    f.receipt('COR3_WS_EXPEDITION_LAUNCHED',{data:{id:'unattributed',status:'PREPARING'}});
    assert.deepEqual(f.finished,[]);
    const success={requestId:'relay-merc-'+f.dispatchId,data:{id:'confirmed',status:'PREPARING'}};
    f.receipt('COR3_WS_EXPEDITION_LAUNCHED',success);
    f.receipt('COR3_WS_EXPEDITION_LAUNCHED',success);
    assert.deepEqual(f.finished,[['auto-send','ticket']]);
    assert.deepEqual(f.logs,['mercenary-launch-unconfirmed','mercenary-launched']);
});

test('explicit elite refusal releases the queue whenever the existing fallback cannot be used',async()=>{
    const defaultLocation=(id)=>({id,name:'Skylift Remains',zones:[{id:'fallback-zone',goals:[{id:'fallback-goal'}]}]});
    for(const mode of ['missing','same','updated-settings','alternate']){
        const f=outcomeHarness();
        if(mode!=='missing')f.cache.expeditionConfigData={locations:[defaultLocation(mode==='same'?f.config.locationConfigId:'fallback')]};
        if(mode==='updated-settings')f.onFallbackDelay(()=>{f.cache.autoSendMerc={enabled:true,pauseBelowCredits:true};});
        f.receipt('COR3_WS_EXPEDITION_ELITE_REQUIRED',{mercDispatchId:f.dispatchId});
        await new Promise(resolve=>setImmediate(resolve));
        if(mode==='alternate'){
            assert.deepEqual(f.finished,[]);
            assert.deepEqual(f.posts.at(-1).config,{...f.config,locationConfigId:'fallback',zoneConfigId:'fallback-zone',goalId:'fallback-goal'});
        }else{
            assert.deepEqual(f.finished,[['auto-send','ticket']],mode);
            assert.equal(f.posts.length,1);
        }
    }
});

test('a mercenary launch success packet requires a real expedition object',()=>{
    const body=src('content-early.js');
    const start=body.indexOf('    if (eventName === "expeditions" && payload && payload.event && payload.event.action === "launch")');
    const end=body.indexOf('    if (eventName === "expeditions" && payload && payload.event && payload.event.action === "configure")',start);
    assert.ok(start>=0&&end>start);
    const messages=[],context=vm.createContext({location:{origin:'https://cor3.gg'},window:{
        postMessage:message=>messages.push(structuredClone(message))
    }});
    vm.runInContext('globalThis.handle=(eventName,payload)=>{'+body.slice(start,end)+'}',context);
    for(const data of [undefined,{},{id:'expedition'},{status:'PREPARING'}]){
        context.handle('expeditions',{event:{action:'launch'},requestId:'relay-merc-ticket',data});
        assert.deepEqual(messages.splice(0),[{
            type:'COR3_WS_EXPEDITION_LAUNCH_ERROR',error:'EXPEDITION_LAUNCH_UNCONFIRMED',
            requestId:'relay-merc-ticket',mercenaryId:null
        }]);
    }
    context.handle('expeditions',{event:{action:'launch'},requestId:'relay-merc-ticket',
        data:{id:'expedition',status:'PREPARING'}});
    assert.deepEqual(messages.map(({type})=>type),['COR3_WS_EXPEDITION_LAUNCHED','COR3_WS_DECISIONS','COR3_WS_EXPEDITIONS']);
});

test('RUNNING observation with the nested mercenary and goalConfigId must match the complete destination',async()=>{
 const f=outcomeHarness();
 const {locationConfigId,zoneConfigId,goalId,mercenaryId}=f.config;
 const row={id:'flight',status:'RUNNING',mercenary:{id:mercenaryId},locationConfigId,zoneConfigId,goalConfigId:goalId};
 await f.observation([{...row,goalId:'other'},{...row,mercenaryId:'other'},{...row,goalConfigId:'wrong'}]);
 assert.deepEqual(f.finished,[]);
 await f.observation([row]);
 assert.deepEqual(f.finished,[['auto-send','ticket']]);
});

test('a silent launch schedules only bounded read-only snapshots and cancels after proof or page replacement',async()=>{
 for(const mode of ['proof','new-page','unresolved']){
  const timers=[],f=outcomeHarness({manualTimers:timers});
  const error={error:'EXPEDITION_LAUNCH_UNCONFIRMED',mercDispatchId:f.dispatchId};
  f.receipt('COR3_WS_EXPEDITION_LAUNCH_ERROR',error);
  f.receipt('COR3_WS_EXPEDITION_LAUNCH_ERROR',error);
  assert.equal(timers.length,1);
  assert.equal(timers[0].delay,5000);
  f.setBusy(true);timers.shift().callback();assert.equal(f.posts.length,1);
  f.setBusy(false);timers.shift().callback();
  assert.deepEqual(f.posts.at(-1),{type:'COR3_REQUEST_EXPEDITIONS',requireSnapshot:true});
  if(mode==='proof')await f.observation([{id:'correct',status:'IN_PROGRESS',...f.config}]);
  if(mode==='new-page')f.replacePage();
  for(let i=0;i<5&&timers.length;i++)timers.shift().callback();
  assert.equal(timers.length,0);
  assert.equal(f.posts.length,mode==='unresolved'?4:2);
  assert.equal(f.finished.length,mode==='proof'?1:0);
  for(const post of f.posts.slice(1))assert.deepEqual(post,{type:'COR3_REQUEST_EXPEDITIONS',requireSnapshot:true});
 }
});
