import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import{bridge,src,flush,seedLarge}from'./optimization-fixture.mjs';
test('eight store subscribers share one raw listener and one scoped query per change',async()=>{const f=bridge(),seen=[];for(let i=0;i<8;i++)f.store.onChanged.addListener(c=>seen.push(c));assert.equal(f.stats.pageListeners,1);await f.emit({[f.key('panelOpen')]:{newValue:true}});assert.equal(f.stats.messages.filter(m=>m.op==='scope').length,1);assert.equal(seen.length,8);});
test('concurrent storage events share only the in-flight scoped proof',async()=>{
 const f=bridge(),seen=[];
 f.store.onChanged.addListener(change=>seen.push(Object.keys(change)[0]));
 await Promise.all([f.emit({[f.key('panelOpen')]:{newValue:true}}),f.emit({[f.key('loadoutUpdatedAt')]:{newValue:2}})]);
 assert.deepEqual(seen,['panelOpen','loadoutUpdatedAt']);
 assert.equal(f.stats.messages.filter(m=>m.op==='scope').length,1);
 await f.emit({[f.key('dailyOpsUpdatedAt')]:{newValue:3}});
 assert.equal(f.stats.messages.filter(m=>m.op==='scope').length,2);
});
test('subscriber failures and mutations cannot affect the next subscriber or another account',async()=>{const f=bridge(),seen=[];f.store.onChanged.addListener(c=>{c.panelOpen.newValue.value=99;throw Error('listener');});f.store.onChanged.addListener(c=>seen.push(c.panelOpen.newValue.value));await f.emit({[f.key('panelOpen')]:{newValue:{value:1}}});assert.deepEqual(seen,[1]);await f.emit({'center:FREEL_FF00000C-000C:panelOpen':{newValue:true}});assert.equal(seen.length,1);});
test('scope changes during event lookup cannot deliver a former account change',async()=>{const f=bridge(),seen=[];f.store.onChanged.addListener(c=>seen.push(c));const p=f.emit({[f.key('panelOpen')]:{newValue:true}});f.change();await p;assert.equal(seen.length,0);});
test('concurrent identical reads coalesce but each caller receives an independent copy',async()=>{const f=bridge();f.seed({owned:{ids:['one']}});const reads=await Promise.all(Array.from({length:10},()=>f.store.get('owned')));assert.equal(f.stats.messages.filter(m=>m.op==='get').length,1);reads[0].owned.ids.push('mutation');assert.equal(reads[1].owned.ids.length,1);await f.store.get('owned');assert.equal(f.stats.messages.filter(m=>m.op==='get').length,2);});
test('coalescing cannot merge the unbound global helper preference read with a scoped array read',async()=>{const f=bridge();f.data.helperMode=false;f.unbind();const result=await Promise.allSettled([f.background.Cor3CenterStore.get('helperMode'),f.background.Cor3CenterStore.get(['helperMode'])]);assert.equal(result[0].status,'fulfilled');assert.equal(result[0].value.helperMode,false);assert.equal(result[1].status,'rejected');});
test('a submitted write is a read-coalescing barrier',async()=>{const f=bridge();f.seed({count:1});const release=f.holdNextRead(),a=f.store.get('count');await flush();await f.store.set({count:2});const b=f.store.get('count');release();assert.equal((await a).count,1);assert.equal((await b).count,2);assert.equal(f.stats.messages.filter(m=>m.op==='get').length,2);});
test('a failed shared read is evicted so a recovered binding can read again',async()=>{const f=bridge();const release=f.holdNextRead(),a=f.store.get('count');await flush();f.change();release();await assert.rejects(a);f.seed({count:7});assert.equal((await f.store.get('count')).count,7);});
test('market cache and compact summary are saved atomically in the same account write',async()=>{const f=bridge();await f.store.set({marketData:{jobs:[{id:'a'}],recentJobs:[],nextJobsResetAt:'future'}});assert.equal(f.stats.rawSets,1);assert.equal(f.data[f.key('marketDataSummaryV1')].jobsCount,1);assert.equal((await f.store.get('marketDataSummaryV1')).marketDataSummaryV1.nextJobsResetAt,'future');});
test('older profile caches derive compact summaries without a migration write or transferring job rows',async()=>{const f=bridge();seedLarge(f);const before=f.stats.rawSets,r=await f.store.get('marketDataSummaryV1');assert.equal(r.marketDataSummaryV1.jobsCount,200);assert.ok(!JSON.stringify(r).includes('description'));assert.equal(f.stats.rawSets,before);assert.ok(f.stats.replyBytes<300);});
test('only the market clock receives matching locked server IDs, with no extra job data or writes',async()=>{
 const f=bridge();seedLarge(f);
 f.seed({autoJobsLockedJobs:[{jobId:'a',lockServerId:'server-193'},{jobId:'b',lockServerId:'not-here'}]});
 const before=f.stats.rawSets;
 const keys=['marketDataSummaryV1','autoJobsLockedJobs'];
 const view=await f.store.get(keys);
 assert.equal(view.marketDataSummaryV1.jobServerIds,undefined);
 const clock=await f.store.get([...keys,'marketRefreshClockV1']);
 assert.deepEqual(Array.from(clock.marketDataSummaryV1.jobServerIds),['server-193']);
 assert.equal(f.stats.rawSets,before);
 assert.equal((await f.store.get(keys)).marketDataSummaryV1.jobServerIds,undefined);
});
test('compact reputation safely projects all four markets and preserves known zero and false',async()=>{
 const f=bridge(),keys=['marketData','darkMarketData','soyuzMarketData','usolMarketData'];
 const data=Object.fromEntries(keys.map((key,level)=>[key,{jobs:[{id:'a',description:'heavy'}],reputation:{
  level,progress:level?level*101.5:0,requiredReputation:level?500:0,isLevelLocked:false,isMaxLevel:level===3,unrelated:'omit-me'
 }}]));
 await f.store.set(data);
 assert.equal(f.stats.rawSets,1);
 f.resetStats();
 const summaries=await f.store.get(keys.map(key=>key+'SummaryV1'));
 assert.equal(f.stats.rawGets,1);
 keys.forEach((key,level)=>assert.deepEqual(summaries[key+'SummaryV1'].reputation,{
  level,progress:level*101.5,requiredReputation:level?500:0,isLevelLocked:false,isMaxLevel:level===3
 }));
 assert.doesNotMatch(JSON.stringify(summaries),/omit-me|heavy/);
});
test('malformed market reputation remains unknown without a fallback storage read',async()=>{
 const f=bridge();
 await f.store.set({
  marketData:{reputation:{level:'3',progress:-7,requiredReputation:Infinity,isLevelLocked:'yes',isMaxLevel:1}},
  darkMarketData:{reputation:{level:1,progress:0,requiredReputation:null,isLevelLocked:undefined,isMaxLevel:false}}
 });
 f.resetStats();
 const compact=await f.store.get(['marketDataSummaryV1','darkMarketDataSummaryV1']);
 assert.equal(f.stats.rawGets,1);
 assert.equal(compact.marketDataSummaryV1.reputation,null);
 assert.deepEqual(compact.darkMarketDataSummaryV1.reputation,{level:1,progress:0,requiredReputation:null,isLevelLocked:null,isMaxLevel:false});
});
test('legacy compact cache reads reputation once per scope and leaves existing counts and deadlines alone',async()=>{
 const f=bridge(),summaryKey='marketDataSummaryV1';
 const old={jobsCount:1,recentJobsCount:2,nextJobsResetAt:'stored-deadline'};
 const first={level:2,progress:100,requiredReputation:200,isLevelLocked:false,isMaxLevel:false};
 f.seed({[summaryKey]:old,marketData:{jobs:[],recentJobs:[],nextJobsResetAt:'other-deadline',reputation:first}});
 assert.deepEqual((await f.store.get(summaryKey))[summaryKey],{...old,reputation:first});
 assert.equal(f.stats.rawGets,2);
 assert.equal(f.stats.rawSets,0);
 assert.deepEqual(f.data[f.key(summaryKey)],old);
 assert.deepEqual((await f.store.get(summaryKey))[summaryKey],{...old,reputation:first});
 assert.equal(f.stats.rawGets,3);
 f.change();
 f.seed({[summaryKey]:old,marketData:{reputation:{...first,progress:0}}});
 assert.equal((await f.store.get(summaryKey))[summaryKey].reputation.progress,0);
 assert.equal(f.stats.rawGets,5);
 assert.equal(f.stats.rawSets,0);
 const fresh={...first,progress:113};
 await f.store.update('marketData',{reputation:fresh});
 assert.deepEqual((await f.store.get(summaryKey))[summaryKey].reputation,fresh);
 assert.equal(f.stats.rawGets,7);
});
test('a full market and its legacy summary use the same storage snapshot',async()=>{
 const f=bridge(),summary='marketDataSummaryV1';
 f.seed({[summary]:{jobsCount:2},marketData:{reputation:{level:3,progress:17}}});
 const release=f.holdNextRead(),pending=f.store.get(['marketData',summary]);
 await flush();
 f.seed({marketData:{reputation:{level:3,progress:99}}});
 release();
 const result=await pending;
 assert.equal(result.marketData.reputation.progress,17);
 assert.equal(result[summary].reputation.progress,17);
 assert.equal(f.stats.rawGets,1);
 assert.equal(f.stats.rawSets,0);
});
test('different guarded reads share only the outstanding legacy market hydration',async()=>{
 const f=bridge(),summary='marketDataSummaryV1';
 f.seed({[summary]:{jobsCount:2},marketData:{reputation:{level:3,progress:17}},marker:'second reader'});
 const [a,b]=await Promise.all([f.store.get(summary),f.store.get([summary,'marker'])]);
 assert.equal(a[summary].reputation.progress,17);
 assert.equal(b[summary].reputation.progress,17);
 assert.equal(b.marker,'second reader');
 assert.equal(f.stats.messages.filter(m=>m.op==='get').length,2);
 assert.equal(f.stats.rawGets,3);
 assert.equal(f.stats.rawSets,0);
});
test('an account market update invalidates only its own legacy hydration',async()=>{
 const f=bridge(),home='marketDataSummaryV1',dark='darkMarketDataSummaryV1';
 f.seed({[home]:{jobsCount:2},[dark]:{jobsCount:1},
  marketData:{reputation:{level:3,progress:17}},darkMarketData:{reputation:{level:2,progress:9}}});
 await f.store.get([home,dark]);
 const raw=f.background.chrome.storage.local,read=raw.get,requested=[];
 raw.get=keys=>{requested.push(Array.from(keys));return read(keys);};
 f.seed({marketData:{reputation:{level:3,progress:22}}});
 await f.emit({[f.key('marketData')]:{newValue:{reputation:{level:3,progress:22}}}});
 const updated=await f.store.get([home,dark]);
 assert.equal(updated[home].reputation.progress,22);
 assert.equal(updated[dark].reputation.progress,9);
 assert.deepEqual(requested[1],[f.key('marketData')]);
});
test('a new legacy hydration started after a market change keeps its result when the old one finishes',async()=>{
 const f=bridge(),summary='marketDataSummaryV1';
 f.seed({[summary]:{jobsCount:2},marketData:{reputation:{level:3,progress:17}}});
 const raw=f.background.chrome.storage.local,read=raw.get,sourceKey=f.key('marketData');
 let release;
 raw.get=keys=>{
  if(!release&&keys.length===1&&keys[0]===sourceKey)release=f.holdNextRead();
  return read(keys);
 };
 const older=f.store.get(summary);
 await flush();
 assert.equal(typeof release,'function');
 const newValue={reputation:{level:3,progress:22}};
 f.seed({marketData:newValue});
 await f.emit({[sourceKey]:{newValue}});
 assert.equal((await f.store.get(summary))[summary].reputation.progress,22);
 release();
 assert.equal((await older)[summary].reputation.progress,17);
 const before=f.stats.rawGets;
 assert.equal((await f.store.get(summary))[summary].reputation.progress,22);
 assert.equal(f.stats.rawGets,before+1);
});
test('an outstanding legacy hydration cannot cross an account and document change',async()=>{
 const f=bridge(),summary='marketDataSummaryV1';
 f.seed({[summary]:{jobsCount:2},marketData:{reputation:{level:3,progress:17}}});
 const raw=f.background.chrome.storage.local,read=raw.get,formerKey=f.key('marketData');
 let release;
 raw.get=keys=>{
  if(!release&&keys.length===1&&keys[0]===formerKey)release=f.holdNextRead();
  return read(keys);
 };
 const pending=f.store.get(summary);
 await flush();
 assert.equal(typeof release,'function');
 f.change();
 f.seed({[summary]:{jobsCount:1},marketData:{reputation:{level:4,progress:88}}});
 assert.equal((await f.store.get(summary))[summary].reputation.progress,88);
 release();
 await assert.rejects(pending);
 const before=f.stats.rawGets;
 assert.equal((await f.store.get(summary))[summary].reputation.progress,88);
 assert.equal(f.stats.rawGets,before+1);
});
test('removing a market cache removes its derived summary without removing account preferences',async()=>{const f=bridge();await f.store.set({marketData:{jobs:[]},autoSendMerc:{enabled:true,maxMercCost:1234}});await f.store.remove('marketData');assert.equal(f.data[f.key('marketData')],undefined);assert.equal(f.data[f.key('marketDataSummaryV1')],undefined);assert.equal(f.data[f.key('autoSendMerc')].maxMercCost,1234);});
test('warm view reads reuse large inventories and transfer no complete market job list',async()=>{const f=bridge();seedLarge(f);const client=f.makeClient();await client.read();assert.equal(f.stats.messages.filter(m=>m.op==='get').length,1);assert.equal(f.stats.rawGets,2);f.resetStats();const views=await Promise.all([client.read().catch(e=>e),client.read()]);assert.equal(views[1].loadout.software.length,100);assert.ok(f.stats.messages.filter(m=>m.op==='get').every(m=>!m.value.includes('marketData')&&!m.value.includes('loadoutData')));assert.ok(f.stats.replyBytes<4000);});
test('a drone cache change reuses equipment projections and only fetches the affected heavy field',async()=>{
 const f=bridge();
 seedLarge(f);
 const client=f.makeClient(),first=await client.read();
 f.seed({droneData:{drone:{id:'new-drone'}},droneDataUpdatedAt:2});
 await f.emit({[f.key('droneDataUpdatedAt')]:{oldValue:1,newValue:2}});
 f.resetStats();
 const view=await client.read();
 assert.equal(view.droneAvailable,true);
 assert.equal(view.loadout.software,first.loadout.software);
 const requests=f.stats.messages.filter(m=>m.op==='get');
 assert.equal(requests.length,1);
 assert.ok(requests[0].value.includes('droneData'));
 assert.ok(!requests[0].value.includes('loadoutData'));
 assert.ok(!requests[0].value.includes('mercenariesData'));
 assert.ok(f.stats.replyBytes<4000);
});
test('a timestamp change without a notification rereads its own field and clears the old value',async()=>{
 const f=bridge();
 seedLarge(f);
 const client=f.makeClient(),first=await client.read();
 f.seed({droneData:{drone:{id:'old-drone'}},droneDataUpdatedAt:2});
 assert.equal((await client.read()).droneAvailable,true);
 delete f.data[f.key('droneData')];
 f.seed({droneDataUpdatedAt:3});
 f.resetStats();
 const view=await client.read();
 assert.equal(view.readStatus.drone,'unread');
 assert.equal(view.loadout.software,first.loadout.software);
 assert.deepEqual(f.stats.messages.filter(m=>m.op==='get').at(-1).value,['droneData']);
});
test('a cache change during reads rechecks the changed field before rendering',async()=>{
 const f=bridge();
 seedLarge(f);
 const client=f.makeClient();
 await client.read();
 const release=f.holdNextRead(),pending=client.read();
 await flush();
 f.seed({loadoutData:{ownedSoftware:[{id:'changed',name:'Changed software'}]},loadoutUpdatedAt:2});
 await f.emit({[f.key('loadoutData')]:{newValue:{ownedSoftware:[]}}});
 release();
 const view=await pending;
 assert.equal(view.loadout.software[0].id,'changed');
 assert.deepEqual(f.stats.messages.filter(m=>m.op==='get').at(-1).value,['loadoutData','loadoutUpdatedAt','loadoutError']);
});
test('inventory storage events invalidate the warm view immediately and settings are always read fresh',async()=>{const f=bridge();seedLarge(f);const client=f.makeClient();await client.read();await f.store.set({loadoutData:{ownedSoftware:[{id:'new',name:'New software'}]},loadoutUpdatedAt:2,autoSendMerc:{enabled:false,maxMercCost:9000}});await flush();const view=await client.read();assert.equal(view.loadout.software[0].id,'new');assert.equal(view.merc.maxMercCost,9000);});
test('a new document never reuses a previous account inventory or logs',async()=>{const f=bridge();seedLarge(f);const client=f.makeClient();await client.read();f.change();f.seed({loadoutData:{ownedSoftware:[{id:'other',name:'Other account'}]},loadoutUpdatedAt:1});const view=await client.read();assert.equal(view.scope.documentId,'doc-b');assert.equal(view.loadout.software.length,1);assert.equal(view.loadout.software[0].id,'other');});
test('a long task renews only on its valid ticket and cannot revive an expired lease',()=>{let at=0;const c=vm.createContext({});vm.runInContext(src('network-coordinator.js'),c);const states=[],q=c.Cor3NetworkCoordinator.create({scope:()=>({accountId:'a',documentId:'d'}),allowed:()=>true,now:()=>at,ttlMs:5000,onChange:s=>states.push(s)});let task;q.enqueue('auto-jobs',t=>task=t);for(at=100;at<=20000;at+=100){assert.equal(task.renew(),true);q.pump();assert.equal(q.snapshot().blocked,null);}assert.ok(states.length<12);at=30000;q.pump();assert.equal(task.renew(),false);assert.equal(q.snapshot().blocked,'lease-expired');});
test('burst logs persist the latest complete redacted ring rather than every growing snapshot',async()=>{const c=vm.createContext({});vm.runInContext(src('run-log.js'),c);let at=0;const saved=[],log=c.Cor3RunLog.create({scope:()=>({accountId:'a',documentId:'d'}),now:()=>at,sink:p=>saved.push(p)});for(let i=0;i<150;i++){at+=2000;log.log('queue.started','start',{token:'synthetic-secret',step:i});}await log.flush();assert.equal(saved.length,1);assert.equal(saved[0].entries.length,120);assert.ok(!JSON.stringify(saved).includes('synthetic-secret'));assert.equal(log.stats().coalesced,149);});
test('same-code diagnostics from different markets remain visible within one second',async()=>{const c=vm.createContext({});vm.runInContext(src('run-log.js'),c);const log=c.Cor3RunLog.create({scope:()=>({accountId:'a',documentId:'d'})});log.log('read.partial','failed',{market:'home'});log.log('read.partial','failed',{market:'dark'});assert.equal(log.snapshot().length,2);await log.flush();});
test('log persistence recovers from a rejected sink and discards old-document pending work',async()=>{const c=vm.createContext({});vm.runInContext(src('run-log.js'),c);let fail=true,scope={accountId:'a',documentId:'d'};const saved=[],log=c.Cor3RunLog.create({scope:()=>scope,sink:p=>{if(fail){fail=false;throw Error('quota');}saved.push(p);}});log.log('read.partial','first');await log.flush();log.log('read.partial','second');await log.flush();assert.equal(saved.length,1);log.log('read.partial','third');scope={accountId:'b',documentId:'e'};await log.flush();assert.equal(saved.length,1);assert.equal(log.stats().discarded,2);});
test('a slow log sink has bounded pending work and flush observes the latest snapshot',async()=>{const c=vm.createContext({});vm.runInContext(src('run-log.js'),c);let release,at=0;const saved=[],log=c.Cor3RunLog.create({scope:()=>({accountId:'a',documentId:'d'}),now:()=>++at,sink:async p=>{saved.push(p);if(saved.length===1)await new Promise(r=>release=r);}});log.log('page.ready','initial');await flush();for(let i=0;i<100;i++)log.log('read.partial','step '+i);assert.equal(saved.length,1);release();await log.flush();assert.equal(saved.length,2);assert.equal(saved[1].entries.at(-1).message,'step 99');});
test('an early renewal extends the actual expiry even when its redundant publication is suppressed',()=>{const c=vm.createContext({});vm.runInContext(src('network-coordinator.js'),c);let at=0,task;const q=c.Cor3NetworkCoordinator.create({scope:()=>({accountId:'a',documentId:'d'}),allowed:()=>true,now:()=>at,ttlMs:5000});q.enqueue('auto-jobs',t=>task=t);at=1000;assert.equal(task.renew(),true);assert.equal(q.snapshot().lease.expiresAt,6000);at=5500;q.pump();assert.equal(q.snapshot().blocked,null);});
test('queue wakeups stop when idle and follow waiting work or the exact lease deadline',()=>{
 const c=vm.createContext({});
 vm.runInContext(src('network-coordinator.js'),c);
 let at=0,blocked=true,task;
 const q=c.Cor3NetworkCoordinator.create({scope:()=>({accountId:'a',documentId:'d'}),allowed:()=>true,blocked:()=>blocked,now:()=>at,ttlMs:5000});
 assert.equal(q.nextPumpDelay(),null);
 q.enqueue('auto-jobs',t=>task=t);
 assert.equal(q.nextPumpDelay(),1000);
 blocked=false;q.pump();
 assert.equal(q.nextPumpDelay(),5000);
 at=4000;task.renew();
 assert.equal(q.nextPumpDelay(),5000);
 at=9000;q.pump();
 assert.equal(q.snapshot().blocked,'lease-expired');
 assert.equal(q.nextPumpDelay(),null);
 task.finish();
 assert.equal(q.nextPumpDelay(),null);
});
test('a passive queue snapshot samples time once at the lease boundary',()=>{
 const c=vm.createContext({});vm.runInContext(src('network-coordinator.js'),c);
 let at=10000;
 const queue=c.Cor3NetworkCoordinator.create({scope:()=>({accountId:'FREEL_FF000009-0009',documentId:'doc'}),allowed:()=>true,now:()=>at++,ttlMs:5000});
 queue.enqueue('initial-fetch',()=>{});at=queue.snapshot().lease.expiresAt-1;
 const before=queue.snapshot();assert.equal(before.lease.expired,before.updatedAt>=before.lease.expiresAt);
 const after=queue.snapshot();assert.equal(after.lease.expired,true);
 assert.equal(after.updatedAt,before.updatedAt+1);
});
test('idle market clock checks keep accurate deadlines without writing each heartbeat',async()=>{const c=vm.createContext({});vm.runInContext(src('market-refresh-clock.js'),c);let at=1800000000000;const data={autoUpdateMarkets:true},writes=[];for(const k of ['marketData','darkMarketData','soyuzMarketData','usolMarketData']){data[k+'SummaryV1']={nextJobsResetAt:new Date(at+7200000).toISOString()};data[k+'UpdatedAt']=at;}const clock=c.Cor3MarketClockFactory.create({scope:()=>({accountId:'a',documentId:'d'}),allowed:()=>true,busy:()=>false,read:async()=>structuredClone(data),write:async s=>{data.marketRefreshClockV1=s;writes.push(s);},enqueue:()=>assert.fail('not due'),now:()=>at});for(let i=0;i<20;i++){await clock.tick();at+=30000;}assert.equal(writes.length,1);});
test('the clock detects a backward jump between sparse checkpoints',async()=>{const c=vm.createContext({});vm.runInContext(src('market-refresh-clock.js'),c);let at=1800000000000;const data={},writes=[];for(const k of ['marketData','darkMarketData','soyuzMarketData','usolMarketData'])data[k+'SummaryV1']={nextJobsResetAt:new Date(at+7200000).toISOString()};const clock=c.Cor3MarketClockFactory.create({scope:()=>({accountId:'a',documentId:'d'}),allowed:()=>true,busy:()=>false,read:async()=>data,write:async s=>{data.marketRefreshClockV1=s;writes.push(s);},enqueue(){},now:()=>at});await clock.tick();at+=300000;await clock.tick();at-=180000;await clock.tick();assert.equal(writes.at(-1).reason,'clock-backward');});

