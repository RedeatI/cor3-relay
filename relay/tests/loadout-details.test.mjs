import {c3CopySource,c3FormatSource} from "./c3-ui-language-fixture.mjs";
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {bridge,flush} from './optimization-fixture.mjs';
const src=name=>readFileSync(new URL('../extension/'+name,import.meta.url),'utf8');
const context=vm.createContext({URL});vm.runInContext(src('loadout-details.js'),context);
const project=(value,kind)=>JSON.parse(JSON.stringify(context.Cor3LoadoutDetails.project(value,kind)));

test('hardware details retain the actual CPU values and vulnerability instead of name-only projection',()=>{const result=project({specs:{cpuConsuming:1.25,cpuCores:6,cpuFrequency:14.6},itemVulnerability:30,manufacturer:'Brand',bearerToken:'synthetic-do-not-project'},'hardware');assert.deepEqual(result.stats.map(x=>[x.key,x.value,x.unit]),[['cpuConsuming',1.25,'kW'],['cpuCores',6,''],['cpuFrequency',14.6,'GHz'],['vulnerability',30,'%']]);assert.ok(!JSON.stringify(result).includes('synthetic-do-not-project'));});
test('GPU RAM and PSU values preserve units and accept native snake-case fields',()=>{for(const [specs,keys]of [[{gpu_power:1.03,gpuMemory:1.5},['gpuPower','gpuMemory']],[{ramFrequency:1.29,ram_memory:8},['ramFrequency','ramMemory']],[{psuPower:3,psuProtection:45},['psuPower','psuProtection']]])assert.deepEqual(project({specs},'hardware').stats.map(x=>x.key),keys);});
test('zero remains zero while missing and invalid values are never invented as zero',()=>{const result=project({manufacturer:42,specs:{cpuCores:0,cpuFrequency:Infinity,psuPower:'3'},itemVulnerability:null},'hardware');assert.deepEqual(result.stats.map(x=>[x.key,x.value]),[['cpuCores',0]]);assert.deepEqual(project({},'hardware').stats,[]);});
test('software details retain every function and its genuine range',()=>{const result=project({specs:[{type:'hack',power:[12,25]},{type:'search',power:[6,22]}],version:'lr8'},'software');assert.deepEqual(result.functions,[{type:'HACK',min:12,max:25},{type:'SEARCH',min:6,max:22}]);assert.equal(result.version,'lr8');});
test('a single native software spec object is also readable',()=>{assert.deepEqual(project({specs:{type:'hack',power:[12,25]}},'software').functions,[{type:'HACK',min:12,max:25}]);});
test('equipment art accepts only game image URLs and projects no query or authentication data',()=>{
 const image=value=>project({image:value},'software').image;
 assert.equal(image('https://cdn.cor3.gg/fixture/icon.webp?test=private#item'),'https://cdn.cor3.gg/fixture/icon.webp');
 assert.equal(image('/assets/icon.png'),'https://cor3.gg/assets/icon.png');
 for(const value of ['https://elsewhere.invalid/icon.png','https://bad@cdn.cor3.gg/icon.png','https://cdn.cor3.gg.evil.invalid/icon.png','https://cor3.gg/api/loadout','data:image/png;base64,fixture','javascript:alert(1)'])assert.equal(image(value),null);
});

