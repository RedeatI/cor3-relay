import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import{readFileSync}from'node:fs';
const src=readFileSync(new URL('../extension/market-refresh-clock.js',import.meta.url),'utf8');
function factory(){const c=vm.createContext({});vm.runInContext(src,c);return c.Cor3MarketClockFactory;}
const at=1800000000000,iso=n=>new Date(n).toISOString();
const cached=(deadline=at+100000)=>Object.fromEntries(['marketData','darkMarketData','soyuzMarketData','usolMarketData'].flatMap(k=>[[k,{nextJobsResetAt:iso(deadline)}],[k+'UpdatedAt',at]]));
test('future cached deadlines are checked against wall time, not a decrementing UI counter',()=>{const f=factory(),data=cached();data.marketData.nextJobsResetAt=iso(at+20000);const p=f.plan(data,{},at);assert.equal(p.due,false);assert.equal(p.at,at+22000);assert.equal(f.plan(data,p,at+22000).due,true);});
test('a single expired market makes the refresh due even while the other three are hours away',()=>{const f=factory(),data=cached(at+7200000);data.soyuzMarketData.nextJobsResetAt=iso(at-3000);const p=f.plan(data,{},at);assert.equal(p.due,true);assert.deepEqual(Array.from(p.markets),['soyuz']);});
test('sleep or forward wall-clock jumps catch up in one check without replaying missed ticks',()=>{const f=factory(),data=cached(at+3600000),p=f.plan(data,{},at);assert.equal(p.due,false);assert.equal(f.plan(data,p,at+7200000).due,true);});
test('unknown or failed reset replies retry after a bounded minute, not every heartbeat',()=>{const f=factory(),data=cached(at-3000),state={lastAttemptAt:at};assert.equal(f.plan(data,state,at+59999).due,false);assert.equal(f.plan(data,state,at+60000).due,true);});
test('missing cache probe deadline persists rather than sliding forward on every check',()=>{const f=factory(),p=f.plan({},null,at),q=f.plan({},p,at+30000);assert.equal(p.at,at+600000);assert.equal(q.at,p.at);assert.equal(f.plan({},q,at+600001).due,true);});
test('moving system time backwards resets stale retry timestamps without mutating server deadlines',()=>{const f=factory(),data=cached(at+3600000),p=f.plan(data,{observedAt:at+7200000,lastAttemptAt:at+7200000},at);assert.equal(p.reason,'clock-backward');assert.equal(p.lastAttemptAt,0);assert.equal(p.at,at+3602000);assert.equal(data.marketData.nextJobsResetAt,iso(at+3600000));});
function fixture(observe=false){let time=at,allowed=true,busy=false,scope={accountId:'FREEL_FF000009-0009',documentId:'doc'},hook=null,readHook=null,listener;const data=cached(at-3000),writes=[],calls=[],reads=[],f=factory();
 const runner=f.create({scope:()=>scope,allowed:()=>allowed,busy:()=>busy,read:async()=>{reads.push(time);const value=structuredClone(data);if(readHook)await readHook();return value;},write:async(state)=>{data.marketRefreshClockV1=structuredClone(state);writes.push(state);if(hook)hook();},enqueue:request=>calls.push(Array.from(request.markets)),now:()=>time,...(observe?{changes:{addListener:fn=>listener=fn}}:{})});
 return {data,writes,calls,reads,runner,time:n=>time=n,busy:x=>busy=x,deny:()=>allowed=false,change:()=>scope={...scope,documentId:'other'},hook:fn=>hook=fn,onRead:fn=>readHook=fn,notify:(key,area='local')=>listener?.({[key]:{}},area)};
}
test('the real clock persists an attempt before one queue admission; concurrent wake events coalesce',async()=>{const f=fixture();await Promise.all([f.runner.tick(),f.runner.tick(),f.runner.tick()]);assert.equal(f.calls.length,1);assert.equal(f.writes[0].lastAttemptAt,at);await f.runner.tick();assert.equal(f.calls.length,1);});
test('minigames and an occupied endpoint defer clock reads and admission',async()=>{const f=fixture();f.busy(true);await f.runner.tick();assert.equal(f.writes.length,0);assert.equal(f.calls.length,0);f.busy(false);await f.runner.tick();assert.equal(f.calls.length,1);});
test('a revoked document during persistence cannot queue a market refresh',async()=>{const f=fixture();f.hook(()=>f.change());await f.runner.tick();assert.equal(f.calls.length,0);});
test('turning auto refresh off preserves cached state and sends nothing',async()=>{const f=fixture();f.data.autoUpdateMarkets=false;await f.runner.tick();assert.equal(f.writes.length,0);assert.equal(f.calls.length,0);});
test('a verified later reset replaces the old deadline and prevents another refresh',async()=>{const f=fixture();await f.runner.tick();Object.assign(f.data,cached(at+3600000));f.time(at+120000);await f.runner.tick();assert.equal(f.calls.length,1);assert.equal(f.writes.at(-1).nextCheckAt,at+3602000);});