test('unrelated account and browser preference changes do not start a scope probe',async()=>{
 const f=bridge();const seen=[];f.store.onChanged.addListener(event=>seen.push(event));
 await f.emit({'center:FREEL_FF00000C-000C:panelOpen':{newValue:true},cor3RelayUiLanguage:{newValue:'en'}});
 assert.equal(f.stats.messages.length,0);assert.equal(seen.length,0);
 await f.emit({[f.key('panelOpen')]:{newValue:true}});
 assert.equal(f.stats.messages.filter(m=>m.op==='scope').length,1);assert.equal(seen.length,1);
});

test('concurrent log writers open one database and an obsolete close cannot evict its replacement',async()=>{
 const opens=[];
 const c={indexedDB:{open(){const request={};opens.push(request);return request;}},console:{log(){}}};
 vm.runInNewContext(src('ws-messages.js'),c);
 const burst=Array.from({length:20},()=>c._wsOpenDb());assert.equal(opens.length,1);
 const fake=()=>({objectStoreNames:{contains:()=>true},close(){}});
 const a=fake();opens[0].onsuccess({target:{result:a}});assert.ok((await Promise.all(burst)).every(db=>db===a));
 a.onversionchange();const failed=c._wsOpenDb();opens[1].onerror({target:{error:Error('database busy')}});await assert.rejects(failed);
 const next=c._wsOpenDb(),b=fake();opens[2].onsuccess({target:{result:b}});await next;
 a.onclose();assert.equal(await c._wsOpenDb(),b);assert.equal(opens.length,3);
});