function renderer(){class Node{constructor(tag=''){this.tag=tag;this.children=[];this.open=false;this.value='';this.rebuilds=0;this.dataset={};this.style={};}append(...nodes){this.children.push(...nodes);}replaceChildren(){this.children=[];this.rebuilds++;}setAttribute(){}querySelector(tag){for(const child of this.children){if(child.tag===tag)return child;const found=child.querySelector(tag);if(found)return found;}return null;}}const nodes=Object.fromEntries(['hardware','software','hardwareInfo','softwareInfo'].map(id=>[id,new Node()]));nodes.hardware.value='cpu';nodes.software.value='sw';const context=vm.createContext({el:id=>nodes[id],document:{createElement:tag=>new Node(tag)},setText:(node,text)=>node.textContent=text});const source=src('inpage-controls.js');vm.runInContext(c3CopySource+c3FormatSource+source.slice(source.indexOf(" let hardwareKey="),source.indexOf('\n function enabled()')),context);const hw=id=>({id,category:'CPU',installed:id==='cpu',stats:[{key:'cpuCores',label:'核心数',value:4,unit:''}]}),sw=id=>({id,installed:false,functions:[{type:'HACK',min:12,max:25}],demands:[{key:'cpuCores',label:'CPU 核心数',min:1,max:3,allocated:null}]});return {nodes,render:context.renderEquipment,view:{scope:{accountId:'FREEL_FF000001-0001',documentId:'doc'},loadout:{hardware:[hw('cpu'),hw('cpu2')],software:[sw('sw'),sw('sw2')]}}};}
test('unchanged polling and hardware selection preserve the software subtree and expanded resources',()=>{const f=renderer();f.render(f.view);const details=f.nodes.softwareInfo.querySelector('details');details.open=true;for(let i=0;i<20;i++)f.render(f.view);f.nodes.hardware.value='cpu2';f.render(f.view);assert.equal(f.nodes.softwareInfo.querySelector('details'),details);assert.equal(details.open,true);assert.equal(f.nodes.softwareInfo.rebuilds,1);});
test('software changes retain resource expansion only inside the same account and document',()=>{const f=renderer();f.render(f.view);f.nodes.softwareInfo.querySelector('details').open=true;f.nodes.software.value='sw2';f.render(f.view);assert.equal(f.nodes.softwareInfo.querySelector('details').open,true);f.view.scope.documentId='new-doc';f.render(f.view);assert.equal(f.nodes.softwareInfo.querySelector('details').open,false);f.render(null);assert.equal(f.nodes.softwareInfo.querySelector('table'),null);assert.equal(f.nodes.hardwareInfo.querySelector('table'),null);});
test('software meter preserves exact bounds and draws them against the actual capacity',()=>{
 const f=renderer();f.view.loadout.resources=[{key:'cpuCores',capacity:4}];f.render(f.view);
 const meter=()=>f.nodes.softwareInfo.querySelector('details').children[1].children[0];
 let [,track,value]=meter().children;
 assert.equal(value.textContent,'1–3');assert.equal(track.dataset.level,'normal');
 assert.deepEqual(track.children.map(fill=>fill.style.width),['75%','25%']);
 f.view.loadout.resources[0].capacity=2;f.render(f.view);
 [,track,value]=meter().children;
 assert.equal(value.textContent,'1–3');assert.equal(track.dataset.level,'full');
 assert.deepEqual(track.children.map(fill=>fill.style.width),['100%','50%']);
 f.view.loadout.resources=[];f.render(f.view);[,track,value]=meter().children;
 assert.equal(track.dataset.level,'unknown');assert.equal(track.children.length,0);assert.equal(value.textContent,'1–3');
});

