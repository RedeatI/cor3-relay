import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const c=vm.createContext({});
vm.runInContext(readFileSync(new URL('../extension/market-cleanup.js',import.meta.url),'utf8'),c);
const cleanup=c.Cor3MarketCleanup;
const when=Date.parse('2026-12-01T10:00:00Z');
const reset='2026-12-01T15:00:00Z';
const markets={home:{id:'m1',key:'marketData'},usol:{id:'m2',key:'usolMarketData'}};
const failed={id:'a',status:'FAILED'},expired={id:'b',status:'EXPIRED'};
const all={failed:true,expired:true};
const raw=(recentJobs=[failed,expired],jobs=[])=>({recentJobs,jobs,nextJobsResetAt:reset});
const requested=cleanup.eligible(raw(),'home','m1',all);
const ids=(jobs)=>Array.from(jobs,j=>j.jobId);
test('never infer dismissal from a clock, a held charge, a conflicting row or the wrong market',()=>{
 const history=[failed,failed,expired,{id:'c',status:'IN_PROGRESS',isExpired:true},{id:'d',status:'FAILED',marketId:'m2'},
  {id:'e',status:'FAILED',canClaim:true},{id:'f',status:'FAILED'},{id:'g',status:'EXPIRED'},
  {id:'h',status:'FAILED'},{id:'h',status:'COMPLETED'},{id:'i',status:'FAILED'},{id:'i',status:'EXPIRED'}];
 const data=raw(history,[{id:'g'}]);
 const held={autoJobsReceiptHoldsV1:[{id:'f'}],autoJobsUnconfirmedIds:['a']};
 assert.deepEqual(ids(cleanup.eligible(data,'home','m1',all,held)),['b']);
 assert.deepEqual(ids(cleanup.eligible(raw(),'home','m1',cleanup.flags({autoCleanupFailedJobsEnabled:true}))),['a']);
 assert.deepEqual(ids(cleanup.eligible(raw(),'home','m1',cleanup.flags({autoCleanupExpiredJobsEnabled:true}))),['b']);
 assert.deepEqual(ids(cleanup.eligible(raw(),'home','m1',all,{autoJobsDispatch:{jobIds:['b']}})),['a']);
});
function fixture(after){
 let now=when,reads=0,valid=true;
 const state={autoCleanupFailedJobsEnabled:true,autoCleanupExpiredJobsEnabled:true},sent=[];
 const deps={markets,documentId:'doc',valid:()=>valid,now:()=>now,
  get:async()=>state,set:async patch=>Object.assign(state,patch),
  read:async market=>{
   const md=reads++===0?raw():after;
   if(!md)return null;
   const proof={at:++now,jobsReadId:now,documentId:'doc',complete:true,status:'ok'};
   state.marketReadProofs={[market]:proof};
   state[markets[market].key]={...md,relayJobsReadId:now};
   return now;
  },
  dismiss:j=>{assert.ok(state.marketDismissPendingV1.some(p=>p.jobId===j.jobId));sent.push(j);},
  wait:async ms=>{now+=ms;}};
 return {deps,state,sent,stop:()=>{valid=false;}};
}
test('only absent rows in a second full snapshot of this market and reset count as cleared',async()=>{
 const f=fixture(raw([expired]));
 const result=await cleanup.run(requested,true,f.deps);
 assert.equal(result.submitted,2);assert.equal(result.cleared,1);assert.equal(result.outstanding,1);
 assert.deepEqual(ids(f.state.marketDismissPendingV1),['b']);
 assert.equal(f.state.marketData.recentJobs[0].id,'b');
 assert.equal(cleanup.eligible(raw([expired]),'home','m1',all,f.state,when+5000).length,0);
});
test('lost replies and a changed reset retain their holds and never edit the market cache',async()=>{
 for(const after of [null,{...raw([]),nextJobsResetAt:'2026-12-01T16:00:00Z'}]){
  const f=fixture(after);
  const result=await cleanup.run(requested,false,f.deps);
  assert.equal(result.cleared,0);assert.equal(result.outstanding,2);
  assert.equal(f.state.marketDismissPendingV1.length,2);
  if(!after)assert.deepEqual(f.state.marketData.recentJobs,[failed,expired]);
 }
});
test('stale market proof and disabling an option in flight stop new sends',async()=>{
 const f=fixture(raw([])),read=f.deps.read;
 f.deps.read=async key=>{const id=await read(key);f.state.marketReadProofs[key].documentId='prior';return id;};
 await cleanup.run(requested,true,f.deps);assert.equal(f.sent.length,0);
 const g=fixture(raw([]));g.deps.wait=async()=>{g.state.autoCleanupExpiredJobsEnabled=false;};
 await cleanup.run(requested,true,g.deps);assert.deepEqual(ids(g.sent),['a']);
});