test('an idle background queue needs no DOM busy checks on the heartbeat',()=>{
 const c=vm.createContext({});vm.runInContext(src('network-coordinator.js'),c);
 let scans=0,started=false,busy=true;
 const q=c.Cor3NetworkCoordinator.create({scope:()=>({accountId:'a',documentId:'d'}),allowed:()=>true,blocked:()=>{scans++;return busy;}});
 for(let i=0;i<86400;i++)q.pump();
 assert.equal(scans,0);
 q.enqueue('initial-fetch',()=>{started=true});assert.equal(started,false);
 busy=false;q.pump();assert.equal(started,true);
});
for(const script of ['auto-job-solver.js','auto-valuable-seller.js']){
 test(script+' waits without spinning and cancels the timer on a matching event',async()=>{
  let time=0,id=0;const timers=new Map(),listeners=new Set();
  const origin='https://fixture.invalid',window={addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn)};
  const c=vm.createContext({Date:{now:()=>time},window,location:{origin},
   setTimeout:(fn,ms)=>{assert.ok(ms>0);timers.set(++id,{fn,ms});return id;},clearTimeout:key=>timers.delete(key)});
  const body=src(script);vm.runInContext(body.slice(body.indexOf('  function safeTimeout('),body.indexOf('  function createLogger(')),c);
  const result=c.createWaitForEvent(()=>false)('ack',120);
  assert.equal([...timers.values()][0].ms,120);assert.equal(timers.size,1);
  for(const fn of listeners)fn({source:{},origin,data:{type:'ack'}});
  for(const fn of listeners)fn({source:window,origin:'https://other.invalid',data:{type:'ack'}});
  assert.equal(listeners.size,1);assert.equal(timers.size,1);
  for(const fn of listeners)fn({source:window,origin,data:{type:'ack'}});
  assert.equal((await result).type,'ack');assert.equal(timers.size,0);assert.equal(listeners.size,0);
  let stopped=false;
  const waiting=c.createDelay(()=>stopped)(8000);const timer=[...timers.values()][0];
  assert.equal(timer.ms,1000);stopped=true;time=3600000;timer.fn();
  await assert.rejects(waiting,/Aborted/);
 });
}

