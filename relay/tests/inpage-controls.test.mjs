import {c3CopySource,c3FormatSource} from "./c3-ui-language-fixture.mjs";
import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import{readFileSync}from'node:fs';
const src=n=>readFileSync(new URL('../extension/'+n,import.meta.url),'utf8');
const flush=async()=>{for(let i=0;i<20;i++)await new Promise(r=>setImmediate(r));};
function fixture(){
 let scope={accountId:'FREEL_FF000009-0009',documentId:'doc-one'},allowed=true,admitted=true,now=10000,mode='success';const writes=[],requests=[],reads=[];
 const oldHardware={id:'cpu-old',name:'Old CPU',category:'CPU'},newHardware={id:'cpu-new',name:'New CPU',category:'CPU'},program={id:'sw-one',name:'Decrypt'};
 const data={autoSendMerc:{enabled:false,hasInsurance:true,autoDecide:false,legacyOther:'preserve'},autoDrone:{enabled:false,repairEnabled:true},loadoutData:{equippedHardware:{cpu:oldHardware},ownedHardware:[oldHardware,newHardware],equippedSoftware:[],ownedSoftware:[program]},loadoutUpdatedAt:9000,mercenariesData:[{id:'merc-one',name:'Flare'}],expeditionConfigData:{locations:[{id:'loc-one',name:'Destination'}]},droneData:{drone:{id:'drone-one'}},helperMode:false,autoUpdateMarkets:true,autoDailyHackEnabled:true,bearerToken:'never-project-this',automationRunLogs:{accountId:'other-account',documentId:'other-doc',entries:[{message:'never-project-this'}]}};
 const get=async keys=>{reads.push(keys);return Object.fromEntries((Array.isArray(keys)?keys:[keys]).filter(k=>Object.hasOwn(data,k)).map(k=>[k,data[k]]));};
 const store={get,async update(key,patch){writes.push({key,patch:structuredClone(patch)});data[key]={...data[key],...patch};},async set(patch){writes.push(patch);Object.assign(data,patch);},async updateDroneAtLocation(patch,location){
  if((data.autoDrone.locationConfigId||null)!==location)return {updated:false,reason:'location-changed'};
  await this.update('autoDrone',patch);return {updated:true};
 }};
 const c=vm.createContext({});for(const name of ['run-log.js','network-coordinator.js','job-batch.js','inpage-controls-core.js'])vm.runInContext(src(name),c);
 vm.runInContext(src('expedition-goals.js'),c);
 const network=c.Cor3NetworkCoordinator.create({scope:()=>scope,allowed:()=>allowed,now:()=>now});
 const dispatch=async r=>{requests.push(structuredClone(r));if(r.action==='requestLoadout'){data.loadoutUpdatedAt=++now;if(mode==='read-error')data.loadoutError={message:'Game error'};else data.loadoutError=null;}
  if(mode==='success'){if(r.action==='equipHardware')data.loadoutData.equippedHardware.cpu=newHardware;if(r.action==='equipSoftware')data.loadoutData.equippedSoftware=[program];if(r.action==='unequipSoftware')data.loadoutData.equippedSoftware=[];}
  if(mode==='game-error'&&r.action.startsWith('equip')){data.loadoutError={message:'insufficient resource'};data.loadoutUpdatedAt=++now;}
  return {success:true,...(r.action==='refreshAllMarketsSeq'?{queued:'queued'}:{})};};
 const deps={identity:{snapshot:()=>scope},admit:async()=>({allowed:admitted,snapshot:scope}),store,allowed:()=>allowed,dispatch,enqueue:(type,run)=>network.enqueue(type,run),queue:()=>network.snapshot(),now:()=>now,sleep:async ms=>{now+=ms;},observeMs:1600};
 const client=c.Cor3InPageControlsFactory.create(deps);
 return {c,client,data,writes,requests,reads,network,deps,scope:()=>scope,changeScope:()=>scope={accountId:'FREEL_FF00000A-000A',documentId:'doc-two'},hide:()=>scope=null,deny:()=>allowed=false,unadmit:()=>admitted=false,mode:x=>mode=x,clock:()=>++now};
}

test('page view uses actual owned/equipped loadout shape and returns no credentials or foreign logs',async()=>{const f=fixture();f.data.loadoutData.equippedSoftware=[f.data.loadoutData.ownedSoftware[0]];const view=await f.client.read();assert.equal(view.scope.accountId,f.scope().accountId);assert.equal(view.loadout.software.length,1);assert.equal(view.loadout.software[0].installed,true);assert.ok(!JSON.stringify(view).includes('never-project-this'));assert.ok(!f.reads.flat().includes('bearerToken'));assert.equal(view.merc.hasInsurance,true);assert.equal(view.merc.legacyOther,undefined);});

test('dispatch evidence distinguishes scoped receipts, recent game reads and enabled settings',async()=>{
 const f=fixture();
 f.data.autoDrone={enabled:true,fullChargeOnly:true};
 f.data.droneDataUpdatedAt=9000;
 f.data.droneData.battery={current:15,max:20};
 f.data.expeditionsDataUpdatedAt=9000;
 f.data.expeditionsData=[{id:'merc-flight',status:'IN_PROGRESS'}];
 f.data.droneWarning={code:'drone-launch-confirmed',documentId:'previous-doc',at:9999,missionId:'flight'};
 let view=await f.client.read();
 assert.equal(view.dispatch.drone.confirmed,false);
 assert.equal(view.dispatch.drone.flight,false);
 assert.equal(view.dispatch.drone.charging.current,15);
 assert.equal(view.dispatch.mercFlight,true);
 f.data.expeditionsData=[{id:'current',status:'RUNNING'}];
 assert.equal((await f.client.read()).dispatch.mercFlight,true);
 f.data.droneWarning.documentId='doc-one';
 f.data.droneOptionsReadError={documentId:'doc-one',at:10000,code:'RATE_LIMIT'};
 view=await f.client.read();
 assert.equal(view.dispatch.drone.confirmed,true);
 assert.equal(view.dispatch.drone.charging,undefined);
 delete f.data.droneOptionsReadError;
 f.data.droneDataUpdatedAt=10000;
 f.data.droneData.drone={id:'drone-one',isRepairing:true,durability:90,maxDurability:100};
 view=await f.client.read();
 assert.equal(view.dispatch.drone.confirmed,true);
 assert.equal(view.dispatch.drone.repair,true);
 f.changeScope();
 f.data.droneDataUpdatedAt=10001; // A future-dated snapshot is not an observation.
 f.data.expeditionsDataUpdatedAt=0;
 view=await f.client.read();
 assert.equal(view.dispatch.drone.confirmed,false);
 assert.equal(view.dispatch.drone.charging,undefined);
 assert.equal(view.dispatch.mercFlight,false);
 assert.equal(f.requests.length,0);
 assert.equal(f.writes.length,0);
});
test('newer idle options never age out this page’s unconfirmed drone action',async()=>{
 const f=fixture();
 f.data.autoDrone={enabled:true};
 f.data.droneWarning={code:'drone-outcome-unconfirmed',documentId:'doc-one',at:9000};
 f.data.droneData={drone:{id:'drone-one'},activeMissionId:null};
 f.data.droneDataUpdatedAt=9900;
 let view=await f.client.read();
 assert.equal(view.dispatch.drone.unconfirmed,true);
 assert.equal(view.dispatch.drone.flight,false);
 f.data.droneData.activeMission={id:'unrelated-flight'};
 view=await f.client.read();
 assert.equal(view.dispatch.drone.unconfirmed,true);
 f.data.droneWarning='';
 view=await f.client.read();
 assert.equal(view.dispatch.drone.unconfirmed,false);
 assert.equal(view.dispatch.drone.flight,true);
 f.data.droneWarning={code:'drone-outcome-unconfirmed',documentId:'foreign-doc',at:9000};
 view=await f.client.read();
 assert.equal(view.dispatch.drone.unconfirmed,false);
});
test('the page view includes compact market reputation and leaves retired construction data unread',async()=>{
 const f=fixture();
 const reputation={level:3,progress:0,requiredReputation:5000,isLevelLocked:true,isMaxLevel:false};
 f.data.marketDataSummaryV1={reputation,nextJobsResetAt:'2026-12-02T05:00:00Z'};
 f.data.usolMarketDataSummaryV1={reputation:null};
 f.data.wingsPage={currentStep:7};
 f.data.wingsHistory={items:[{step:7}]};
 const view=await f.client.read();
 assert.deepEqual(view.jobs.marketReputation.home,reputation);
 assert.equal(view.jobs.marketReputation.dark,null);
 assert.equal(view.jobs.marketReputation.soyuz,null);
 assert.equal(view.jobs.marketReputation.usol,null);
 assert.equal(view.jobs.resets.home,'2026-12-02T05:00:00Z');
 assert.equal(view.droneAvailable,true);
 assert.equal(view.drone.enabled,false);
 assert.equal(Object.hasOwn(view,'wings'),false);
 assert.ok(!f.reads.flat().some(k=>['wingsPage','wingsHistory','marketData'].includes(k)));
 assert.deepEqual(f.requests,[]);
});
test('malformed optional cache rows do not hide the rest of the bound panel',async()=>{
 const f=fixture();
 f.data.loadoutData.ownedSoftware.unshift(null,{name:'Unidentified'});
 f.data.expeditionConfigData.locations.unshift(null,{name:'Unidentified'});
 f.data.automationRunLogs={...f.scope(),entries:[null,{at:10000,code:'example',message:'Known entry'}]};
 const view=await f.client.read();
 assert.deepEqual(Array.from(view.loadout.software,x=>x.id),['sw-one']);
 assert.deepEqual(Array.from(view.locations,x=>x.id),['loc-one']);
 assert.deepEqual(Array.from(view.logs,x=>x.message),['Known entry']);
});
test('C3 panel only carries explicit safe mailbox counts for a same-scope log',async()=>{
 const f=fixture();
 f.data.automationRunLogs={...f.scope(),entries:[
  {at:1,code:'expedition-mail.state',message:'',data:{pending:28,eligible:0,private:'fixture-hidden'}},
  {at:2,code:'expedition-mail.state',message:'',data:{pending:'28',eligible:2}},
  {at:3,code:'expedition-mail.read-unconfirmed',message:'',data:{pending:28,eligible:8}},
  {at:4,code:'expedition-mail.state',message:'',data:{pending:-1,eligible:2.4}},
 ]};
 const {logs}=await f.client.read();
 assert.deepEqual(JSON.parse(JSON.stringify(logs)),[
  {at:1,code:'expedition-mail.state',message:'',mailCounts:{pending:28,eligible:0}},
  {at:2,code:'expedition-mail.state',message:'',mailCounts:{eligible:2}},
  {at:3,code:'expedition-mail.read-unconfirmed',message:''},
  {at:4,code:'expedition-mail.state',message:''},
 ]);
});