test('each unconfirmed market backs off up to fifteen minutes without delaying a different market',async()=>{
 const f=fixture();Object.assign(f.data,cached(at+3600000));f.data.marketData.nextJobsResetAt=iso(at-3000);f.data.darkMarketData.nextJobsResetAt=iso(at+30000);
 await f.runner.tick();f.time(at+32000);await f.runner.tick();assert.deepEqual(f.calls,[['home'],['dark']]);
 f.data.darkMarketData.nextJobsResetAt=iso(at+3600000);
 let time=at;
 for(const delay of [60000,120000,240000,480000,900000,900000]){
  const count=f.calls.length;time+=delay;
  f.time(time-1);await f.runner.tick();assert.equal(f.calls.length,count);
  f.time(time);await f.runner.tick();assert.deepEqual(f.calls.at(-1),['home']);assert.equal(f.calls.length,count+1);
 }
 f.data.marketData.nextJobsResetAt=iso(time+50000);await f.runner.tick();
 assert.equal(f.data.marketRefreshClockV1.retryByMarket.home,undefined);
 f.time(time+52000);await f.runner.tick();assert.equal(f.data.marketRefreshClockV1.retryByMarket.home.count,1);
});

test('a queue that becomes busy before dispatch does not spend a market retry',async()=>{
 const f=fixture();f.hook(()=>f.busy(true));await f.runner.tick();assert.equal(f.calls.length,0);
 assert.deepEqual(f.data.marketRefreshClockV1.retryByMarket,{});
 f.hook(null);f.busy(false);await f.runner.tick();assert.equal(f.calls.length,1);
});

test('quiet heartbeats share only a negative deadline and periodically verify it from storage',async()=>{
 const f=fixture(true);Object.assign(f.data,cached(at+7200000));
 await f.runner.tick();
 for(const tick of [30000,60000,90000]){
  f.time(at+tick);await f.runner.tick();
 }
 f.notify('autoJobsTracker');f.notify('marketDataUpdatedAt','sync');
 await f.runner.tick();
 assert.deepEqual(f.reads,[at]);
 f.time(at+120000);await f.runner.tick();
 assert.deepEqual(f.reads,[at,at+120000]);assert.deepEqual(f.calls,[]);
});

test('the exact stored deadline is re-read before queue admission',async()=>{
 const f=fixture(true);Object.assign(f.data,cached(at+7200000));
 f.data.marketData.nextJobsResetAt=iso(at+40000);
 await f.runner.tick();
 f.time(at+41999);await f.runner.tick();
 assert.deepEqual(f.reads,[at]);
 f.time(at+42000);await f.runner.tick();
 assert.deepEqual(f.reads,[at,at+42000]);assert.deepEqual(f.calls,[['home']]);
});

test('a changed market input and a new document bypass a previous quiet result',async()=>{
 const f=fixture(true);Object.assign(f.data,cached(at+7200000));
 await f.runner.tick();
 f.time(at+1000);f.data.marketData.nextJobsResetAt=iso(at-3000);f.notify('marketDataSummaryV1');
 await f.runner.tick();
 assert.deepEqual(f.reads,[at,at+1000]);assert.deepEqual(f.calls,[['home']]);
 Object.assign(f.data,cached(at+7200000));f.notify('marketDataUpdatedAt');
 f.time(at+2000);await f.runner.tick();
 f.change();f.time(at+3000);await f.runner.tick();
 assert.deepEqual(f.reads,[at,at+1000,at+2000,at+3000]);assert.deepEqual(f.calls,[['home']]);
});

test('a relevant update during a read is not hidden by a stale quiet result',async()=>{
 const f=fixture(true);Object.assign(f.data,cached(at+7200000));
 let release;
 f.onRead(()=>new Promise(resolve=>release=resolve));
 const read=f.runner.tick();
 f.data.soyuzMarketData.nextJobsResetAt=iso(at-3000);f.notify('soyuzMarketDataUpdatedAt');
 release();await read;f.onRead(null);
 f.time(at+1000);await f.runner.tick();
 assert.deepEqual(f.reads,[at,at+1000]);assert.deepEqual(f.calls,[['soyuz']]);
});