test('concurrent console writers append atomically and keep a usable delta after history rolls over', async () => {
 const f=bridge(), timestamp=new Date().toISOString();
 const row=(args,source='content')=>({level:'log',source,timestamp,args});
 f.seed({cor3_console_logs:Array.from({length:5000},()=>row('old'))});
 await Promise.all([
  f.store.appendConsole([row('first','background')]),
  f.store.appendConsole([row('second','popup'),row('third','popup')])
 ]);
 const all=await f.store.get('cor3_console_logs');
 const rows=all.cor3_console_logs;
 assert.equal(rows.length,5000);
 assert.deepEqual(Array.from(rows.slice(-3),r=>r.args),['first','second','third']);
 assert.equal(rows.at(-1).batchSize,2);
 await assert.rejects(f.store.appendConsole([row('x'.repeat(2049))]));
});
test('scoped diagnostics hide credentials embedded in HTTP and WebSocket URLs',()=>{
 const c=vm.createContext({});vm.runInContext(src('run-log.js'),c);
 const log=c.Cor3RunLog;
 const urls=['https://operator:fixture%3Asecret@invalid.example:443/path','wss://runner:fixture-password@invalid.example/channel'];
 assert.equal(log.text(urls[0]),'https://[REDACTED]@invalid.example:443/path');
 assert.equal(log.diagnosticMessage(JSON.stringify({endpoint:urls[1]})),'{"endpoint":"wss://[REDACTED]@invalid.example/channel"}');
 assert.equal(log.text('https://invalid.example:443/path'),'https://invalid.example:443/path');
});
test('console appends and reads redact credential headers and legacy account rows', async () => {
 const f=bridge(),timestamp=new Date().toISOString(),row=args=>({timestamp,level:'log',source:'content',args});
 f.seed({cor3_console_logs:[row('Cookie: item=legacy-private; other=legacy-tail')]});
 const delivered=[];
 f.store.onChanged.addListener(event=>delivered.push(event.cor3_console_logs));
 await f.store.appendConsole([row('Authorization: Basic append-private'),row('ordinary diagnostic')]);
 await flush();
 const saved=f.data[f.key('cor3_console_logs')];
 assert.equal(saved.at(-2).args,'Authorization: [REDACTED]');
 const read=await f.store.get('cor3_console_logs');
 assert.deepEqual(Array.from(read.cor3_console_logs,x=>x.args),['Cookie: [REDACTED]','Authorization: [REDACTED]','ordinary diagnostic']);
 assert.equal(delivered[0].oldValue[0].args,'Cookie: [REDACTED]');
 assert.equal(delivered[0].newValue[0].args,'Cookie: [REDACTED]');
 await assert.rejects(f.store.set({cor3_console_logs:[]}));
 await assert.rejects(f.store.update('cor3_console_logs',{rows:[]}));
 await f.store.remove('cor3_console_logs');
 assert.equal(f.data[f.key('cor3_console_logs')],undefined);
});
test('a stalled console sink retains a bounded tail and cannot flush it into a different account', async () => {
 const timers=new Map(), batches=[]; let seq=0, account='a', release;
 const c=vm.createContext({chrome:{storage:{local:{}}},location:{protocol:'chrome-extension:'},console:{log(){},warn(){},error(){}},
  Cor3CenterIdentity:{snapshot:()=>({accountId:account,documentId:'doc'})},
  Cor3CenterStore:{appendConsole(batch){batches.push(batch);return new Promise(r=>{release=r});}},
  setTimeout(fn){timers.set(++seq,fn);return seq;}});
 vm.runInContext(src('run-log.js'),c);
 vm.runInContext(src('console-logger.js'),c);
 const tick=async()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn();}await flush();};
 c.console.log('first');await tick();
 for(let i=0;i<4000;i++)c.console.log(i);
 assert.equal(timers.size,0);
 release();await flush();await tick();
 assert.equal(batches.length,2);
 assert.equal(batches[1].length,128);
 assert.ok(Number(batches[1][0].args)>=3488);
 account='b';c.console.log('new account');
 release();await flush();await tick();
 assert.deepEqual(Array.from(batches[2],r=>r.args),['new account']);
 release();await flush();
});
test('the console keeps the existing output and never stores raw values without the redactor',async()=>{
 const timers=[],batches=[],original=[];
 const c=vm.createContext({chrome:{storage:{local:{}}},location:{protocol:'chrome-extension:'},
  console:{log:value=>original.push(value),warn(){},error(){}},
  Cor3CenterIdentity:{snapshot:()=>({accountId:'a',documentId:'doc'})},
  Cor3CenterStore:{appendConsole(batch){batches.push(batch);}},
  setTimeout:fn=>timers.push(fn)});
 vm.runInContext(src('console-logger.js'),c);
 c.console.log('sensitive-fixture');
 timers.shift()();
 await flush();
 assert.equal(original[0],'sensitive-fixture');
 assert.equal(batches[0][0].args,'[Log redaction unavailable]');
});