test('full views prove admission twice and stop before heavy reads when the document changes',async()=>{
 const f=fixture();let admissions=0;const admit=async()=>{++admissions;return {allowed:true,snapshot:f.scope()};};
 const api=f.c.Cor3InPageControlsFactory.create({...f.deps,admit});await api.read(f.scope());assert.equal(admissions,2);
 const first=f.scope(),get=f.deps.store.get;f.deps.store.get=async keys=>{const result=await get(keys);f.changeScope();return result;};
 f.reads.length=0;await assert.rejects(api.read(first),/PAGE_CHANGED/);assert.equal(f.reads.length,1);
});
test('unknown, paused or changed account/document cannot write or dispatch',async()=>{for(const mode of ['unbound','paused','changed']){const f=fixture(),scope=f.scope();if(mode==='unbound')f.unadmit();if(mode==='paused')f.deny();if(mode==='changed')f.changeScope();await assert.rejects(f.client.saveMerc({enabled:false},scope));await assert.rejects(f.client.refresh('markets',scope));assert.equal(f.writes.length,0);assert.equal(f.requests.length,0);}});
test('the screenshot sequence renders as history without suggesting a running job',async()=>{
 const f=fixture(),statuses=['done','done','running','pending'];
 f.data.autoJobsTracker=statuses.map((status,i)=>({jobId:'job-'+i,name:'File Decryption',status}));
 f.data.autoJobsTrackerUpdatedAt=9111;
 const view=await f.client.read();
 assert.equal(view.jobs.batch,null);
 assert.equal(view.jobs.executor,'idle');
 assert.deepEqual(Array.from(view.jobs.recent.rows,x=>x.status),['done','done','unconfirmed','start-unconfirmed']);
 assert.deepEqual(f.data.autoJobsTracker.map(x=>x.status),statuses);
 assert.equal(f.requests.length+f.writes.length,0);

 const nodes=new Map(),el=id=>{
  if(!nodes.has(id))nodes.set(id,{dataset:{},children:[],replaceChildren(...children){this.children=children;},append(child){this.children.push(child);}});
  return nodes.get(id);
 };
 Object.assign(f.c,{current:view,el,date:String,resultsKey:'',
  document:{createElement:()=>({dataset:{}})},shell:{},errors:{}});
 const ui=src('inpage-controls.js');
 vm.runInContext(c3CopySource+c3FormatSource+ui.slice(ui.indexOf(' function jobProgress(batch)'),ui.indexOf(' const pageWaitLabels=')),f.c);
 f.c.renderJobs(view.jobs);
 assert.equal(el('jobCard').dataset.phase,'idle');
 assert.equal(el('jobProgress').textContent,'等待上轮委托结果');
 const until=Date.now()+1200000;
 assert.equal(f.c.jobProgress({phase:'complete',total:0,lockedCount:2,unlockAt:until}),
  '小游戏冷却影响 2 单 · 最早 '+f.c.jobClockTime(until)+' 解锁');
 assert.doesNotMatch(f.c.jobProgress({phase:'complete',total:0,lockedCount:2,unlockAt:1}),/解锁/);
 assert.deepEqual(el('jobResults').children.map(x=>x.dataset.result),['done','done','unconfirmed','start-unconfirmed']);
 assert.deepEqual(el('jobResults').children.map(x=>x.textContent),[
  '成功 · File Decryption','成功 · File Decryption','结果未确认 · File Decryption','未确认启动 · File Decryption'
 ]);
 const active={phase:'running',results:f.data.autoJobsTracker,total:4,processed:2};
 f.c.renderJobs({...view.jobs,batch:active});
 assert.equal(el('jobCard').dataset.phase,'active');
 assert.equal(el('jobResults').children[2].textContent,'执行中 · File Decryption');
 f.c.renderJobs({...view.jobs,batch:{...active,phase:'unconfirmed'}},active);
 assert.equal(el('jobResults').children[2].textContent,'结果未确认 · File Decryption');
});
test('reopening C3 shows matching batch progress and rows while the full read is pending',async()=>{
 const f=fixture(),scope=f.scope(),nodes=new Map(),panel={hidden:false};
 const el=id=>{
  if(!nodes.has(id))nodes.set(id,{dataset:{},children:[],replaceChildren(){this.children=[];},append(child){this.children.push(child);}});
  return nodes.get(id);
 };
 const running={phase:'running',total:4,processed:1,results:[
  {name:'First job',status:'done'},{name:'Second job',status:'running'},
  {name:'Third job',status:'pending'},{name:'Fourth job',status:'pending'},
 ]};
 const finished={phase:'complete',total:4,processed:4,summary:{done:1,failed:2,skipped:1},results:[
  {name:'First job',status:'done'},{name:'Second job',status:'failed'},
  {name:'Third job',status:'skipped'},{name:'Fourth job',status:'failed'},
 ]};
 let snapshot={scope,batch:running,queue:{active:'auto-jobs',queued:[]},allowed:true},open,close,pending,resolve,scopeChecks=0;
 const launcherBatches=[],launcherQueues=[];
 const view={scope,jobs:{batch:running,executor:'active'}};
 const shell={onOpen:fn=>{open=fn;},onClose:fn=>{close=fn;},
  setTaskStatus:batch=>launcherBatches.push(batch),setQueueStatus:status=>launcherQueues.push(status.queue)};
 const ui=src('inpage-controls.js');
 const code=(start,end)=>ui.slice(ui.indexOf(start),ui.indexOf(end,ui.indexOf(start)));
 Object.assign(f.c,{current:view,el,panel,host:{dataset:{}},date:String,resultsKey:'',
  document:{visibilityState:'visible',createElement:()=>({dataset:{}})},shell,errors:{},disposed:false,historyParked:false,
  client:()=>({readStatus:()=>snapshot}),verifyVisibleScope(){scopeChecks++;},presetDeleteArmed:false,invalidatePresetPreview(){},choices:[],
  timer:null,clearTimeout(){},schedule(){},
 });
 vm.runInContext(c3CopySource+c3FormatSource+code(' const samePageScope=',' function rememberSections(')
  +code(' function jobProgress(batch)',' function render(view,')
  +code(' shell.onOpen(tab=>',' const selectedJobTypes='),f.c);
 const reader=f.c.createViewReader({
  scope:()=>scope,visible:()=>!panel.hidden,request:()=>new Promise(done=>{resolve=done;}),
  apply:next=>f.c.renderJobs(next.jobs),failed:error=>assert.fail(error),
 });
 f.c.read=()=>pending=reader.read();
 f.c.renderJobs(view.jobs);
 assert.deepEqual(el('jobResults').children.map(row=>row.dataset.result),['done','running','pending','pending']);
 const runningRows=el('jobResults').children;
 close();
 snapshot={...snapshot,batch:finished,queue:{queued:[]}};
 for(let index=0;index<12;index++)f.c.sampleStatus();
 assert.equal(el('jobResults').children,runningRows);
 assert.equal(scopeChecks,0);
 assert.equal(launcherBatches.filter(batch=>batch===finished).length,12);
 assert.equal(launcherQueues.filter(queue=>queue===snapshot.queue).length,12);
 open('tasks');
 await flush();
 assert.equal(scopeChecks,1);
 assert.equal(typeof resolve,'function');
 assert.equal(el('jobProgress').textContent,'本轮已结束 · 4 / 4 · 成功 1 / 失败 2 / 跳过 1');
 const visibleRows=el('jobResults').children;
 assert.deepEqual(visibleRows.map(row=>row.dataset.result),['done','failed','skipped','failed']);
 assert.equal(el('jobBar').value,4);
 resolve({scope,jobs:{batch:finished,executor:'idle'}});
 await pending;
 assert.equal(el('jobResults').children,visibleRows);
});
test('a missing current queue cannot make saved execution history live or confirm idle',async()=>{
 const f=fixture(),scope=f.scope();
 f.data.networkRuntimeStatus={...scope,active:'auto-jobs',queued:[]};
 const client=f.c.Cor3InPageControlsFactory.create({...f.deps,queue:()=>null});
 const view=await client.read();
 assert.equal(view.jobs.executor,'unverified');
 assert.equal(view.jobs.batch,null);
 assert.equal(view.queue,null);
});
test('C3 shows the actual start and a local elapsed clock only for a current job',()=>{
 const ui=src('inpage-controls.js'),nodes=new Map();
 const el=id=>nodes.get(id)||nodes.set(id,{}).get(id);
 const write=(node,value)=>node.textContent=value;
 const c=vm.createContext({el,setText:write,setLocalized:(node,render)=>write(node,render()),
  date:at=>new Date(at).toISOString(),formatTag:()=> 'zh-CN'});
 vm.runInContext(c3CopySource+ui.slice(ui.indexOf(' const jobClockFormats'),ui.indexOf(' function renderResultTitle(')),c);
 const batchStartedAt=Date.parse('2026-12-08T14:14:00Z'),currentStartedAt=batchStartedAt+12000;
 c.renderJobTiming({phase:'refreshing',startedAt:batchStartedAt},currentStartedAt);
 assert.equal(el('jobTiming').hidden,true);
 const running={phase:'running',batchStartedAt,currentStartedAt};
 c.renderJobTiming(running,currentStartedAt+65000);
 assert.equal(el('jobBatchTime').textContent,'本轮开始 22:14:00');
 assert.equal(el('jobCurrentTime').textContent,'当前委托 22:14:12 开始 · 已运行 01:05');
 c.renderJobTiming(running,currentStartedAt+72000);
 assert.match(el('jobCurrentTime').textContent,/01:12$/);
 c.renderJobTiming({...running,phase:'complete'},currentStartedAt+72000);
 assert.equal(el('jobBatchTime').hidden,false);
 assert.equal(el('jobCurrentTime').hidden,true);
 c.renderJobTiming(null);
 assert.equal(el('jobTiming').hidden,true);
});
test('panel distinguishes idle, queued, unavailable and an overdue expedition read',()=>{
 const ui=src('inpage-controls.js');
 const c=vm.createContext({});
 vm.runInContext(c3CopySource+ui.slice(ui.indexOf(' const pageWaitLabels='),ui.indexOf(' function renderSolverStatus()')),c);
 const text=queue=>{
  c.queue=queue;
  return vm.runInContext('queueText(queue)',c);
 };
 assert.equal(text(null),'操作状态未读取');
 assert.equal(text({queued:[]}),'空闲');
 assert.match(text({queued:['opaque'],blocked:'game-busy'}),/等待开始.*等待：1\n等待游戏内限时操作结束/);
 const roster={active:'manual-market:roster-usol',queued:['initial-fetch'],blocked:'lease-expired',pageWait:'roster-held-long'};
 assert.match(text(roster),/读取 USOL 远征名单.*等待：1\n远征名单读取持续超时/);
});
test('batch button explains current restrictions without relying on saved task history',()=>{
 const ui=src('inpage-controls.js');
 const c=vm.createContext({});
 vm.runInContext(c3CopySource+ui.slice(ui.indexOf(' function runDisabledReason('),ui.indexOf(' function jobProgress(')),c);
 const reason=state=>{c.state=state;return vm.runInContext('runDisabledReason(state)',c);};
 const idle={allowed:true,jobs:{executor:'idle'}};
 assert.equal(reason({current:idle,stale:true}),'确认账号后可运行');
 assert.equal(reason({current:{...idle,allowed:false}}),'恢复自动操作后可运行');
 assert.equal(reason({current:idle,busy:true}),'正在确认刚才的请求');
 assert.equal(reason({current:{...idle,jobs:{executor:'unverified'}}}),'正在核对市场任务状态');
 assert.equal(reason({current:{...idle,jobs:{executor:'active'}}}),'已有一轮市场任务，请查看进度');
 assert.equal(reason({current:idle}),'');
});
test('queue pushes preserve displayed settings and history and update only the admitted snapshot',()=>{
 const ui=src('inpage-controls.js'),scope={accountId:'FREEL_FF000009-0009',documentId:'page'};
 const view={scope,jobs:{autoEnabled:true,reportedRunning:false,batch:{phase:'running'},recent:{unconfirmed:true}}};
 const c=vm.createContext({view});
 vm.runInContext(src('job-batch.js'),c);
 vm.runInContext(ui.slice(ui.indexOf(' const samePageScope='),ui.indexOf(' function createViewReader('))+
  ui.slice(ui.indexOf(' function mergeJobEvent('),ui.indexOf(' const identityLabels=')),c);
 const merge=event=>{c.event=event;return vm.runInContext('mergeJobEvent(view,event)',c);};
 const next=merge({scope,batch:null,queue:{...scope,queued:[],active:null}});
 assert.equal(next.jobs.autoEnabled,true);
 assert.equal(next.jobs.recent,view.jobs.recent);
 assert.equal(next.jobs.batch,null);
 assert.equal(next.jobs.executor,'idle');
 assert.equal(merge({scope,batch:null,queue:{...scope,queued:['auto-jobs']}}).jobs.executor,'queued');
 assert.equal(merge({scope,batch:null,queue:null}).jobs.executor,'unverified');
 view.jobs.reportedRunning=true;
 assert.equal(merge({scope,batch:null,queue:{...scope,queued:[]}}).jobs.executor,'unverified');
 assert.equal(merge({scope:{...scope,documentId:'older'},batch:null,queue:null}),null);
});
test('market rows retain their images and nodes until the account document changes',()=>{
 const ui=src('inpage-controls.js');
 class Node{
  constructor(){this.children=[];this.parentNode=null;this.attributes={};this.rebuilds=0;}
  get value(){return Number(this.attributes.value??0);}
  set value(number){this.attributes.value=String(number);}
  replaceChildren(...nodes){for(const child of this.children)child.parentNode=null;this.children=[];this.append(...nodes);this.rebuilds++;}
  append(...nodes){for(const child of nodes){child.remove();this.children.push(child);child.parentNode=this;}}
  insertBefore(child,before){child.remove();this.children.splice(this.children.indexOf(before),0,child);child.parentNode=this;}
  setAttribute(name,value){this.attributes[name]=value;}
  removeAttribute(name){delete this.attributes[name];}
  remove(){if(this.parentNode){this.parentNode.children.splice(this.parentNode.children.indexOf(this),1);this.parentNode=null;}}
 }
 const table=new Node(),icons=[];
 let language='zh',locale=null,lookups=0;
 const context=vm.createContext({
  Cor3UiLanguage:{get:()=>language,locale:()=>locale,message:id=>id==='c3.market.levelRestriction'&&language==='zh'?'游戏标记该市场有升级限制。':id},
  chrome:{runtime:{getURL:path=>{icons.push(path);return path;}}},
  document:{createElement:()=>new Node()},
  el:()=>table,setText:(node,value)=>{node.textContent=value;},
  date:time=>{lookups++;return language+':'+time;},
  view:{scope:{accountId:'FREEL_FF000001-0001',documentId:'doc-a'},jobs:{resets:{home:'2026-12-01T00:00:00Z'},marketReputation:{home:{
   level:3,progress:0,requiredReputation:5000,isLevelLocked:true
  }}}},
 });
 vm.runInContext(src('job-batch.js'),context);
 vm.runInContext(c3CopySource+ui.slice(ui.indexOf(' const fallbackFormatTags='),ui.indexOf(' function date('))+
  ui.slice(ui.indexOf(' const marketIcons='),ui.indexOf(' function renderReloadHelp(')),context);
 const render=()=>vm.runInContext('renderMarketTimes(view)',context);
 render();
 const [home,dark]=table.children,track=home.children[2],last=()=>home.children.at(-1);
 assert.match(last().textContent,/下次刷新 zh:/);
 assert.equal(home.children[1].children[1].textContent,'经验 0 / 5,000');
 assert.equal(track.max,5000);
 assert.equal(track.value,0);
 assert.equal(track.attributes.value,'0');
 assert.equal(home.children[0].children.at(-1).textContent,'CORE');
 assert.match(home.children[1].children[0].attributes.title,/游戏标记该市场有升级限制/);
 assert.equal(dark.children[1].children[1].textContent,'经验 — / —');
 render();
 assert.equal(lookups,1);
 const originalIcon=home.children[0].children[0];
 context.view.jobs.marketReputation.home.progress=4999;
 render();
 assert.equal(home.children[1].children[1].textContent,'经验 4,999 / 5,000');
 assert.equal(track.value,4999);
 assert.equal(home.children[0].children.at(-1).textContent,'CORE');
 assert.equal(lookups,1);
 const rep=context.view.jobs.marketReputation.home;
 rep.progress=5000;
 render();
 assert.equal(home.children[0].children.at(-1).textContent,'已锁级');
 rep.progress=0;
 rep.requiredReputation=null;
 render();
 assert.equal(home.children[0].children.at(-1).textContent,'CORE');
 rep.isMaxLevel=true;
 render();
 assert.equal(home.children[0].children.at(-1).textContent,'满级');
 assert.ok(Object.hasOwn(home.children[0].children.at(-1).attributes,'data-max'));
 rep.isMaxLevel=false;
 rep.isLevelLocked=false;
 rep.progress=5000;
 rep.requiredReputation=5000;
 render();
 assert.equal(home.children[0].children.at(-1).textContent,'CORE');
 assert.equal(home.children[1].children[0].attributes.title,undefined);
 language='en';
 render();
 assert.match(last().textContent,/下次刷新 en:/);
 assert.equal(lookups,2);
 assert.equal(table.rebuilds,1);
 assert.equal(icons.length,4);
 assert.equal(table.children[0],home);
 assert.equal(table.children[1],dark);
 assert.equal(home.children[0].children[0],originalIcon);
 locale={id:'en',formatTag:'en-IN'};
 rep.progress=123456;rep.requiredReputation=150000;
 render();
 assert.equal(home.children[1].children[1].textContent,'经验 1,23,456 / 1,50,000');
 assert.equal(home.children[0].children.at(-1).textContent,'CORE');
 assert.equal(table.rebuilds,1);
 context.view.jobs.marketReputation.home=null;
 render();
 assert.equal(home.children.length,3);
 assert.equal(home.children[0].children.length,2);
 assert.equal(home.children[1].children[1].textContent,'经验 — / —');
 context.view.scope.documentId='doc-b';
 render();
 assert.notEqual(table.children[0],home);
 assert.equal(table.rebuilds,2);
 assert.equal(icons.length,8);
});
test('unrenderable cached timestamps display unread instead of rejecting the page view',()=>{
 const source=src('inpage-controls.js'),start=source.indexOf(' const dateFormats=');
 const context=vm.createContext({Cor3UiLanguage:{get:()=> 'en'}});
 vm.runInContext(c3CopySource+source.slice(start,source.indexOf(' const errors=',start)),context);
 const format=time=>{context.time=time;return vm.runInContext('date(time)',context);};
 assert.equal(format(9e15),'未读取');
 assert.equal(format(0),'未读取');
 assert.match(format(Date.UTC(2026,11,1,0,0)),/\b0?8:00:00\b/);
});
test('cache timestamps use the selected format metadata and retain Shanghai time',()=>{
 const source=src('inpage-controls.js'),start=source.indexOf(' const dateFormats='),time=Date.UTC(2026,11,1,0,0);
 let tag='en-US';
 const context=vm.createContext({Cor3UiLanguage:{locale:()=>({formatTag:tag}),get:()=>assert.fail('metadata bypasses legacy fallback')},time});
 vm.runInContext(c3CopySource+source.slice(start,source.indexOf(' const errors=',start)),context);
 const render=()=>vm.runInContext('date(time)',context);
 assert.match(render(),/12\/1\/2026.*\b0?8:00:00\b/);
 tag='en-GB';
 assert.match(render(),/01\/12\/2026.*\b0?8:00:00\b/);
 tag='de-DE';
 assert.match(render(),/1\.12\.2026.*\b0?8:00:00\b/);
 tag='ja-JP';
 assert.match(render(),/2026\/12\/1.*\b0?8:00:00\b/);
});
test('identical C3 snapshots reuse cache and log labels while live notices keep updating',()=>{
 const ui=src('inpage-controls.js'),values={},writes={},logFormats=[];
 const start=ui.indexOf(' function renderViewDates('),end=ui.indexOf(' const marketIcons=',start);
 const view={
  scope:{accountId:'FREEL_FF000001-0001',documentId:'a'},
  loadout:{at:12},dailyClaim:true,mercRetryAt:30,readStatus:{drone:'ready'},
  cache:{marketDataUpdatedAt:1,darkMarketDataUpdatedAt:2,soyuzMarketDataUpdatedAt:3,usolMarketDataUpdatedAt:4,
   expeditionsDataUpdatedAt:5,droneDataUpdatedAt:6,dailyOpsUpdatedAt:7},
  logs:Array.from({length:10},(_,index)=>({at:100+index,code:'test',message:'message '+index})),
 };
 let now=20,locale='en',dates=0,reloads=0;
 const context=vm.createContext({
  Cor3UiLanguage:{locale:()=>({id:locale,formatTag:locale}),logText:(_code,text)=>{logFormats.push(text);return text;}},
  Date:{now:()=>now},formatTag:()=>locale,el:id=>id,
  setText(id,text){values[id]=text;writes[id]=(writes[id]??0)+1;},
  date(value){dates++;return locale+':'+value;},tDaily:()=> 'claimed',renderReloadHelp(){reloads++;},
 });
 vm.runInContext(c3CopySource+ui.slice(start,end),context);
 for(let index=0;index<10;index++)context.renderViewDates(structuredClone(view));
 assert.equal(dates,39);
 assert.equal(logFormats.length,10);
 assert.deepEqual([writes.loadoutAt,writes.dailyCache,writes.cache,writes.logs],[1,1,1,1]);
 assert.equal(reloads,10);
 assert.match(values.mercRetry,/en:30/);
 now=31;
 context.renderViewDates(structuredClone(view));
 assert.equal(values.mercRetry,'');
 view.logs[0].message='new log';
 context.renderViewDates(structuredClone(view));
 assert.deepEqual([writes.cache,writes.logs],[1,2]);
 assert.match(values.logs,/new log/);
 view.cache.marketDataUpdatedAt=200;
 context.renderViewDates(structuredClone(view));
 assert.deepEqual([writes.cache,writes.logs],[2,2]);
 assert.match(values.cache,/HOME en:200/);
 locale='fr';
 context.renderViewDates(structuredClone(view));
 assert.deepEqual([writes.cache,writes.logs],[3,3]);
 assert.match(values.cache,/HOME fr:200/);
 view.scope.documentId='b';
 context.renderViewDates(structuredClone(view));
 assert.deepEqual([writes.cache,writes.logs],[4,4]);
});
test('expansion preferences remember deliberate changes and restore without an initial write',()=>{
 const ui=src('inpage-controls.js');
 const c=vm.createContext({});
 vm.runInContext(ui.slice(ui.indexOf(' function rememberSections('),ui.indexOf(' if(window.top')),c);
 const section=(id,open)=>({id,open,addEventListener(_name,fn){this.toggle=fn;}});
 const writes=[],options={getItem:()=>JSON.stringify({loadoutSection:true,mercSection:false,stale:true}),setItem:(_key,value)=>writes.push(JSON.parse(value))};
 const loadout=section('loadoutSection',false),merc=section('mercSection',true);
 c.rememberSections([loadout,merc],()=>options);
 assert.equal(loadout.open,true);
 assert.equal(merc.open,false);
 loadout.toggle();
 assert.equal(writes.length,0);
 loadout.open=false;
 loadout.toggle();
 assert.deepEqual(writes,[{loadoutSection:false,mercSection:false}]);
});
test('collapsed C3 can sample same-document live queue without opening the panel or contacting the background',()=>{
 const f=fixture(),scope=f.scope();let connection='CENTER_CONNECTED',net={...scope,active:'initial-fetch',queued:['auto-daily'],lease:{owner:'initial-fetch'}};
 const client=f.c.Cor3InPageControlsFactory.create({...f.deps,identity:{snapshot:f.scope,status:()=>({code:connection})},admit:()=>assert.fail('local sample must not probe'),queue:()=>net});
 assert.equal(client.readStatus().queue.active,'initial-fetch');assert.equal(client.readStatus().queue.queued.length,1);
 connection='CENTER_PROBE_TIMEOUT';assert.equal(client.readStatus().queue,null);assert.equal(client.readStatus().scope,null);
 connection='CENTER_CONNECTED';f.changeScope();assert.equal(client.readStatus().queue,null);
 net={...f.scope(),active:null,queued:[]};assert.equal(client.readStatus().queue.active,'');
 assert.equal(f.reads.length+f.writes.length+f.requests.length,0);
});
test('public controls whitelist rejects arbitrary settings, purchases and equipment ids',async()=>{const f=fixture();await assert.rejects(f.client.refresh('purchaseSpecialist',f.scope()));await assert.rejects(f.client.saveMerc({bearerToken:'no'},f.scope()));await assert.rejects(f.client.saveMerc({launchExpedition:true},f.scope()));await assert.rejects(f.client.equip('hardware','not-owned',true,f.scope()));await assert.rejects(f.client.equip('hardware','cpu-new',false,f.scope()));assert.equal(f.writes.length,0);assert.equal(f.requests.length,0);});
test('one atomic budgeted save enables native expedition logic and preserves other fields',async()=>{const f=fixture();await f.client.saveMerc({enabled:true,autoClaim:true,autoDecide:true,autoChooseMerc:false,mercenaryId:null,locationConfigId:null,applyMercCostLimiter:true,maxMercCost:5000,pauseBelowCredits:true,minCredits:10000},f.scope());assert.equal(f.writes.length,1);assert.equal(f.data.autoSendMerc.enabled,true);assert.equal(f.data.autoSendMerc.hasInsurance,true);assert.equal(f.data.autoSendMerc.legacyOther,'preserve');assert.equal(f.data.autoSendMerc.mercenaryName,'');assert.equal(f.requests.length,0);});
test('new unbudgeted automation, malformed amounts and unknown selections are rejected',async()=>{const f=fixture();for(const patch of [{enabled:true},{enabled:true,applyMercCostLimiter:false},{maxMercCost:-1},{maxMercCost:NaN},{maxMercCost:1000000},{minCredits:Infinity},{autoClaim:'true'},{mercenaryId:'foreign'},{locationConfigId:'foreign'}])await assert.rejects(f.client.saveMerc(patch,f.scope()));assert.equal(f.writes.length,0);});
test('existing budgets permit changing a single field and disabling remains available',async()=>{const f=fixture();Object.assign(f.data.autoSendMerc,{enabled:true,applyMercCostLimiter:true,maxMercCost:5000,pauseBelowCredits:true,minCredits:1000});await f.client.saveMerc({autoClaim:true},f.scope());assert.equal(f.data.autoSendMerc.maxMercCost,5000);delete f.data.autoSendMerc.minCredits;await f.client.saveMerc({enabled:false},f.scope());assert.equal(f.data.autoSendMerc.enabled,false);});
test('C3 can configure either mercenary budget protection independently while preserving saved amounts',async()=>{
 const f=fixture(),scope=f.scope();
 await f.client.saveMerc({enabled:true,applyMercCostLimiter:false,pauseBelowCredits:true,minCredits:1000},scope);
 assert.equal(f.data.autoSendMerc.enabled,true);
 assert.equal(f.data.autoSendMerc.maxMercCost,undefined);
 await f.client.saveMerc({pauseBelowCredits:false},scope);
 assert.equal(f.data.autoSendMerc.pauseBelowCredits,false);
 assert.equal(f.data.autoSendMerc.minCredits,1000);
 await assert.rejects(f.client.saveMerc({applyMercCostLimiter:true},scope),/PAGE_BUDGET_REQUIRED/);
 await f.client.saveMerc({applyMercCostLimiter:true,maxMercCost:0},scope);
 assert.equal(f.data.autoSendMerc.maxMercCost,0);
 delete f.data.autoSendMerc.maxMercCost;
 await f.client.saveMerc({autoClaim:false},scope);
 assert.equal(f.data.autoSendMerc.autoClaim,false);
 assert.equal(f.requests.length,0);
});
test('native mercenary settings round trip through C3 into the actual decision and selection rules',async()=>{
 const f=fixture(),scope=f.scope();
 vm.runInContext(src('expedition-priority.js'),f.c);
 const settings={hasInsurance:false,ignoreEliteMerc:true,autoChooseMerc:true,decisionWeightsEnabled:true,
  lootWeight:0,riskWeight:-99,getRidOfVeterans:true,mercenaryId:'merc-one'};
 await f.client.saveMerc(settings,scope);
 const view=await f.client.read(scope);
 for(const [key,value] of Object.entries(settings))assert.equal(view.merc[key],value);
 assert.equal(f.data.autoSendMerc.mercenaryName,'Flare');
 const rules=f.c.Cor3ExpeditionPriority;
 const ordinary=rules.resolveDecisionOverrides(f.data.autoSendMerc,12,false);
 const veteran=rules.resolveDecisionOverrides(f.data.autoSendMerc,12,true);
 assert.deepEqual([ordinary.lootWeight,ordinary.riskWeight,veteran.lootWeight,veteran.riskWeight],[0,-99,1,10]);
 const mercenaries=[{id:'merc-one',status:'AVAILABLE'},{id:'other',status:'AVAILABLE'}];
 assert.equal(rules.selectMercenary(mercenaries,{'merc-one':{totalCost:1000},other:{totalCost:10}},f.data.autoSendMerc).id,'merc-one');
 await assert.rejects(f.client.saveMerc({lootWeight:99.5},scope),/PAGE_SETTING_INVALID/);
 await assert.rejects(f.client.saveMerc({riskWeight:100},scope),/PAGE_SETTING_INVALID/);
 assert.equal(f.requests.length,0);
});
test('unavailable drone cannot be enabled; existing repair and pinned settings remain intact',async()=>{const f=fixture();f.data.droneData=null;await assert.rejects(f.client.saveDrone({enabled:true},f.scope()));assert.equal(f.writes.length,0);f.data.droneData={drone:{}};await f.client.saveDrone({enabled:true,autoChooseLocation:true},f.scope());assert.equal(f.data.autoDrone.enabled,true);assert.equal(f.data.autoDrone.repairEnabled,true);});
test('refresh distinguishes a queued market request from completed work and never buys or launches',async()=>{const f=fixture();assert.equal((await f.client.refresh('markets',f.scope())).phase,'queued');await f.client.refresh('loadout',f.scope());assert.deepEqual(f.requests.map(r=>r.action),['refreshAllMarketsSeq','requestLoadout']);assert.ok(f.requests.every(r=>r.centerIdentityDocumentId==='doc-one'));});
test('owned hardware change uses the queue, a fresh preflight and actual observed loadout',async()=>{const f=fixture();await f.client.equip('hardware','cpu-new',true,f.scope());await flush();const view=await f.client.read();assert.equal(view.operation.phase,'observed');assert.equal(f.network.current(),null);assert.equal(f.requests.filter(r=>r.action==='equipHardware').length,1);assert.equal(f.requests.filter(r=>r.action==='requestLoadout').length,2);assert.ok(f.data.loadoutData.equippedHardware.cpu.id==='cpu-new');});
test('software install and uninstall follow equippedSoftware rather than invented installed flags',async()=>{const f=fixture();await f.client.equip('software','sw-one',true,f.scope());await flush();assert.equal((await f.client.read()).loadout.software[0].installed,true);await f.client.equip('software','sw-one',false,f.scope());await flush();assert.equal((await f.client.read()).loadout.software[0].installed,false);assert.ok(f.requests.some(r=>r.action==='unequipSoftware'));});
test('partial loadout cache cannot confirm an uninstall or release its endpoint',async()=>{
 const f=fixture(),software=f.data.loadoutData.ownedSoftware[0];
 f.data.loadoutData.equippedSoftware=[software];f.mode('unconfirmed');
 await f.client.equip('software',software.id,false,f.scope());await flush();
 assert.equal((await f.client.read()).operation.phase,'unconfirmed');
 for(const incomplete of [{ownedSoftware:[software]}, {equippedSoftware:[]}, {ownedSoftware:[software],equippedSoftware:[null]}]){
  f.data.loadoutData=incomplete;f.data.loadoutUpdatedAt=f.clock();
  assert.equal((await f.client.read()).operation.phase,'unconfirmed');
  assert.equal(f.network.snapshot().blocked,'equipment-unconfirmed');
 }
 f.data.loadoutData={ownedSoftware:[software],equippedSoftware:[]};f.data.loadoutUpdatedAt=f.clock();
 assert.equal((await f.client.read()).operation.phase,'observed');
 assert.equal(f.network.current(),null);
 assert.equal(f.requests.filter(r=>r.action==='unequipSoftware').length,1);
});
test('a refused duplicate does not overwrite the admitted queued equipment request',async()=>{
 const f=fixture();f.network.enqueue('auto-daily',()=>{});
 const original=await f.client.equip('hardware','cpu-new',true,f.scope());
 assert.equal(original.phase,'queued');
 await assert.rejects(f.client.equip('hardware','cpu-old',true,f.scope()),/PAGE_EQUIPMENT_PENDING/);
 const view=await f.client.read();
 assert.equal(view.operation.id,original.id);
 assert.equal(f.writes.length,1);
});
test('already equipped hardware is only verified, with no duplicate mutation',async()=>{const f=fixture();await f.client.equip('hardware','cpu-old',true,f.scope());await flush();assert.equal((await f.client.read()).operation.phase,'observed');assert.ok(!f.requests.some(r=>r.action==='equipHardware'));});
test('unconfirmed equip holds endpoint ownership and a later observed update reconciles it',async()=>{const f=fixture();f.mode('unconfirmed');await f.client.equip('hardware','cpu-new',true,f.scope());await flush();let view=await f.client.read();assert.equal(view.operation.phase,'unconfirmed');assert.equal(f.network.snapshot().blocked,'equipment-unconfirmed');await assert.rejects(f.client.equip('hardware','cpu-new',true,f.scope()));f.data.loadoutData.equippedHardware.cpu=f.data.loadoutData.ownedHardware[1];f.data.loadoutUpdatedAt=f.clock();view=await f.client.read();assert.equal(view.operation.phase,'observed');assert.equal(f.network.current(),null);});
test('identity revoked while waiting in queue cannot issue an equipment command',async()=>{const f=fixture();let first;f.network.enqueue('auto-daily',task=>first=task);await f.client.equip('hardware','cpu-new',true,f.scope());f.changeScope();f.network.pump();assert.equal(first.valid(),false);await flush();assert.equal(f.requests.length,0);});

