import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const load=name=>readFileSync(new URL('../extension/'+name,import.meta.url),'utf8');
const js=load('stash-rental.js'), NOW=Date.parse('2026-09-04T09:00:00Z');
const items=(...temporary)=>({specialists:[{specialistType:'ENGINEER',temporary}]});
const offer=(level,credits=500)=>({level,bonusSlots:level*10,owned:false,prices:[{id:'barter',items:[1]},{id:'cr-'+level,credits}]});
const grace=(level=2)=>({...offer(level),owned:true,status:'IN_GRACE',expiresAt:(NOW-1000)/1000,gracePeriodEndAt:NOW+3600000});
const paid=(level=2)=>({...grace(level),expiresAt:new Date(NOW+86400000).toISOString(),gracePeriodEndAt:NOW+90000000,status:'ACTIVE'});
const turn=()=>new Promise(r=>setImmediate(r));
function setup(initial={}){
 const timers=new Set(),data={...initial},sent=[],tasks=[];
 const context=vm.createContext({setTimeout:(fn,delay)=>{const t={fn,delay};timers.add(t);return t;},clearTimeout:t=>timers.delete(t)});
 vm.runInContext(js,context);
 const core=context.Cor3StashRental;
 let enabled=true,busy=false,active=false,clock=NOW;
 const deps={allowed:()=>enabled,blocked:()=>busy,now:()=>clock,
  get:async keys=>Object.fromEntries(keys.map(k=>[k,data[k]])),set:async patch=>Object.assign(data,patch),post:m=>sent.push(m),
  enqueue(run){if(active)return 'already-running';active=true;let release;
   const task={valid:()=>active&&enabled,finish(){active=false;release?.();},onRelease(fn){release=fn;}};
   tasks.push(task);void run(task);return 'started';}};
 const agent=core.create(deps);
 return {core,agent,data,sent,timers,tasks,enabled:v=>enabled=v,busy:v=>busy=v,clock:v=>clock=v,active:()=>active,
  send:async(action,raw,failed=false)=>{agent.receive({action,requestId:sent.at(-1).requestId,data:raw,failed});await turn();},
  timeout:async d=>{const t=[...timers].find(t=>t.delay===d);assert.ok(t);t.fn();await turn();}};
}
test('highest live tier wins; grace renewals and larger CR-only offers stay separate',()=>{
 const {core}=setup();
 const view=core.catalog(items(paid(1),grace(),offer(1),offer(2),offer(3),{...offer(4),prices:[{id:'barter',credits:3,items:[1]}]}),NOW);
 assert.equal(view.current.level,2);
 assert.equal(view.current.until,NOW-1000);
 assert.equal(view.renewal.priceId,'cr-2');
 assert.deepEqual([...view.offers].map(x=>x.level),[3]);
 assert.equal(core.catalog(items(paid(2)),NOW).renewal,undefined);
 assert.equal(core.catalog(items({...grace(),expiresAt:NOW+9999}),NOW).renewal,undefined);
 assert.equal(core.catalog(items({...grace(),gracePeriodEndAt:NOW}),NOW).renewal,undefined);
 assert.equal(core.catalog(items({...grace(),prices:[]},offer(2)),NOW).renewal.credits,500);
 assert.equal(core.catalog(items(grace(),grace()),NOW).choices.length,0);
 assert.equal(core.catalog(items({...grace(),prices:[{id:'invalid',credits:-1}]}),NOW).choices.length,0);
 assert.equal(core.catalog(items({...grace(),level:null},offer(9)),NOW).choices.length,0);
 assert.equal(core.catalog(items({...offer(1),status:'LOCKED'}),NOW).choices.length,0);
});
test('automatic renewal never buys or upgrades and is opt-in; stale manual quote is refused',async()=>{
 const f=setup();
 await f.agent.check();assert.equal(f.sent.length,0);
 f.data.autoStashRenewEnabled=true;await f.agent.check();
 await f.send('get.state',items(offer(1)));
 assert.equal(f.sent.length,1);assert.equal(f.active(),false);
 const request=f.core.catalog(items(offer(1)),NOW).offers[0];
 assert.ok(f.agent.manual(request));
 assert.equal(f.agent.manual(request),false);
 await f.send('get.state',items(offer(1,900)));
 assert.equal(f.data.stashRentalIntentV1.status,'changed');
 assert.equal(f.sent.length,2);
 f.busy(true);assert.equal(f.agent.manual(request),false);
});
test('payment is reserved before posting and confirmed by a fresh paid term, never by a send or unrelated reply',async()=>{
 const f=setup({autoStashRenewEnabled:true});
 await f.agent.check();
 f.agent.receive({action:'get.state',requestId:500,data:items(grace())});await turn();assert.equal(f.sent.length,1);
 await f.send('get.state',items(grace(),offer(3)));
 assert.equal(f.data.stashRentalIntentV1.status,'waiting');
 assert.equal(f.sent[1].type,'COR3_PURCHASE_SPECIALIST');
 assert.equal(f.sent[1].level,2);
 await f.send('purchase',items(paid()));
 assert.equal(f.sent[2].type,'COR3_REQUEST_SPECIALISTS');assert.equal(f.data.stashRentalIntentV1.status,'waiting');
 await f.send('get.state',items(paid()));
 assert.equal(f.data.stashRentalIntentV1.status,'confirmed');assert.equal(f.sent.at(-1).type,'COR3_REQUEST_STASH');
 assert.equal(f.active(),false);
});
test('missing receipt survives a reload and repeated manual clicks can only re-read until reconciled',async()=>{
 const f=setup({autoStashRenewEnabled:true});await f.agent.check();
 await f.send('get.state',items(grace()));await f.timeout(4000);await f.timeout(8000);
 assert.equal(f.data.stashRentalIntentV1.status,'waiting');assert.equal(f.active(),false);
 const g=setup({...f.data,autoStashRenewEnabled:false});
 await g.agent.check();await g.send('get.state',items(grace()));
 assert.ok(g.agent.manual(g.data.stashRentalIntentV1.plan));
 await g.send('get.state',items(paid()));
 assert.equal(g.data.stashRentalIntentV1.status,'confirmed');
 assert.equal(g.sent.filter(m=>m.type==='COR3_PURCHASE_SPECIALIST').length,0);
});
test('turning off before the fresh state arrives cancels spending; reset ignores late state',async()=>{
 const f=setup({autoStashRenewEnabled:true});await f.agent.check();f.data.autoStashRenewEnabled=false;
 await f.send('get.state',items(grace()));assert.equal(f.sent.length,1);
 f.data.autoStashRenewEnabled=true;await f.agent.check();f.agent.reset();
 await f.send('get.state',items(grace()));assert.equal(f.sent.length,2);
 assert.equal(f.data.stashRentalIntentV1,undefined);
});
