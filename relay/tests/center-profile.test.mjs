import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../extension/center-profile.js',import.meta.url),'utf8');
const a='FREEL_FF000009-0009',b='FREEL_FF00000A-000A';
test('browser account persists across background recreation and refuses another account without overwriting it',async()=>{
 const data={},storage={async get(key){return {[key]:data[key]}},async set(v){Object.assign(data,v)}};const c={};vm.runInNewContext(src,c);
 const first=c.Cor3CenterProfileFactory.create(storage);let checks=0;const check=async()=>{checks++};
 await first.remember(a,check);assert.ok(checks>=5);
 const second=c.Cor3CenterProfileFactory.create(storage);assert.equal((await second.verify(a,check)).accountId,a);
 await assert.rejects(second.remember(b,check),{code:'CENTER_SAVED_ACCOUNT_MISMATCH'});
 assert.equal(data.cor3CenterBrowserAccount.accountId,a);
});
test('page revocation prevents persisting an unverified account',async()=>{
 const data={},storage={async get(){return {}},async set(v){Object.assign(data,v)}};const c={};vm.runInNewContext(src,c);
 await assert.rejects(c.Cor3CenterProfileFactory.create(storage).remember(a,async()=>{throw Error('stale page')}));assert.deepEqual(data,{});
});

test('a remembered account is checked once without another storage write or probe',async()=>{
 const data={cor3CenterBrowserAccount:{version:1,accountId:a}};
 let reads=0,checks=0;
 const storage={async get(key){reads++;return {[key]:data[key]}},async set(){assert.fail('existing preference must not be rewritten')}};
 const c={};vm.runInNewContext(src,c);
 await c.Cor3CenterProfileFactory.create(storage).remember(a,async()=>{checks++});
 assert.equal(reads,1);
 assert.equal(checks,2);
});
test('concurrent first saves cannot replace the account stored by an admitted predecessor',async()=>{
 const data={},writes=[];
 let enter,release;
 const entered=new Promise(resolve=>{enter=resolve});
 const wait=new Promise(resolve=>{release=resolve});
 const storage={
  async get(key){return {[key]:data[key]}},
  async set(values){
   writes.push(values.cor3CenterBrowserAccount.accountId);
   if(writes.length===1){enter();await wait;}
   Object.assign(data,values);
  }
 };
 const c={};vm.runInNewContext(src,c);
 const profile=c.Cor3CenterProfileFactory.create(storage);
 const first=profile.remember(a,async()=>{});
 await entered;
 const last=profile.remember(b,async()=>{});
 const rejected=assert.rejects(last,{code:'CENTER_SAVED_ACCOUNT_MISMATCH'});
 rejected.catch(()=>{});
 try{
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(writes,[a]);
 }finally{
  release();
  await Promise.allSettled([first,rejected]);
 }
 await first;
 await rejected;
 assert.equal(data.cor3CenterBrowserAccount.accountId,a);
});
