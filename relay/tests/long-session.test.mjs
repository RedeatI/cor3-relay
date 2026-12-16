import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const source = name => readFileSync(new URL('../extension/' + name, import.meta.url), 'utf8');
const at = 1800000000000;
test('market polling keeps just one timer when configured and cancels it while paused or disabled', () => {
    const content=source('content.js');
    const timers=new Map(), calls=[];
    let serial=0, allowed=true;
    const c=vm.createContext({
        pinnedMarketKeys:{home:'marketDataSummaryV1',usol:'usolMarketDataSummaryV1'}, autoRefreshSettings:{}, _autoUpdateMarkets:false,
        cor3AutomationAllowed:()=>allowed,
        setInterval:(fn,ms)=>{assert.equal(ms,30000);timers.set(++serial,fn);return serial;},
        clearInterval:id=>timers.delete(id),
        checkMarketRefreshClock:()=>calls.push('all'),checkAutoRefresh:()=>calls.push('pinned'),
    });
    const start=content.indexOf('  var autoRefreshIntervalId = null');
    const end=content.indexOf('  // src/content/solvers.js',start);
    vm.runInContext(content.slice(start,end),c);
    c.syncMarketPolling();
    assert.equal(timers.size,0);
    c.autoRefreshSettings.home_jobs=true;
    c.syncMarketPolling();
    c.syncMarketPolling();
    const old=[...timers.values()][0];
    old();
    assert.equal(timers.size,1);
    c._autoUpdateMarkets=true;
    c.syncMarketPolling();
    assert.equal(timers.size,1);
    old();
    [...timers.values()][0]();
    assert.deepEqual(calls,['pinned','all']);
    allowed=false;
    c.syncMarketPolling();
    assert.equal(timers.size,0);
    allowed=true;
    c.syncMarketPolling();
    assert.equal(timers.size,1);
    c._autoUpdateMarkets=false;
    c.autoRefreshSettings={};
    c.syncMarketPolling();
    assert.equal(timers.size,0);
});

function pinnedFixture({deadline = new Date(at - 2000).toISOString()} = {}) {
    let time = at, generation = 1;
    let scope = {accountId:'FREEL_FF000001-0001', documentId:'fixture-doc'};
    const reads = [], admissions = [];
    const held = {active:null, queued:[]};
    const data = {
        marketData: {nextJobsResetAt:deadline},
        marketDataSummaryV1: {nextJobsResetAt:deadline},
    };
    const fakeDate = class extends Date { static now() { return time; } };
    let response = Promise.resolve();
    let result = 'queued';
    const c = vm.createContext({
        Date:fakeDate, networkScope:() => scope, network:() => ({snapshot:() => held}),
        navigator:{onLine:true}, Cor3Automation:{snapshot:()=>({generation}), validRun:token=>token===generation}, isContextValid:() => true, cor3AutomationAllowed:() => true,
        _autoUpdateMarkets:false, _seqRefreshRunning:false, _autoJobsActive:false, _initialFetchDone:true,
        autoRefreshSettings:{home_jobs:true}, autoRefreshExpiredRetryAt:{},
        Cor3CenterStore:{get(keys, onDone) {
            reads.push(keys);
            const pending = response.then(() => data);
            if (onDone) void pending.then(onDone);
            return pending;
        }},
        setSeqRefreshRunning(value) { c._seqRefreshRunning = value; },
        setMarketRefreshInProgress(value) { c._marketRefreshInProgress = value; },
        setAutoUpdateMarketsLastRefresh() {},
        queueMarketRefresh(message, owner, _done, onStart) {
            admissions.push({message,owner,onStart});
            if (result === 'started') held.active = owner;
            if (result === 'queued') held.queued.push(owner);
            return result;
        },
    });
    const content = source('content.js');
    const start = content.indexOf('  function getMarketTimerSeconds(which)') >= 0
        ? content.indexOf('  function getMarketTimerSeconds(which)')
        : content.indexOf('  const pinnedMarketKeys =');
    const end = content.indexOf('  var autoRefreshIntervalId', start);
    assert.ok(start >= 0 && end > start);
    vm.runInContext(content.slice(start, end), c);
    return {
        c, reads, admissions, held, data, tick:() => c.checkAutoRefresh(),
        time: n => time = n,
        gate: () => { let release; response = new Promise(resolve => { release = resolve; }); return release; },
        refuse: () => result='master-paused',
        resetGate: () => generation++,
        replaceDocument: () => scope = {...scope, documentId:'next-doc'},
    };
}