test('content adapter keeps a private local permit and the manifest exposes no MAIN command bridge',()=>{const body=src('content.js');assert.match(body,/const localPermit=Symbol\('inpage-controls'\)/);assert.match(body,/permit!==localPermit&&sender\?\.id!==chrome\.runtime\.id/);const m=JSON.parse(src('manifest.json'));const entry=m.content_scripts.find(e=>e.js.includes('inpage-controls.js'));assert.ok(!entry.world||entry.world==='ISOLATED');assert.ok(entry.js.indexOf('inpage-controls-core.js')<entry.js.indexOf('content.js'));assert.ok(entry.js.indexOf('inpage-controls.js')>entry.js.indexOf('content.js'));assert.ok(!m.web_accessible_resources.some(r=>r.resources.some(x=>x.startsWith('inpage-controls'))));assert.ok(!src('inpage-controls.js').includes('window.postMessage'));assert.match(src('inpage-controls.js'),/if\(!event\.isTrusted\)/);});

test('recent task errors are readable without starting tasks and never project credentials or game payloads',async()=>{const f=fixture();f.data.autoJobsTracker=[{jobId:'one',name:'File Decryption',status:'failed',error:'Bearer fake-secret-token',conditions:{privatePayload:'do-not-project'}}];f.data.autoJobsTrackerUpdatedAt=9999;const view=await f.client.read();assert.equal(view.jobs.batch,null);assert.equal(view.jobs.recent.at,9999);assert.equal(view.jobs.recent.rows[0].status,'failed');assert.equal(view.jobs.recent.rows[0].error,'Bearer [REDACTED]');assert.ok(!JSON.stringify(view.jobs).includes('privatePayload'));assert.equal(f.requests.length,0);assert.equal(f.writes.length,0);});