test('overlapping error writers keep both entries, scrub historical rows and preserve account scope',async()=>{
 const f=bridge();
 f.seed({cor3_errors:[{message:'old token=fixture-private-history'}]});
 const visible=[];
 f.store.onChanged.addListener(change=>{if(change.cor3_errors)visible.push(change.cor3_errors);});
 await Promise.all([f.store.appendError({message:'first cookie=fixture-private-first'}),f.background.Cor3CenterStore.appendError({message:'second',context:{clientSecret:'fixture-private-second'}})]);
 await flush();
 const rows=(await f.store.get('cor3_errors')).cor3_errors;
 assert.equal(rows.length,3);
 assert.ok(rows.some(row=>row.message.startsWith('first')));
 assert.ok(rows.some(row=>row.message==='second'));
 assert.doesNotMatch(JSON.stringify([rows,visible]),/fixture-private/);
 f.change();
 assert.equal((await f.store.get('cor3_errors')).cor3_errors,undefined);
});

test('a blocked diagnostic database settles writers without opening another request before recovery',async()=>{
 const requests=[];
 const box={indexedDB:{open(){const req={};requests.push(req);return req;}},console:{log(){}}};
 vm.runInNewContext(src('ws-messages.js'),box);
 const first=box._wsOpenDb();
 requests[0].onblocked();
 await assert.rejects(first,/upgrade blocked/);
 await assert.rejects(box._wsOpenDb(),/upgrade blocked/);
 assert.equal(requests.length,1);
 const db={objectStoreNames:{contains:()=>true}};
 requests[0].onsuccess({target:{result:db}});
 assert.equal(await box._wsOpenDb(),db);
});

