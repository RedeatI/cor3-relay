import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const context=vm.createContext({});
const source=name=>readFileSync(new URL('../extension/'+name+'.js',import.meta.url),'utf8');
vm.runInContext(source('job-resources'),context);
const api=context.Cor3GameTargets;
const job={jobId:'contract',serverId:'game-planet',marketKey:'home',takeConfirmed:true};
function play(options={}){
 const {key='files',targets=[],initial={data:{[key]:[]}},second=initial,valid=()=>true}=options;
 const found={data:{[key]:[{jobId:job.jobId,fileId:'token',seq:1,ip:'game-id'}]}};
 const calls=[];
 const run=()=>api.recover(job,key,initial,targets,{
  valid,read:async()=>{calls.push('read');return calls.length===1?second:found;},
  ready:async()=>{calls.push('ability');return options.ready!==false;},
  reserve:async()=>{calls.push('reserve');return options.reserve!==false;},
  search:async()=>{calls.push('search');return options.reply||{data:{found:[]}};},
  wait:async()=>calls.push('pause')
 });
 return {run,calls,initial,found};
}
test('the game task checks the target twice before one search, then reads it back',async()=>{
 for(const key of ['files','logs','ips']){
  const f=play({key});
  assert.equal(await f.run(),f.found);
  assert.deepEqual(f.calls,['read','ability','reserve','search','pause','read']);
 }
});
test('no action on a partial, erroneous, foreign, ambiguous or already resolved target list',async()=>{
 for(const initial of [{error:true,data:{files:[]}},{data:{files:[],partial:true}},{data:{files:[],hasMore:true}},
  {data:{files:[null]}},{data:{files:[{fileId:'f',jobId:'contract'}]}},{data:{files:[{fileId:'f',serverId:'other'}]}},
  {data:{serverId:'other',files:[]}},{data:{files:[{fileId:'target'}]}}]){
  const f=play({initial,targets:['target']});
  assert.equal(await f.run(),initial);
  assert.deepEqual(f.calls,[]);
 }
 for(const second of [{error:true},{data:{files:[{fileId:'f',jobId:'contract'}]}}]){
  const f=play({second});assert.equal(await f.run(),second.error?f.initial:second);assert.deepEqual(f.calls,['read']);
 }
});
test('stop, no equipment, duplicate reservations or inconclusive replies do not repeat searches',async()=>{
 for(const opt of [{ready:false},{reserve:false},{reply:{data:{}}},{reply:{error:true}},{reply:{data:{success:true,serverId:'elsewhere'}}}]){
  const f=play(opt);assert.equal(await f.run(),f.initial);
  assert.equal(f.calls.filter(x=>x==='search').length,opt.reply?1:0);
  assert.equal(f.calls.includes('pause'),false);
 }
 let n=0;
 const f=play({valid:()=>++n<4});await f.run();
 assert.deepEqual(f.calls,['read','ability','reserve']);
});
test('resource responses are isolated by browser, session, server, action and request lifetime',()=>{
 const socket={},posts=[],sent=[];
 let time=5000,gate='a';
 const t=api.transport({gate:()=>gate,post:r=>posts.push(r),now:()=>time,send:(m,admit)=>{
  if(!admit(socket))return false;sent.push(m);return true;
 }});
 const a='file.search-valuable',args={action:a,id:'3-7',serverId:'moon'};
 t.request({...args,action:'other'});t.request({...args,serverId:'moon/1'});assert.equal(sent.length,0);
 t.request(args);t.request({...args,id:'3-8'});assert.equal(sent.length,1);assert.equal(posts.pop().id,'3-8');
 t.observe(a,{data:{}},{});t.observe(a,{data:{serverId:'alien'}},socket);t.observe('get.files',{data:{}},socket);
 assert.equal(posts.length,0);
 t.observe(a,{data:{serverId:'moon',found:[]}},socket);t.observe(a,{data:{}},socket);
 assert.equal(posts.length,1);assert.equal(posts[0].id,'3-7');
 t.request(args);gate='b';t.observe(a,{data:{}},socket);
 t.request(args);time+=16000;t.observe(a,{data:{}},socket);assert.equal(posts.length,1);
});
test('integrated game dispatcher arms listeners before synchronous replies and checks SEARCH power after dressing',async()=>{
 const code=source('auto-job-solver'),body=code.slice(code.indexOf('  let resourceSerial'),code.indexOf('  async function solveDataDownload'));
 const initial={data:{files:[]}},updated={data:{files:[{fileId:'f',jobId:job.jobId}]}};
 let listener,equipped=false;
 const calls=[];
 const send=(type,msg)=>{assert.equal(listener.type,type);assert.ok(listener.predicate(msg));listener.resolve(msg);listener=null;};
 const d={state:{running:true,runTicket:'29',solverSettings:{autoJobServerRecoveryEnabled:true}},masterAllowed:()=>true,
  window:{Cor3GameTargets:api,postMessage:m=>{calls.push('reserve');send('COR3_JOB_RESOURCE_RESERVED',{...m,reserved:true});}},
  location:{origin:'https://cor3.gg'},serverMap:{isReady:()=>true,getServer:()=>({typeName:'moon'})},
  waitForEvent:(type,ms,predicate)=>new Promise(resolve=>{listener={type,predicate,resolve};}),delay:async()=>{},
  isHackMinigameOpen:()=>false,sendCmd:(name,m)=>{calls.push(m.action);send('COR3_GAME_RESOURCE_REPLY',{...m,
   ...(m.action==='file.search-valuable'?{data:{success:true}}:equipped?updated:initial)});},
  calculateAnalysis:()=>({}),abilityPower:()=>equipped?1:0,completeSoftwareList:()=>true,abilityCandidates:()=>['x'],
  getLoadoutData:async()=>({equippedSoftware:[{id:'fake'}]}),findBestSoftwareForAbility:()=>({softwareId:'x',power:1}),
  applyLoadoutChange:async()=>{calls.push('equip');equipped=true;},log:msg=>assert.fail(msg)};
 vm.runInNewContext(body,d);
 const output=await d.recoverResource(job,'files',initial);
 assert.equal(output.data,updated.data);assert.deepEqual(calls,['get.files','reserve','equip','file.search-valuable','get.files']);
 d.state.solverSettings.autoJobServerRecoveryEnabled=false;
 assert.equal(await d.recoverResource(job,'files',initial),initial);assert.equal(calls.length,5);
});