test('automatic market default and saved off preference do not alter expedition, daily, pause or solver settings',async()=>{const f=fixture(),before=structuredClone({merc:f.data.autoSendMerc,drone:f.data.autoDrone,markets:f.data.autoUpdateMarkets,daily:f.data.autoDailyHackEnabled,helper:f.data.helperMode});assert.equal((await f.client.read()).jobs.autoEnabled,true);await f.client.saveAutoMarket(false,['Data Download'],f.scope());assert.equal((await f.client.read()).jobs.autoEnabled,false);assert.deepEqual({merc:f.data.autoSendMerc,drone:f.data.autoDrone,markets:f.data.autoUpdateMarkets,daily:f.data.autoDailyHackEnabled,helper:f.data.helperMode},before);assert.equal(f.requests.length,0);});
test('automatic market preference requires the same admitted account and an explicit nonempty enabled type selection',async()=>{const f=fixture(),scope=f.scope();await assert.rejects(f.client.saveAutoMarket(true,[],scope),/TYPES_EMPTY/);await assert.rejects(f.client.saveAutoMarket(true,['invented action'],scope),/SETTING_INVALID/);f.changeScope();await assert.rejects(f.client.saveAutoMarket(true,['Data Download'],scope),/PAGE_CHANGED/);assert.equal(f.writes.length,0);});