function categories(){class Node{constructor(){this.children=[];this.dataset={};this.attrs={};this.value='';}append(x){this.children.push(x);}replaceChildren(){this.children=[];}setAttribute(k,v){this.attrs[k]=String(v);}getAttribute(k){return this.attrs[k]??null;}}const nodes=Object.fromEntries(['hardware','software','hardwareTypes','softwareTypes','equipped'].map(id=>[id,new Node()])),rows={},context=vm.createContext({el:id=>nodes[id],document:{createElement:()=>new Node()},setText:(node,text)=>node.textContent=text,options:(control,items)=>{const kind=control===nodes.hardware?'hardware':'software';rows[kind]=items;if(!items.some(x=>x.id===control.value))control.value=items[0]?.id||'';},choices:new Map([['hardware',{sync(){}}],['software',{sync(){}}]]),renderEquipment(){}});const source=src('inpage-controls.js');vm.runInContext(c3CopySource+c3FormatSource+source.slice(source.indexOf(' const loadoutFilter='),source.indexOf(" let hardwareKey="))+'\nglobalThis.filter=loadoutFilter;globalThis.saved=typeSelection;',context);const view={loadout:{available:true,hardware:[{id:'cpu1',name:'Current',category:'CPU',installed:true},{id:'cpu2',name:'Candidate',category:'CPU'},{id:'gpu',name:'GPU',category:'GPU',installed:true}],software:[{id:'combo',functions:[{type:'HACK'},{type:'SEARCH'}]},{id:'cipher',functions:[{type:'DECRYPT'}]},{id:'unread',functions:[]}]}};return {context,nodes,rows,view,render:()=>context.renderLoadout(view)};}
test('hardware is separated by slot and software by ability, including multi-function programs',()=>{const f=categories();f.render();assert.deepEqual(f.rows.hardware.map(x=>x.id),['cpu1','cpu2']);f.context.filter.hardware='GPU';f.context.filter.software='DECRYPT';f.render();assert.deepEqual(f.rows.hardware.map(x=>x.id),['gpu']);assert.deepEqual(f.rows.software.map(x=>x.id),['cipher']);f.context.filter.software='SEARCH';f.render();assert.equal(f.rows.software[0].id,'combo');f.context.filter.software='OTHER';f.render();assert.equal(f.rows.software[0].id,'unread');});
test('local category selection reuses only still-owned draft ids and never starts an equipment action',()=>{const f=categories();f.render();f.context.saved.hardware.set('CPU','cpu2');f.context.filter.hardware='GPU';f.render();f.context.filter.hardware='CPU';f.render();assert.equal(f.nodes.hardware.value,'cpu2');f.view.loadout.hardware=f.view.loadout.hardware.filter(x=>x.id!=='cpu2');f.render();assert.equal(f.nodes.hardware.value,'cpu1');assert.equal(f.context.saved.hardware.has('CPU'),false);});
test('resource ranges use the same allocated and no-allocation shapes as the native popup',()=>{const result=project({consuming:{cpu_cores:[1,2,6],cpu_frequency:[1.5,4.5],ram_memory:[3,4,8]}},'software');assert.deepEqual(result.demands.map(x=>[x.key,x.allocated,x.min,x.max]),[['cpuCores',1,2,6],['cpuFrequency',null,1.5,4.5],['ramMemory',3,4,8]]);});
test('malformed payloads are bounded and do not expose arbitrary object properties',()=>{assert.deepEqual(project(null,'hardware').stats,[]);const result=project({specs:Array.from({length:100},()=>({type:'x'.repeat(200),power:['bad',Infinity]})),consuming:{cookie:'synthetic-only'},password:'synthetic-only'},'software');assert.equal(result.functions.length,32);assert.equal(result.functions[0].type.length,40);assert.equal(result.functions[0].min,null);assert.ok(!JSON.stringify(result).includes('synthetic-only'));});
test('the page entry loads the details projection before the C3 controls',()=>{const manifest=JSON.parse(src('manifest.json')),scripts=manifest.content_scripts.find(x=>x.js.includes('inpage-controls-core.js')).js;assert.ok(scripts.indexOf('loadout-details.js')<scripts.indexOf('inpage-controls-core.js'));});

test('C3 can read and refresh on a fresh document before any loadout packet arrives',async()=>{
 const f=bridge(),client=f.makeClient(),scope=f.scope();
 f.seed({autoSendMerc:{enabled:true},mercenariesData:[{id:'fixture-merc',name:'Fixture'}],droneData:{drone:null}});
 const cold=await client.read(scope);
 assert.equal(cold.scope.accountId,scope.accountId);
 assert.equal(cold.allowed,true);
 assert.ok(cold.queue);
 assert.equal(cold.readStatus.coreMercenaries,'ready');
 assert.equal(cold.readStatus.drone,'none');
 assert.equal(cold.loadout.available,false);
 assert.equal(cold.loadout.hardware.length+cold.loadout.software.length,0);
 assert.equal((await client.refresh('loadout',scope)).phase,'requested');
 const stillAbsent=await client.read(scope);
 assert.equal(stillAbsent.loadout.software,cold.loadout.software);

 await f.store.set({loadoutData:{ownedSoftware:[{id:'fixture-program',name:'Fixture Program'}]},loadoutUpdatedAt:100});
 await flush();
 const loaded=await client.read(scope);
 assert.equal(loaded.loadout.available,true);
 assert.equal(loaded.loadout.software[0].id,'fixture-program');
 f.change();
 const nextPage=await client.read(f.scope());
 assert.equal(nextPage.scope.documentId,'doc-b');
 assert.equal(nextPage.loadout.available,false);
 assert.equal(nextPage.loadout.software.length,0);
});

