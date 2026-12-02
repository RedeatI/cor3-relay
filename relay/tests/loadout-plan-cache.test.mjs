import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=name=>readFileSync(new URL('../extension/'+name,import.meta.url),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
function fixture(){let calls=0,at=1000,epoch=1;const context=vm.createContext({});vm.runInContext(src('loadout-plan-cache.js'),context);const hardware=['cpu','gpu','ram','psu'].map(category=>({id:category,name:category,category:category.toUpperCase(),specs:{cpuCores:category==='cpu'?4:undefined}})),software={id:'sw',name:'Tool',specs:[{type:'DECRYPT',power:[14,38],fileTypes:['.enc']}],consuming:{cpu_cores:[1,2,4]}};const loadout={ownedHardware:hardware,equippedHardware:Object.fromEntries(hardware.map(x=>[x.id,x])),ownedSoftware:[software],equippedSoftware:[software]};
 const memo=context.Cor3LoadoutPlanCacheFactory.create({generation:()=>epoch,now:()=>at,plan:(data)=>{calls++;return {softwareId:'sw',software:data.ownedSoftware[0],hardware:data.equippedHardware,power:38,canBoot:true,sufficient:true,switchCost:0,isCurrentSoftware:true,policyId:'max-psu-power',policyVersion:1};}});
 return {loadout,run:(...rest)=>memo(loadout,null,'DECRYPT','.enc',...rest),calls:()=>calls,advance:ms=>at+=ms,time:value=>at=value,epoch:value=>epoch=value};
}
test('same request reuses a plan for 60 seconds without renewing its deadline',()=>{const f=fixture();f.run(1);f.advance(59000);f.run(1);assert.equal(f.calls(),1);f.advance(1000);f.run(1);assert.equal(f.calls(),2);});
test('capacity, demand, ability, ownership, current equipment and generation all invalidate',()=>{for(const change of [f=>f.loadout.ownedHardware[0].specs.cpuCores++,f=>f.loadout.ownedSoftware[0].consuming.cpu_cores[2]++,f=>f.loadout.ownedSoftware[0].specs[0].power[1]++,f=>f.loadout.ownedSoftware[0].specs[0].fileTypes.push('.new'),f=>f.loadout.ownedHardware.pop(),f=>f.loadout.equippedSoftware=[],f=>f.epoch(2)]){const f=fixture();f.run(1);change(f);f.run(1);assert.equal(f.calls(),2);}});
test('required power and policy strategy are distinct requests, and the cache is bounded',()=>{const f=fixture();f.run(1,'best');f.run(1,'weakest');assert.equal(f.calls(),2);for(let i=2;i<35;i++)f.run(i);f.run(1,'best');assert.equal(f.calls(),36);});
test('clock rollback and an unavailable generation cannot reuse a cached plan',()=>{const f=fixture();f.run(1);f.time(1);f.run(1);assert.equal(f.calls(),2);f.epoch(undefined);f.run(1);f.run(1);assert.equal(f.calls(),4);});
test('hits return current inventory references and ignore unrelated properties',()=>{const f=fixture();f.loadout.bearerToken='synthetic-old';const original=f.run(1),fresh=clone(f.loadout);fresh.bearerToken='synthetic-new';fresh.equippedHardware.cpu.name='renamed';Object.assign(f.loadout,fresh);const next=f.run(1);assert.notEqual(next.hardware.cpu,original.hardware.cpu);assert.equal(next.hardware.cpu,f.loadout.equippedHardware.cpu);assert.equal(next.hardware.cpu.name,'renamed');assert.equal(next.software,f.loadout.equippedSoftware[0]);assert.equal(f.calls(),1);});
test('a cached selection cannot bypass the existing execution or account gates',()=>{const manifest=JSON.parse(src('manifest.json')),main=manifest.content_scripts.find(x=>x.world==='MAIN').js;assert.ok(main.indexOf('loadout-plan-cache.js')>main.indexOf('loadout-algorithms.js'));assert.ok(main.indexOf('loadout-plan-cache.js')<main.indexOf('content-early.js'));assert.ok(!src('loadout-plan-cache.js').includes('sendMessage'));});
test('the actual optimizer returns an identical selection through the cache',()=>{const c=vm.createContext({});vm.runInContext(src('loadout-algorithms.js'),c);const original=c.Cor3LoadoutAlgorithms.plan;let computes=0;c.Cor3LoadoutAlgorithms={...c.Cor3LoadoutAlgorithms,plan:(...args)=>{computes++;return original(...args);}};c.__cor3MasterGate={snapshot:()=>({generation:1})};vm.runInContext(src('loadout-plan-cache.js'),c);const hardware=[{id:'cpu',category:'CPU',specs:{cpuCores:6,cpuFrequency:14,cpuConsuming:1}},{id:'gpu',category:'GPU',specs:{gpuPower:1,gpuMemory:2,gpuConsuming:1}},{id:'ram',category:'RAM',specs:{ramMemory:8,ramFrequency:1}},{id:'psu',category:'PSU',specs:{psuPower:3,psuProtection:45}}],sw={id:'sw',name:'Tool',specs:[{type:'DECRYPT',power:[14,38],fileTypes:['.enc']}],consuming:{}},data={ownedHardware:hardware,equippedHardware:Object.fromEntries(hardware.map(x=>[x.category.toLowerCase(),x])),ownedSoftware:[sw],equippedSoftware:[sw]};const first=c.Cor3LoadoutAlgorithms.plan(data,[{sw,spec:sw.specs[0]}],'DECRYPT','.enc',14),second=c.Cor3LoadoutAlgorithms.plan(data,[{sw,spec:sw.specs[0]}],'DECRYPT','.enc',14);assert.ok(first);assert.deepEqual(clone(second),clone(first));assert.equal(computes,1);sw.specs[0].power[1]=20;c.Cor3LoadoutAlgorithms.plan(data,[{sw,spec:sw.specs[0]}],'DECRYPT','.enc',14);assert.equal(computes,2);});
test('non-finite or malformed relevant fields bypass memoization',()=>{const f=fixture();f.loadout.ownedHardware[0].specs.cpuCores=Infinity;f.run(1);f.run(1);assert.equal(f.calls(),2);});

test('candidate metadata changes invalidate an otherwise identical inventory cache',()=>{
 const box=vm.createContext({});
 vm.runInContext(src('loadout-plan-cache.js'),box);
 const f=fixture(),sw=f.loadout.ownedSoftware[0];
 let runs=0;
 const plan=box.Cor3LoadoutPlanCacheFactory.create({generation:()=>3,plan:(data,candidates)=>{
  runs++;
  const candidate=candidates[0];
  return {candidate,softwareId:sw.id,hardware:data.equippedHardware,spec:candidate.spec,power:candidate.spec.power[0],canBoot:true,sufficient:true,switchCost:0,isCurrentSoftware:true};
 }});
 const choices=[{sw,spec:{power:[2,6]}}];
 assert.equal(plan(f.loadout,choices).power,2);
 choices[0].spec.power[0]=4;
 assert.equal(plan(f.loadout,choices).power,4);
 assert.equal(runs,2);
});

test('a repeated inventory ID with two different candidates uses the original selection',()=>{
 const box=vm.createContext({});
 vm.runInContext(src('loadout-plan-cache.js'),box);
 const f=fixture(),sw=f.loadout.ownedSoftware[0],choices=[{sw,spec:{power:[2,6]}},{sw,spec:{power:[7,10]}}];
 const plan=box.Cor3LoadoutPlanCacheFactory.create({generation:()=>3,plan:(data,candidates)=>{
  const candidate=candidates[1];
  return {candidate,softwareId:sw.id,hardware:data.equippedHardware,spec:candidate.spec,power:7,canBoot:true,sufficient:true,switchCost:0,isCurrentSoftware:true};
 }});
 assert.equal(plan(f.loadout,choices).candidate,choices[1]);
 assert.equal(plan(f.loadout,choices).candidate,choices[1]);
});