test('a background equipment recheck observes the late result without opening C3 or duplicating the write',async()=>{
 const f=fixture();f.mode('unconfirmed');await f.client.equip('hardware','cpu-new',true,f.scope());await flush();
 assert.equal(f.network.snapshot().blocked,'equipment-unconfirmed');
 f.data.loadoutData.equippedHardware.cpu=f.data.loadoutData.ownedHardware[1];f.data.loadoutUpdatedAt=f.clock();
 await f.client.recheckEquipment();assert.equal(f.network.current(),null);
 assert.equal(f.requests.filter(r=>r.action==='equipHardware').length,1);
});
test('page reload opt-out and expedition fallback interval are bound to the current document',async()=>{
 const f=fixture(),scope=f.scope();await f.client.saveAutoReload(false,scope);
 await f.client.saveMerc({checkIntervalMinutes:12},scope);
 assert.equal(f.data.pageAutoReloadEnabled,false);assert.equal(f.data.autoSendMerc.checkIntervalMinutes,12);assert.equal(f.data.autoSendMerc.enabled,false);
 await assert.rejects(f.client.saveMerc({checkIntervalMinutes:4},scope));f.changeScope();
 await assert.rejects(f.client.saveAutoReload(true,scope));assert.equal(f.data.pageAutoReloadEnabled,false);
});