test('pinned market read is single-flight, compact, and stops when the selected market changes during the read', async () => {
    const f = pinnedFixture();
    const release = f.gate();
    const ticks = [f.tick(), f.tick(), f.tick()];
    f.c.autoRefreshSettings.home_jobs = false;
    release();
    await Promise.all(ticks);
    assert.equal(f.reads.length,1);
    assert.deepEqual(Array.from(f.reads[0]),['marketDataSummaryV1']);
    assert.equal(f.admissions.length,0);
});

test('pinned market preserves a disabled or changed document during a slow read', async () => {
    const f = pinnedFixture();
    const release = f.gate();
    const pending = f.tick();
    f.replaceDocument();
    release();
    await pending;
    assert.equal(f.admissions.length,0);
});

test('invalid pinned market deadlines do not count as expired', async () => {
    const f = pinnedFixture({deadline:'missing reset'});
    await f.tick();
    assert.equal(f.admissions.length,0);
});

test('cancelled or refused pinned market work does not leave a permanent busy flag', async () => {
    const f = pinnedFixture();
    await f.tick();
    assert.equal(f.admissions.length,1);
    await f.tick();
    assert.equal(f.admissions.length,1);
    // The queue can be cancelled without a message from the old read.
    f.held.queued.length=0;
    f.time(at + 120000);
    f.refuse();
    await f.tick();
    assert.equal(f.admissions.length,2);
    assert.equal(f.c._seqRefreshRunning,false);
    assert.ok(!f.c._marketRefreshInProgress);
});

test('an admitted pinned read rechecks permission at queue start after the page was stopped',async()=>{
    const f=pinnedFixture();
    await f.tick();
    assert.equal(f.admissions.length,1);
    f.resetGate();
    assert.throws(()=>f.admissions[0].onStart(),/PINNED_MARKET_READ_REVOKED/);
    assert.ok(!f.c.autoRefreshExpiredRetryAt.home_jobs);
});

test('eight hours of unknown market reads use bounded backoff and never touch the other markets',async()=>{
    const c=vm.createContext({});
    vm.runInContext(source('market-refresh-clock.js'),c);
    let time=at;
    const calls=[],writes=[];
    const data=Object.fromEntries(['marketData','darkMarketData','soyuzMarketData','usolMarketData'].map((key,i)=>[
        key+'SummaryV1',{nextJobsResetAt:new Date(at+(i===0?-3000:12*3600000)).toISOString()}
    ]));
    const scope={accountId:'FREEL_FF000001-0001',documentId:'fixture-doc'};
    const clock=c.Cor3MarketClockFactory.create({
        now:()=>time,scope:()=>scope,allowed:()=>true,busy:()=>false,
        read:async()=>structuredClone(data),write:async state=>{
            writes.push(time);data.marketRefreshClockV1=structuredClone(state);
        },
        enqueue:req=>calls.push({at:time,markets:[...req.markets]})
    });
    for(;time<=at+8*3600000;time+=30000)await clock.tick();
    assert.deepEqual(calls.slice(0,4).map(call=>call.at-at),[0,60000,180000,420000]);
    assert.ok(calls.length<40);
    assert.ok(writes.length<80);
    assert.ok(calls.every(call=>call.markets.length===1&&call.markets[0]==='home'));
    const before=calls.length;
    time+=8*3600000;
    await Promise.all([clock.tick(),clock.tick(),clock.tick()]);
    assert.equal(calls.length,before+1);
});