test('diagnostic writers bound queued records and never store a raw message without the sanitizer',async()=>{
 const requests=[], added=[];
 let prepared=0;
 const box={indexedDB:{open(){const req={};requests.push(req);return req;}},console:{log(){}},
  Cor3RunLog:{diagnosticMessage(){prepared++;return 'x'.repeat(10000);}}};
 vm.runInNewContext(src('ws-messages.js'),box);
 const burst=Array.from({length:140},()=>box.cor3LogWsMessage('received','example data'));
 assert.equal(prepared,128);
 assert.equal(requests.length,1);
 requests[0].onblocked();
 await Promise.all(burst);
 const db={objectStoreNames:{contains:()=>true},transaction(store){
  const tx={objectStore:()=>({add(entry){added.push({store,entry});}})};
  queueMicrotask(()=>tx.oncomplete?.());
  return tx;
 }};
 requests[0].onsuccess({target:{result:db}});
 await box.cor3LogWsMessage('received','sample');
 delete box.Cor3RunLog;
 await box.cor3LogEntry('error-logs','synthetic raw data','unexpected');
 await box.cor3LogWsMessage('custom label','discard');
 assert.equal(added.length,2);
 assert.equal(added[0].entry.message.length,8192);
 assert.equal(added[0].entry.direction,'received');
 assert.equal(added[1].entry.message,'[Log redaction unavailable]');
 assert.equal(added[1].entry.level,'info');
});