test('C3 stores independent expedition goals without changing dispatch switches or retained settings',async()=>{
 const f=fixture();
 await f.client.saveMerc({goal:'economy'},f.scope());
 await f.client.saveDrone({goal:'fast'},f.scope());
 const view=await f.client.read(f.scope());
 assert.equal(view.merc.goal,'economy');
 assert.equal(view.drone.goal,'fast');
 assert.equal(f.data.autoSendMerc.enabled,false);
 assert.equal(f.data.autoDrone.enabled,false);
 assert.equal(f.data.autoSendMerc.hasInsurance,true);
 assert.equal(f.data.autoDrone.repairEnabled,true);
 await assert.rejects(f.client.saveMerc({goal:'unrecognized'},f.scope()),/PAGE_SETTING_INVALID/);
 f.data.droneData=null;
 await assert.rejects(f.client.saveDrone({goal:'low-risk',enabled:true},f.scope()),/PAGE_DRONE_UNAVAILABLE/);
 assert.equal(f.writes.length,2);
 assert.deepEqual(f.requests,[]);
});

test('changing only an expedition goal reads only the relevant settings and preserves missing roster pins',async()=>{
 const f=fixture();
 Object.assign(f.data.autoSendMerc,{mercenaryId:'prior-merc',locationConfigId:'prior-place'});
 await f.client.saveMerc({goal:'economy'},f.scope());
 assert.deepEqual(f.reads.map(keys=>Array.isArray(keys)?Array.from(keys):keys),[['autoSendMerc'],'autoSendMerc']);
 assert.deepEqual(f.writes[0].patch,{goal:'economy'});
 assert.equal(f.data.autoSendMerc.mercenaryId,'prior-merc');
 assert.equal(f.data.autoSendMerc.locationConfigId,'prior-place');
 await f.client.saveMerc({},f.scope());
 assert.equal(f.writes.length,1);
});