test('eight hours of a missing acknowledgement keep the lease until this exact ticket ends',()=>{
    const c=vm.createContext({});
    vm.runInContext(source('network-coordinator.js'),c);
    let time=at,original,successor=0,cleanup=0;
    const events=[];
    const q=c.Cor3NetworkCoordinator.create({
        now:()=>time,scope:()=>({accountId:'FREEL_FF000001-0001',documentId:'fixture-doc'}),
        allowed:()=>true,log:code=>events.push(code)
    });
    assert.equal(q.enqueue('initial-fetch',task=>{original=task;task.onRelease(()=>cleanup++);}), 'started');
    assert.equal(q.enqueue('manual-market',task=>{successor++;task.finish();}), 'queued');
    for(;time<=at+8*3600000;time+=1000)q.pump();
    assert.equal(events.filter(code=>code==='queue.timeout').length,1);
    assert.equal(q.snapshot().blocked,'lease-expired');
    assert.equal(q.finish('initial-fetch','old'),false);
    assert.equal(successor,0);
    assert.equal(original.finish(),true);
    assert.equal(successor,1);
    assert.equal(cleanup,1);
    assert.equal(q.snapshot().active,null);
});

test('market alarm targets one document and only asks to rebind after worker suspension',async()=>{
 const owner={tabId:8,accountId:'A',documentId:'a'.repeat(32)};
 let current=owner,bind,revoke,allowed=true;
 const tab={url:'https://cor3.gg/'},alarms=new Map(),calls=[];
 const binding={snapshot:()=>current,isCurrent:b=>b===current,onBound:f=>bind=f,onRevoke:f=>revoke=f};
 const api={alarms:{onAlarm:{addListener(){}},get:k=>alarms.get(k),create:(k,v)=>alarms.set(k,v),clear:k=>alarms.delete(k)},
 tabs:{get:async()=>tab,sendMessage:async(id,m,opts)=>{assert.equal(id,8);assert.equal(opts.frameId,0);calls.push(m.type);}}};
 const c=vm.createContext({setTimeout,clearTimeout,Cor3Automation:{allowed:()=>allowed}});
 vm.runInContext(source('daily-background.js'),c);
 const {pulse}=c.Cor3MarketPulseFactory.create({api,binding});
 await bind(owner);await bind(owner);assert.equal(alarms.size,1);
 const name=[...alarms.keys()][0];assert.equal(alarms.get(name).periodInMinutes,1);
 tab.frozen=true;await pulse({name});tab.frozen=false;
 tab.discarded=true;await pulse({name});tab.discarded=false;
 allowed=false;await pulse({name});allowed=true;
 await Promise.all([pulse({name}),pulse({name})]);
 current=null;await pulse({name});await revoke(owner);
 assert.deepEqual(calls,['cor3-market-pulse','cor3-market-rebind']);assert.equal(alarms.size,0);
});
test('market pulse rejects stale messages, wrong identity, busy queues and timed game actions',()=>{
 const code=source('content.js'),calls=[],owner={accountId:'A',documentId:'D'};
 const c=vm.createContext({Date:{now:()=>120000},chrome:{runtime:{id:'ext'}},navigator:{onLine:true},
 Cor3CenterIdentity:{snapshot:()=>owner},cor3AutomationAllowed:()=>true,isContextValid:()=>true,
 lastMarketPulse:0,lastMarketPoll:0,marketPollMode:'all',runtimeLog:{log:()=>calls.push('gap')},
 _initialFetchDone:true,_autoJobsActive:false,_marketRefreshInProgress:false,_seqRefreshRunning:false,
 network:()=>({snapshot:()=>({active:c.active})}),Cor3PageBusy:()=>c.busy,
 checkMarketRefreshClock:()=>calls.push('clock'),Cor3InPageControls:{catchUpAutoMarket:()=>calls.push('check')}});
 vm.runInContext(code.slice(code.indexOf('  function receiveMarketPulse'),code.indexOf('  function setupMessageListener')),c);
 const send=(extra={},sender={id:'ext'})=>c.receiveMarketPulse({...owner,type:'cor3-market-pulse',at:120000,...extra},sender,()=>{});
 send({at:0});send({accountId:'B'});send({documentId:'X'});send({},{id:'ext',tab:{}});
 assert.deepEqual(calls,[]);
 c.active=true;send();c.active=false;c.busy=true;send();c.busy=false;c._autoJobsActive=true;send();
 assert.deepEqual(calls,['gap']);c._autoJobsActive=false;send();send();
 assert.deepEqual(calls,['gap','clock','check','check']);
});