test('page diagnostics post only the sanitized message to the current origin',()=>{
 const posted=[];
 const box={location:{origin:'https://cor3.gg'},window:{postMessage:(message,origin)=>posted.push({message,origin})}};
 const source=src('content-early.js');
 vm.runInNewContext(source.slice(source.indexOf('  function publishWsDiagnostic('),source.indexOf('  const marketReadRequests')),box);
 box.publishWsDiagnostic('received','fixture original');
 assert.equal(posted.length,0);
 box.Cor3RunLog={diagnosticMessage:()=> 'fixture safe'};
 box.publishWsDiagnostic('received','fixture original');
 assert.deepEqual(JSON.parse(JSON.stringify(posted)),[{message:{type:'COR3_WS_LOG',direction:'received',message:'fixture safe'},origin:'https://cor3.gg'}]);
 box.Cor3RunLog={diagnosticMessage:()=>{throw Error('fixture failure');}};
 assert.doesNotThrow(()=>box.publishWsDiagnostic('received','fixture original'));
 assert.equal(posted.length,1);
});

test('a read-only decision projection considers only own data and bounds the entire observation',()=>{
 const box={};
 vm.runInNewContext(src('full-effect-projection.js'),box);
 const project=box.Cor3FullEffectProjection.project;
 const row={id:'first',selectedOption:null,isResolved:false,notes:'keep private'};
 const inherited=Object.assign(Object.create({messages:[row]}),{id:'old'});
 assert.equal(project('expeditions',{data:[inherited]}),null);
 const observation=project('expeditions',{data:[{id:'current',messages:[row]}]});
 assert.deepEqual(JSON.parse(JSON.stringify(observation.data)),{
  decisions:[{expeditionId:'current',messageId:'first',selectedOption:null,resolved:false}]
 });
 const oversized=Array.from({length:9},(_,n)=>({id:'fixture-'+n,messages:Array(1000).fill(null)}));
 oversized[0].messages[0]=row;
 assert.equal(project('expeditions',{data:oversized}),null);
});