test('invalid drone values neither read as available nor allow dispatch to be enabled',async()=>{
 const f=fixture();
 for(const drone of [true,9,[],undefined]){
  f.data.droneData={drone};
  const view=await f.client.read();
  assert.equal(view.readStatus.drone,'unread');
  assert.equal(view.droneAvailable,false);
  await assert.rejects(f.client.saveDrone({enabled:true},f.scope()),/PAGE_DRONE_UNAVAILABLE/);
 }
 assert.equal(f.writes.length,0);
});

test('reward-space sales are off by default and only an admitted account can persist an opt-in',async()=>{
 const f=fixture(),scope=f.scope();
 assert.equal((await f.client.read()).autoSellRewardSpace,false);
 assert.equal((await f.client.saveRewardSpaceSale(true,scope)).phase,'saved');
 assert.equal((await f.client.read()).autoSellRewardSpace,true);
 assert.equal(f.data.autoDrone.enabled,false);
 f.changeScope();
 await assert.rejects(f.client.saveRewardSpaceSale(false,scope),/PAGE_CHANGED/);
 assert.equal(f.data.autoSellForExpeditionRewards,true);
});

test('C3 saves rarity per admitted account and preserves an explicit empty selection',async()=>{
 const f=fixture(),scope=f.scope();
 vm.runInContext(src('stash-space.js'),f.c);
 assert.deepEqual([...(await f.client.read()).rewardSaleTiers],['COMMON','RARE']);
 assert.equal((await f.client.saveRewardSaleTiers(['EPIC','COMMON'],scope)).phase,'saved');
 assert.deepEqual([...(await f.client.read()).rewardSaleTiers],['COMMON','EPIC']);
 await assert.rejects(f.client.saveRewardSaleTiers(['QUEST'],scope),/PAGE_SETTING_INVALID/);
 await f.client.saveRewardSaleTiers([],scope);
 assert.deepEqual([...(await f.client.read()).rewardSaleTiers],[]);
 assert.equal(f.data.autoSellForExpeditionRewards,undefined);
 f.changeScope();
 await assert.rejects(f.client.saveRewardSaleTiers(['RARE'],scope),/PAGE_CHANGED/);
});

test('C3 persists manual sale limits with their enabled state and verifies the account',async()=>{
 const f=fixture(),scope=f.scope();
 vm.runInContext(src('stash-space.js'),f.c);
 assert.deepEqual({...((await f.client.read()).rewardSalePriceLimits)},{
  enabled:false,unitCredits:5000,stackCredits:20000,
 });
 const selected={enabled:true,unitCredits:7500,stackCredits:9000};
 assert.equal((await f.client.saveRewardSalePriceLimits(selected,scope)).phase,'saved');
 assert.deepEqual({...((await f.client.read()).rewardSalePriceLimits)},selected);
 await assert.rejects(f.client.saveRewardSalePriceLimits({...selected,stackCredits:0},scope),/PAGE_SETTING_INVALID/);
 await f.client.saveRewardSalePriceLimits({...selected,enabled:false},scope);
 assert.deepEqual({...((await f.client.read()).rewardSalePriceLimits)},{...selected,enabled:false});
 assert.equal(f.data.autoSellForExpeditionRewards,undefined);
 f.changeScope();
 await assert.rejects(f.client.saveRewardSalePriceLimits(selected,scope),/PAGE_CHANGED/);
});

test('C3 exposes all retained drone preferences and clean route choices',async()=>{
 const f=fixture();
 const preferences={enabled:false,paused:true,autoClaim:false,autoDecide:true,autoChooseLocation:false,fullChargeOnly:true,
  repairEnabled:true,repairOnLowBattery:false,pauseOnRepairFail:false,decisionWeightsEnabled:true,
  repairDurabilityThreshold:45,lowBatteryThreshold:15,lootWeight:0,riskWeight:-12,goal:'fast',
  locationConfigId:'site-one',missionId:'run-one'};
 Object.assign(f.data.autoDrone,preferences,{unused:'keep private'});
 f.data.droneData.locations=[null,{id:'site-one',name:'First site',data:'private',missions:[null,{id:'run-one',name:'Short run',raw:'private'}]},
  {id:'!invalid',name:'Unavailable'},{id:'site-two',missions:[{id:'run-two'}]}];
 const view=await f.client.read(f.scope());
 assert.deepEqual(JSON.parse(JSON.stringify(view.drone)),preferences);
 assert.deepEqual(JSON.parse(JSON.stringify(view.droneLocations)),[
  {id:'site-one',name:'First site',missions:[{id:'run-one',name:'Short run'}]},
  {id:'site-two',name:'site-two',missions:[{id:'run-two',name:'run-two'}]}
 ]);
 assert.equal(view.merc.repairEnabled,undefined);
 const changes={repairEnabled:false,repairOnLowBattery:true,pauseOnRepairFail:true,decisionWeightsEnabled:false,
  repairDurabilityThreshold:99,lowBatteryThreshold:1,lootWeight:-99,riskWeight:99};
 await f.client.saveDrone(changes,f.scope());
 assert.deepEqual(f.writes.at(-1),{key:'autoDrone',patch:changes});
 assert.equal(f.data.autoDrone.unused,'keep private');
 assert.equal(f.data.autoDrone.autoClaim,false);
 assert.equal(f.data.autoDrone.paused,true);
 assert.equal(f.data.autoDrone.missionId,'run-one');
 assert.deepEqual(f.requests,[]);
});

test('drone route preferences validate the mission in its chosen destination and clear old selections atomically',async()=>{
 const f=fixture();
 Object.assign(f.data.autoDrone,{locationConfigId:'site-one',missionId:'run-one'});
 f.data.droneData.locations=[
  {id:'site-one',missions:[{id:'run-one'}]},
  {id:'site-two',missions:[{id:'run-two'}]}
 ];
 for(const patch of [
  {missionId:'run-two'},{locationConfigId:'unknown'},{locationConfigId:'site-two',missionId:'run-one'},
  {locationConfigId:null,missionId:'run-one'},{missionId:'<invalid>'}
 ])await assert.rejects(f.client.saveDrone(patch,f.scope()),/PAGE_SELECTION_UNAVAILABLE/);
 for(const patch of [
  {repairEnabled:'yes'},{repairDurabilityThreshold:0},{lowBatteryThreshold:100},
  {lootWeight:-100},{riskWeight:1.5},{riskWeight:null}
 ])await assert.rejects(f.client.saveDrone(patch,f.scope()),/PAGE_SETTING_INVALID/);
 assert.equal(f.writes.length,0);
 await f.client.saveDrone({locationConfigId:'site-two'},f.scope());
 assert.deepEqual(f.writes.at(-1).patch,{locationConfigId:'site-two',missionId:null});
 await f.client.saveDrone({missionId:'run-two'},f.scope());
 assert.equal(f.data.autoDrone.missionId,'run-two');
 f.data.droneData=null;
 await f.client.saveDrone({autoClaim:false},f.scope());
 assert.equal(f.data.autoDrone.missionId,'run-two');
 await f.client.saveDrone({locationConfigId:null},f.scope());
 assert.equal(f.data.autoDrone.locationConfigId,null);
 assert.equal(f.data.autoDrone.missionId,null);
 assert.equal(f.requests.length,0);
});