test('system readings retain observed zero, PSU total and unknown measurements separately',()=>{
 const resources=context.Cor3LoadoutDetails.projectResources({supply:{cpu_cores:6,ram_memory:8,psu_power:3},demand:{cpu_cores:0,ram_memory:'invalid',psu_total:2.85,psu_power:1,gpu_memory:0.15,privateField:1}});
 const readings=JSON.parse(JSON.stringify(resources.map(row=>[row.key,row.used,row.capacity])));
 assert.deepEqual(readings,[['cpuCores',0,6],['gpuMemory',0.15,null],['ramMemory',null,8],['psuPower',2.85,3]]);
 assert.equal(context.Cor3LoadoutDetails.projectResources({demand:{gpu_power:-1}}).length,0);
});

test('the production page projection exposes item details but no arbitrary settings or credentials',async()=>{const c=vm.createContext({URL});for(const name of ['loadout-details.js','inpage-controls-core.js'])vm.runInContext(src(name),c);const scope={accountId:'FREEL_FF000001-0001',documentId:'details-doc'},cpu={id:'cpu',name:'CPU',category:'CPU',specs:{cpuCores:6},password:'synthetic-only'},data={loadoutData:{equippedHardware:{cpu},ownedHardware:[{...cpu,image:'https://cdn.cor3.gg/fixture/cpu.webp'}],equippedSoftware:[],ownedSoftware:[{id:'sw',name:'Tool',specs:[{type:'decrypt',power:[14,38]}]}]},loadoutUpdatedAt:100};const client=c.Cor3InPageControlsFactory.create({identity:{snapshot:()=>scope},admit:async()=>({allowed:true,snapshot:scope}),allowed:()=>true,store:{get:async keys=>Object.fromEntries((Array.isArray(keys)?keys:[keys]).filter(k=>Object.hasOwn(data,k)).map(k=>[k,data[k]]))},queue:()=>({...scope,active:null,queued:[]})});const view=await client.read();assert.equal(view.loadout.hardware[0].stats[0].value,6);assert.equal(view.loadout.hardware[0].image,'https://cdn.cor3.gg/fixture/cpu.webp');assert.equal(view.loadout.software[0].functions[0].max,38);assert.ok(!JSON.stringify(view).includes('synthetic-only'));});

test('invalid compatibility aliases do not mask valid resource readings or corrupt units',()=>{
 const details=context.Cor3LoadoutDetails;
 const projected=project({specs:{cpuCores:'invalid',cpu_cores:8,cpuConsuming:0,cpu_consuming:9}},'hardware');
 assert.deepEqual(projected.stats.map(x=>[x.key,x.value]),[['cpuConsuming',0],['cpuCores',8]]);
 const readings=details.projectResources({supply:{cpu_cores:-1,cpuCores:6,psu_power:3},demand:{cpu_cores:0,cpuCores:1,psu_total:'invalid',psu_power:2}});
 assert.deepEqual(JSON.parse(JSON.stringify(readings.map(x=>[x.key,x.used,x.capacity]))),[['cpuCores',0,6],['psuPower',2,3]]);
});
test('software labels are normalized to known categories and remain strictly bounded',()=>{
 const result=project({specs:[{type:' HACK ',power:[12,25]},{type:'\u00df'.repeat(40)},{type:'   '}]},'software');
 assert.deepEqual(result.functions.map(x=>x.type),['HACK','S'.repeat(40)]);
});

test('two-value requirements show minimum and maximum for any resource and invalid aliases do not mask a valid reading',()=>{
 const result=project({consuming:{cpuCores:[4,3],cpu_cores:[0,3],ram_frequency:[0.5,1,1.5],gpu_memory:[-1,-3]}},'software');
 assert.deepEqual(result.demands.map(x=>[x.key,x.allocated,x.min,x.max]),[['cpuCores',null,0,3],['ramFrequency',0.5,1,1.5]]);
});
test('a capability reported in normalized inventory still displays its confirmed powers',()=>{
 const result=project({abilities:[{type:'view',minPower:0,maxPower:12},{type:'other',power:[-1,4]}]},'software');
 assert.deepEqual(result.functions,[{type:'VIEW',min:0,max:12},{type:'OTHER',min:null,max:4}]);
});