test('MessagePack wrappers agree on supported views and reject unowned packet headers',async()=>{
 const c=vm.createContext({ArrayBuffer,DataView,Uint8Array,Blob,console:{log(){}}});
 c.window=c.self=c;
 vm.runInContext(src('notepack.min.js'),c);
 vm.runInContext(src('msgpack-codec.js'),c);
 const codec=c.__cor3MsgpackCodec;
 const sample='42/fixture,5["notice",{"count":3}]';
 const packet=codec.stringToPacketBuffer(sample);
 for(const input of [packet,new DataView(packet),new Blob([packet])]){
  assert.equal(codec.isBinary(input),true);
  assert.equal(codec.packetToString(await codec.decodeBinaryPacketAsync(input)),sample);
 }
 const failure=codec.decodeBinaryPacketAsync('unsupported type');
 await assert.rejects(failure,/Unsupported binary type/);
 assert.equal(codec.packetToString(Object.create({type:2,data:['notice']})),null);
 assert.equal(codec.packetToString(Object.assign(Object.create({data:['notice']}),{type:2})),null);
});

test('retained map parsers ignore malformed rows and inherited names in read-only state',()=>{
 for(const file of ['auto-job-solver.js','auto-valuable-seller.js']){
  const body=src(file),start=body.indexOf('  function ServerMap() {'),end=body.indexOf('  var FALLBACK_',start);
  const box=vm.createContext({HOME_SERVER_ID:'fixture-home'});
  vm.runInContext(body.slice(start,end),box);
  const map=new box.ServerMap();
  map.update({servers:[null,{id:'fixture-home',serverName:'Home Server'},{id:'fixture-room',serverName:'Room'}],
   connections:[null,{serverA:'fixture-home',serverB:'fixture-room'}]});
  assert.equal(map.getServer('constructor'),null);
  assert.equal(map.getServer('fixture-room').name,'Room');
 }
});
test('an ownership acknowledgement in a different slot stops before any later loadout mutation',async()=>{
 const box=vm.createContext({});
 vm.runInContext(src('loadout-algorithms.js'),box);
 const equippedHardware=Object.fromEntries(['cpu','gpu','ram','psu'].map(slot=>[slot,{id:slot,category:slot.toUpperCase(),name:slot,specs:{}}]));
 const next={id:'new-cpu',category:'CPU',name:'Second',specs:{}};
 const first={equippedHardware,ownedHardware:[...Object.values(equippedHardware),next],ownedSoftware:[],equippedSoftware:[]};
 const calls=[];
 const ports={allowed:()=>true,read:async()=>first,sleep:async()=>{},command:async step=>{calls.push(step);return {data:{equippedHardware:{...equippedHardware,gpu:next},equippedSoftware:[]}};}};
 await assert.rejects(box.Cor3LoadoutAlgorithms.executeOwned({...equippedHardware,cpu:next},[],ports),/LOADOUT_STEP_UNCONFIRMED/);
 assert.equal(calls.length,1);assert.equal(calls[0].slot,'cpu');
});

test('stored legacy, current solver statuses and emitted changes use the same safe shape',async()=>{
 const f=bridge(),type='simpleDecryptSolverStatus';
 f.seed({[type]:{message:'token=fixture-old-secret',unexpected:'ignored',level:7}});
 const legacy=(await f.store.get(type))[type];
 assert.equal(legacy.level,'info');
 assert.doesNotMatch(JSON.stringify(legacy),/fixture-old-secret|unexpected/);
 const values=[];
 f.store.onChanged.addListener(change=>values.push(change[type]));
 await f.store.set({[type]:{message:'Bearer fixture-new-secret '+ 'a'.repeat(1000),level:'success',timestamp:17,unexpected:true}});
 await flush();
 const raw=f.data[f.key(type)];
 assert.equal(raw.message.length,240);
 assert.equal(raw.level,'success');
 assert.equal(raw.timestamp,17);
 assert.doesNotMatch(JSON.stringify([raw,values]),/fixture-\w+-secret|unexpected/);
});

test('legacy console metadata and interrupted quoted credentials never reach scoped log readers',async()=>{
 const f=bridge(),timestamp=new Date().toISOString();
 f.seed({cor3_console_logs:[
  {timestamp:'Bearer fixture-bad-timestamp',source:'content',level:'log',args:'fixture'},
  {timestamp,source:'token=fixture-bad-source',level:'log',args:'fixture'},
  {timestamp,source:'content',level:'token=fixture-bad-level',args:'fixture'},
  {timestamp,source:'content',level:'log',args:'token="fixture-quoted secret-tail'}
 ]});
 const rows=(await f.store.get('cor3_console_logs')).cor3_console_logs;
 assert.equal(rows.length,1);
 assert.doesNotMatch(JSON.stringify(rows),/fixture-bad|secret-tail/);
 const logger=f.background.Cor3RunLog;
 assert.equal(logger.text('token="fixture-quoted secret-tail\nhealthy'), 'token="[REDACTED]"\nhealthy');
 assert.equal(logger.text('secret="quoted value" next=keep'), 'secret="[REDACTED]" next=keep');
});