test('C3 saves the sprint goal for each account feature without changing switches or balances',async()=>{
 const f=fixture(),scope=f.scope();
 Object.assign(f.data.autoSendMerc,{maxMercCost:2000,minCredits:10000});
 Object.assign(f.data.autoDrone,{fullChargeOnly:true,paused:true});
 await f.client.saveMerc({goal:'sprint'},scope);
 await f.client.saveDrone({goal:'sprint'},scope);
 assert.deepEqual(f.writes,[{key:'autoSendMerc',patch:{goal:'sprint'}},{key:'autoDrone',patch:{goal:'sprint'}}]);
 const view=await f.client.read(scope);
 assert.equal(view.merc.goal,'sprint');
 assert.equal(view.drone.goal,'sprint');
 assert.equal(view.merc.enabled,false);
 assert.equal(view.merc.maxMercCost,2000);
 assert.equal(view.merc.minCredits,10000);
 assert.equal(view.drone.enabled,false);
 assert.equal(view.drone.fullChargeOnly,true);
 assert.equal(view.drone.paused,true);
 f.changeScope();
 await assert.rejects(f.client.saveMerc({goal:'default'},scope),/PAGE_CHANGED/);
 assert.equal(f.writes.length,2);
});

test('smart mercenary budget saves one boolean and preserves all existing budget and goal settings',async()=>{
 const f=fixture();
 const prior={enabled:true,goal:'low-risk',applyMercCostLimiter:true,maxMercCost:900,pauseBelowCredits:true,minCredits:10000};
 Object.assign(f.data.autoSendMerc,prior);
 await assert.rejects(f.client.saveMerc({smartBudgetEnabled:'true'},f.scope()),/PAGE_SETTING_INVALID/);
 await assert.rejects(f.client.saveDrone({smartBudgetEnabled:true},f.scope()),/PAGE_SETTING_UNSUPPORTED/);
 assert.equal(f.writes.length,0);
 await f.client.saveMerc({smartBudgetEnabled:true},f.scope());
 assert.deepEqual(f.writes.at(-1),{key:'autoSendMerc',patch:{smartBudgetEnabled:true}});
 assert.deepEqual(Object.fromEntries(Object.keys(prior).map(key=>[key,f.data.autoSendMerc[key]])),prior);
 const view=await f.client.read(f.scope());
 assert.equal(view.merc.smartBudgetEnabled,true);
 assert.equal(view.retainedSettings.merc.smartBudgetEnabled,true);
 await f.client.saveMerc({smartBudgetEnabled:false},f.scope());
 assert.equal(f.data.autoSendMerc.smartBudgetEnabled,false);
 assert.deepEqual(f.requests,[]);
});

test('a mission-only edit checks the location seen in C3 and the location at commit',async()=>{
 const f=fixture();
 const config=f.data.autoDrone;
 config.locationConfigId='site-one';
 f.data.droneData.locations=[{id:'site-one',missions:[{id:'run-one'}]},{id:'site-two',missions:[{id:'run-two'}]}];
 await assert.rejects(f.client.saveDrone({missionId:'run-one'},f.scope(),'site-two'),/PAGE_DRONE_LOCATION_CHANGED/);
 const guarded=f.deps.store.updateDroneAtLocation.bind(f.deps.store);
 f.deps.store.updateDroneAtLocation=(patch,location)=>{
  Object.assign(config,{locationConfigId:'site-two',missionId:'run-two'});
  return guarded(patch,location);
 };
 await assert.rejects(f.client.saveDrone({missionId:'run-one',repairEnabled:false},f.scope(),'site-one'),/PAGE_DRONE_LOCATION_CHANGED/);
 assert.equal(config.missionId,'run-two');
 assert.equal(config.repairEnabled,true);
 assert.equal(f.writes.length,0);
});

test('C3 keep rules persist to the current account after validation and leave sale opt-in unchanged',async()=>{
 const f=fixture();
 vm.runInContext(src('stash-space.js'),f.c);
 const scope=f.scope();
 assert.equal((await f.client.read()).rewardKeepRules.length,0);
 await assert.rejects(()=>f.client.saveRewardKeepRules('Part = 0',scope),/PAGE_REWARD_KEEP_INVALID/);
 assert.equal(f.writes.length,0);
 const saved=await f.client.saveRewardKeepRules('Ｐａｒｔ = 2\n零件 = 4',scope);
 assert.equal(saved.phase,'saved');
 const view=await f.client.read();
 assert.deepEqual(JSON.parse(JSON.stringify(view.rewardKeepRules)),[{name:'Part',quantity:2},{name:'零件',quantity:4}]);
 assert.equal(view.autoSellRewardSpace,false);
 f.changeScope();
 await assert.rejects(()=>f.client.saveRewardKeepRules('',scope),/PAGE_CHANGED/);
 assert.equal(f.writes.length,1);
});


test('drone charging evidence tracks the actual selected cost and never treats missing offers as zero',async()=>{
 const f=fixture();
 for(const script of ['expedition-goals.js','expedition-priority.js'])vm.runInContext(src(script),f.c);
 f.data.autoDrone={enabled:true,fullChargeOnly:false,goal:'sprint',autoChooseLocation:true};
 f.data.droneDataUpdatedAt=9000;
 const d=f.data.droneData;
 d.battery={current:24,max:100};
 d.locations=[{id:'near',missions:[{id:'one',batteryCost:30},{id:'two',batteryCost:'60'}]},
  {id:'far',missions:[{id:'three',batteryCost:50},null]}];
 const target=async()=>(await f.client.read()).dispatch.drone.charging?.target;
 assert.equal(await target(),30);
 d.battery.current=30;assert.equal(await target(),undefined);
 Object.assign(f.data.autoDrone,{autoChooseLocation:false,locationConfigId:'near',missionId:'two'});
 assert.equal(await target(),60);
 d.locations[0].missions[1].batteryCost=null;assert.equal(await target(),undefined);
 f.data.autoDrone.missionId='missing';assert.equal(await target(),undefined);
 f.data.autoDrone.fullChargeOnly=true;assert.equal((await f.client.read()).dispatch.drone.charging.max,100);
 f.data.droneDataUpdatedAt=0;assert.equal(await target(),undefined);
});
test('equipment read errors do not release an unconfirmed write and a new document only queries it',async()=>{
 const f=fixture();
 f.mode('unconfirmed');
 await f.client.equip('hardware','cpu-new',true,f.scope());await flush();
 for(const action of ['get.options','equip.software']){
   f.data.loadoutErrorAction=action;
   f.data.loadoutError={message:'unrelated'};
   f.data.loadoutUpdatedAt=f.clock();
   assert.equal((await f.client.read()).operation.phase,'unconfirmed');
   await assert.rejects(f.client.equip('hardware','cpu-new',true,f.scope()),/PAGE_EQUIPMENT_PENDING/);
 }
 const scope={...f.scope(),documentId:'doc-new'};
 const network=f.c.Cor3NetworkCoordinator.create({scope:()=>scope,allowed:()=>true,now:f.clock});
 const client=f.c.Cor3InPageControlsFactory.create({...f.deps,identity:{snapshot:()=>scope},admit:async()=>({allowed:true,snapshot:scope}),enqueue:network.enqueue,queue:network.snapshot});
 await assert.rejects(client.equip('hardware','cpu-new',true,scope),/PAGE_EQUIPMENT_PENDING/);
 await flush();
 assert.equal(network.snapshot().blocked,'equipment-unconfirmed');
 assert.equal(f.requests.filter(r=>r.action==='equipHardware').length,1);
 f.data.loadoutAction='get.options';
 f.data.loadoutUpdatedAt=f.clock();
 f.data.loadoutData.equippedHardware.cpu=f.data.loadoutData.ownedHardware[1];
 assert.equal((await client.read()).operation.phase,'observed');
 assert.equal(f.data.equipmentReceiptV1.phase,'closed');
 assert.equal(network.current(),null);
});