const previewAt = 500_000;
const marketSoftware = consuming => ({category:'SOFTWARE', details:{id:'editor', specs:[], consuming}});
const previewLoadout = () => ({
 loadoutUpdatedAt:previewAt - 1,
 loadoutData:{
  equippedHardware:{cpu:{id:'current', name:'Current CPU', specs:{cpuConsuming:1.25}}},
  equippedSoftware:[],
  resources:{supply:{cpu_cores:6,cpu_frequency:14.6,psu_power:3},demand:{cpu_cores:4,cpu_frequency:5,psu_total:2.85}},
 },
});
const marketFit = (lot, cache = previewLoadout()) => context.Cor3LoadoutDetails.marketFit(lot, cache, previewAt);
const normalizeFit = value => JSON.parse(JSON.stringify(value));

test('market software compares both ends of its requirements to genuine measured spare capacity',()=>{
 const fit = marketFit(marketSoftware({cpu_cores:[1,2,3]}));
 assert.equal(fit.state,'limited');
 assert.deepEqual(normalizeFit(fit.rows),[{key:'cpuCores',unit:'',available:2,min:2,max:3}]);
 assert.equal(marketFit(marketSoftware({cpu_cores:[2,2]})).state,'within');
 assert.equal(marketFit(marketSoftware({cpu_cores:[3,4]})).state,'short');
 assert.equal(marketFit(marketSoftware({cpu_cores:[1,2],ram_memory:[1,2]})).state,'unknown');
 assert.equal(marketFit(marketSoftware({cpu_cores:[2,1],ram_memory:[1,2]})).state,'unknown');
 assert.equal(marketFit(marketSoftware({cpu_cores:[9,1,2]})).state,'unknown');
 assert.equal(marketFit(marketSoftware({cpu_cores:[null,1,2]})).state,'unknown');
 assert.equal(marketFit(marketSoftware({cpu_cores:[1,null]})).state,'unknown');
 assert.equal(marketFit(marketSoftware({})).state,'unknown');
 assert.equal(fit.observedAt,previewAt-1);
});

test('market hardware replaces the real slot and includes a CPU or GPU power draw change',()=>{
 const candidate={category:'HARDWARE',details:{id:'candidate',category:'CPU',specs:{cpu_cores:6,cpuFrequency:14.6,cpuConsuming:1.5}}};
 const fit=marketFit(candidate);
 assert.equal(fit.state,'short');
 assert.equal(fit.currentName,'Current CPU');
 const supply=fit.rows.find(row=>row.key==='psuPower');
 assert.ok(Math.abs(supply.min-3.1)<1e-9);
 assert.equal(supply.available,3);
 candidate.details.specs.cpuConsuming=1.1;
 assert.equal(marketFit(candidate).state,'within');
 delete candidate.details.specs.cpuConsuming;
 assert.equal(marketFit(candidate).state,'unknown');
 assert.equal(marketFit({category:'PSU',details:{specs:{psu_power:2.8}}}).state,'short');
 assert.equal(marketFit({category:'CPU',details:{category:'GPU',specs:{cpu_cores:6}}}),null);
 assert.equal(marketFit({category:'SOFTWARE',details:{category:'CPU',specs:{cpu_cores:6}}}),null);
});

test('market preview rejects stale, errored, and future loadout data and ignores market access items',()=>{
 const candidate=marketSoftware({cpu_cores:[1,2]});
 for(const snapshot of [null,{...previewLoadout(),loadoutData:[]},{...previewLoadout(),loadoutUpdatedAt:200_000},{...previewLoadout(),loadoutUpdatedAt:501_001},
  {...previewLoadout(),loadoutError:{message:'unavailable'}}]) assert.equal(marketFit(candidate,snapshot).state,'needs-loadout');
 const snapshot=previewLoadout();
 snapshot.loadoutData.equippedSoftware=[{id:'editor'}];
 assert.equal(marketFit(candidate,snapshot).state,'installed');
 assert.equal(marketFit({category:'ACCESS',details:candidate.details}),null);
});