test('clock rollback bypasses a cached not-due result even after a skipped heartbeat',async()=>{
 const f=fixture(true);Object.assign(f.data,cached(at+7200000));
 await f.runner.tick();f.time(at+90000);await f.runner.tick();
 f.time(at+10000);await f.runner.tick();
 assert.deepEqual(f.reads,[at,at+10000]);assert.deepEqual(f.calls,[]);
});

test('turning off the real page market switch during a checkpoint prevents queue admission',async()=>{
 const page=readFileSync(new URL('../extension/content.js',import.meta.url),'utf8');
 const start=page.indexOf('  let marketRefreshClock=null;');
 const end=page.indexOf('  function _initAutoUpdateMarketsTimer()',start);
 const scope={accountId:'FREEL_FF000009-0009',documentId:'fixture'};
 let release,entered;
 const checkpoint=new Promise(resolve=>release=resolve);
 const writing=new Promise(resolve=>entered=resolve);
 const admissions=[];
 const c=vm.createContext({
  Cor3MarketClockFactory:factory(),
  _autoUpdateMarkets:true,_autoJobsActive:false,_initialFetchDone:true,
  _marketRefreshInProgress:false,_seqRefreshRunning:false,runtimeLog:null,
  isContextValid:()=>true,cor3AutomationAllowed:()=>true,networkScope:()=>scope,
  network:()=>({snapshot:()=>({})}),Cor3PageBusy:()=>false,
  Cor3CenterStore:{get:async()=>({...cached(Date.now()-10000),autoUpdateMarkets:true}),set:()=>{entered();return checkpoint;}},
  queueMarketRefresh:request=>admissions.push(request)
 });
 vm.runInContext(page.slice(start,end),c);
 const tick=c.checkMarketRefreshClock();
 await writing;
 c._autoUpdateMarkets=false;
 release();
 await tick;
 assert.deepEqual(admissions,[]);
});

test('a scoped cooldown asks for one fresh market read without advancing the scheduled reset',()=>{
 const f=factory(),reset=iso(at+7200000),until=at+10000;
 const d={...cached(at+7200000),autoJobsCooldownsV1:[{id:'game',market:'dark',until,reset,taken:true}]};
 assert.equal(f.plan(d,{},at).at,until+2000);
 const due=f.plan(d,{},until+2000);
 assert.deepEqual(Array.from(due.markets),['dark']);
 assert.equal(due.deadlines.dark,Date.parse(reset));
 for(const flags of [{autoRunMarketJobsEnabled:false},{autoFinishAllJobsEnabled:true},{autoUpdateMarkets:false}])
  assert.equal(f.plan({...d,...flags},{},until+2000).due,false);
 d.marketReadProofs={dark:{status:'ok',at:until+1,complete:false}};
 assert.equal(f.plan(d,{},until+2000).due,true);
 d.marketReadProofs.dark.complete=true;
 assert.equal(f.plan(d,{},until+2000).due,false);
 d.marketReadProofs.dark.at=until-1;
 d.darkMarketData.nextJobsResetAt=iso(at+7100000);
 assert.equal(f.plan(d,{},until+2000).due,false);
});

test('server locks schedule targeted fresh reads, including an earlier reset and a matching sibling market',()=>{
 const f=factory(),until=at+1200000;
 const d={...cached(at+7200000),autoJobsLockedJobs:[{jobId:'a',market:'home',lockServerId:'alpha',lockExpiresAt:iso(until)}]};
 d.marketData.nextJobsResetAt=iso(at+30000);
 assert.deepEqual(Array.from(f.plan(d,{},at+32000).markets),['home']);
 d.marketData.nextJobsResetAt=iso(at+7200000);
 d.darkMarketData.jobServerIds=['alpha','beta'];
 assert.deepEqual(Array.from(f.plan(d,{},until+2000).markets).sort(),['dark','home']);
 d.marketReadProofs={dark:{status:'ok',at:until+1,complete:true,documentId:'doc'}};
 assert.deepEqual(Array.from(f.plan(d,{},until+2000,'doc').markets),['home']);
 assert.equal(f.plan({...d,autoRunMarketJobsEnabled:false},{},until+2000).due,false);
});
test('one job recheck cannot delay the next cooldown or the market reset',()=>{
 const f=factory(),deadline=at+90000,reset=iso(deadline),d=cached(deadline);
 const saved={retryByMarket:{dark:{deadline,recheck:at+4000,nextAt:at+130000,count:3}}};
 d.autoJobsCooldownsV1=[{market:'dark',reset,until:at+2000}];
 assert.equal(f.plan(d,saved,at+5000).due,false);
 d.autoJobsCooldownsV1[0].until+=10000;
 assert.deepEqual(Array.from(f.plan(d,saved,at+14000).markets),['dark']);
 assert.ok(f.plan(d,saved,deadline+2000).markets.includes('dark'));
});
