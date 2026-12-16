import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {popupLanguageFixture} from './popup-language-fixture.mjs';

const source = readFileSync(new URL('../extension/expedition-popup.js', import.meta.url), 'utf8');
const flush = async () => { for (let i = 0; i < 5; ++i) await new Promise(resolve => setImmediate(resolve)); };

class Events {
    events = new Map();
    addEventListener(type, fn) { this.events.set(type, fn); }
    removeEventListener(type, fn) { if (this.events.get(type) === fn) this.events.delete(type); }
    emit(type, event) { this.events.get(type)?.(event); }
}
function fixture(initial = {}) {
    const document = new Events(), window = new Events(), elements = new Map();
    document.visibilityState = 'visible';
    document.getElementById = id => {
        if (!elements.has(id)) elements.set(id, Object.assign(new Events(), {
            value:'', type:id.endsWith('Toggle')?'checkbox':id.endsWith('Input')?'number':'',
            min:'0', max:'999999', style:{}, classList:{toggle(){}}, children:[], replacements:0,
            replaceChildren(...children){this.children=children;this.replacements++},
            append(node){this.children.push(node)}
        }));
        return elements.get(id);
    };
    document.getElementById('dronePriorityMissionNotice').hidden=true;
    const timers = new Map(), listeners = new Set(), writes = [];
    let id = 0, data = initial, configHold, logHold, gets = 0, sends = 0, writeError;
    const store = {
        async get() { ++gets; const value = data; if (configHold) await configHold; return value; },
        async update(key, patch) {
            if (writeError) throw writeError;
            writes.push({key,patch:structuredClone(patch)});
            return (data={...data,[key]:{...data[key],...patch}})[key];
        },
        async updateDroneAtLocation(patch,location) {
            if((data.autoDrone?.locationConfigId||null)!==location)return {updated:false,reason:'location-changed'};
            await this.update('autoDrone',patch);return {updated:true};
        },
        onChanged: { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) },
    };
    const identity = { tabId:1, documentId:'fixture' };
    const ui = {
        pinnedBinding: async () => identity,
        async send(tabId, request) {
            assert.equal(tabId, 1);
            assert.equal(request.action, 'cor3ExpeditionReadLog');
            ++sends;
            if (logHold) return logHold;
            return { documentId:'fixture', entries:[] };
        },
    };
    const normalize = value => value ?? {};
    const rules = { normalizeMercPriority:normalize, normalizeDronePriority:normalize, normalizeDecisionPriority:normalize };
    vm.runInNewContext(source, {
        document, window, Cor3CenterStore:store, Cor3CenterUi:ui, Cor3ExpeditionPriority:rules,
        Option:class { constructor(text,value) { this.text=text; this.value=value; } },
        setTimeout: (fn,delay) => { const key=++id; timers.set(key,{fn,delay}); return key; },
        clearTimeout: key => timers.delete(key),
    });
    const event = () => { for (const listener of listeners) listener({autoSendMerc:{}}); };
    return {
        document, window, timers, listeners, writes, event, node:document.getElementById, readCount:()=>gets, sendCount:()=>sends,
        setData:value=>{data=value;},
        failWrites:error=>{writeError=error;},
        holdConfig() { let resolve; configHold=new Promise(r=>{resolve=r}); return ()=>{configHold=null;resolve()}; },
        holdLog() { let resolve; logHold=new Promise(r=>{resolve=r}); return value=>{logHold=null;resolve(value)}; },
        fire() { const [key, {fn, delay}] = timers.entries().next().value; timers.delete(key); fn(); return delay; }
    };
}

test('a burst of roster changes schedules one trailing read and preserves unchanged options', async () => {
    const f = fixture({mercenariesData:[{id:'fixture-merc',name:'Fixture'}],droneData:{locations:{old:true}}});
    await flush();
    const control = f.node('mercPriorityMercenarySelect');
    assert.equal(control.children.at(-1).value,'fixture-merc');
    const initial = control.replacements, release = f.holdConfig();
    f.event();
    for (let i = 0; i < 8; ++i) f.event();
    assert.equal(f.readCount(),2);
    release();
    await flush();
    assert.equal(f.readCount(),3);
    assert.equal(control.replacements,initial);
    f.window.emit('pagehide');
    f.event();
    assert.equal(f.readCount(),3);
    assert.equal(f.listeners.size,0);
});

test('expedition log polling is serial and suspends when hidden or closed', async () => {
    const f = fixture();
    const toggle = f.node('autoExpDebugToggle');
    const release = f.holdLog();
    toggle.checked = true;
    toggle.emit('change');
    assert.equal(f.fire(),0);
    await flush();
    assert.equal(f.sendCount(),1);
    assert.equal(f.timers.size,0);
    f.document.visibilityState='hidden';
    f.document.emit('visibilitychange');
    release({documentId:'fixture',entries:[{at:0,text:'stale result'}]});
    await flush();
    assert.equal(f.timers.size,0);
    assert.equal(f.node('expDebugLogsBody').textContent,undefined);
    f.document.visibilityState='visible';
    f.document.emit('visibilitychange');
    assert.equal(f.fire(),0);
    await flush();
    assert.equal(f.sendCount(),2);
    assert.equal(f.timers.size,1);
    assert.equal([...f.timers.values()][0].delay,2000);
    f.window.emit('pagehide');
    assert.equal(f.timers.size,0);
});


function toolbarExpeditionRefresh() {
    const popup = readFileSync(new URL('../extension/popup.js', import.meta.url), 'utf8');
    const code = (start, end) => popup.slice(popup.indexOf(start), popup.indexOf(end, popup.indexOf(start)));
    const listeners = new Set(), timers = new Map(), notices = [], messages = [];
    const list = ['cached expedition'];
    let id = 0, storeReads = 0, result;
    const context = vm.createContext({
        _h: () => ({ hidden: true, textContent: '' }),
        expeditionInfoContainer: { list, before: notice => notices.push(notice) },
        ...popupLanguageFixture(),
        onLangChange() {},
        formatTimeAgo: timestamp => String(timestamp),
        loadExpeditions: async () => {},
        refreshAllTimestamps() {},
        observeCenterRead() {},
        getCor3Tab: async () => ({ id: 2 }),
        Cor3CenterUi: { send: async (...args) => { messages.push(args); return result; } },
        Cor3CenterStore: {
            async get(key) { storeReads++; return { [key]: 100 }; },
            onChanged: { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) },
        },
        setTimeout(fn, delay) { assert.equal(delay, 8000); timers.set(++id, fn); return id; },
        clearTimeout: key => timers.delete(key),
    });
    vm.runInContext(code('  const cachedRefreshFlights', '  // src/popup/expedition-tabs.js') +
        code('  async function refreshExpeditionsOnly()', '  async function refreshInventoryOnly()'), context);
    return {
        click: () => context.requestExpeditions(), refreshAll: () => context.refreshExpeditionsOnly(),
        market: load => context.requestCachedRefresh(context.expeditionInfoContainer, 'marketDataUpdatedAt', { action: 'refreshMarket' }, load),
        notifyMarket(timestamp) { for (const listener of listeners) listener({marketDataUpdatedAt: {newValue: timestamp}}, 'local'); },
        notify(timestamp, area = 'local', oldValue) {
            for (const listener of listeners) listener({ expeditionsDataUpdatedAt: { newValue: timestamp, oldValue } }, area);
        },
        timeout() { for (const callback of timers.values()) callback(); },
        outcome(value) { result = value; },
        list, notices, listeners, timers, messages, reads: () => storeReads,
    };
}

test('toolbar expedition reload shares one scoped read and leaves the cached list and its timestamp intact', async () => {
    const f = toolbarExpeditionRefresh(), click = f.click(), all = f.refreshAll();
    assert.equal(f.click(), click);
    await flush();
    assert.equal(f.reads(), 1);
    assert.equal(f.messages.length, 1);
    assert.equal(f.messages[0][1].action, 'requestExpeditions');
    f.notify(101, 'sync');
    f.notify(100);
    f.notify(99);
    await flush();
    assert.equal(f.listeners.size, 1);
    assert.equal(f.notices[0].hidden, false);
    f.notify(105);
    assert.equal(await click, true);
    await all;
    assert.equal(f.notices[0].hidden, true);
    assert.equal(f.listeners.size + f.timers.size, 0);
    assert.deepEqual(f.list, ['cached expedition']);
});

test('a timed-out or declined toolbar refresh displays stale data without a synthetic cache timestamp', async () => {
    const f = toolbarExpeditionRefresh();
    const click = f.click();
    await flush();
    f.timeout();
    assert.equal(await click, false);
    assert.match(f.notices[0].textContent, /last saved data/);
    assert.equal(f.listeners.size + f.timers.size, 0);
    assert.deepEqual(f.list, ['cached expedition']);
    f.outcome({ success: false });
    await assert.rejects(f.refreshAll(), /EXPEDITION_REFRESH_UNCONFIRMED/);
    assert.equal(f.messages.length, 2);
    assert.equal(f.listeners.size + f.timers.size, 0);
});


test('late toolbar configuration replies are not presented before their replacement', async () => {
    const f = fixture({mercenariesData:[{id:'first',name:'First'}]});
    const control = f.node('mercPriorityMercenarySelect');
    await flush();
    const release = f.holdConfig();
    f.setData({mercenariesData:[{id:'outdated',name:'Outdated'}]});
    f.event();
    f.setData({mercenariesData:[{id:'latest',name:'Latest'}]});
    f.event();
    const changes = control.replacements;
    release();
    await flush();
    assert.equal(control.children.at(-1).value,'latest');
    assert.equal(control.replacements,changes+1);
});

test('advanced expedition settings only refresh while visible and reverify after cached navigation', async () => {
    const f = fixture({mercenariesData:[{id:'first',name:'First'}]});
    const control = f.node('mercPriorityMercenarySelect');
    await flush();
    f.document.visibilityState='hidden';
    f.document.emit('visibilitychange');
    assert.equal(control.disabled,true);
    for(let i=0;i<8;i++) f.event();
    await flush();
    assert.equal(f.readCount(),1);
    f.window.emit('pagehide',{persisted:true});
    f.document.visibilityState='visible';
    f.document.emit('visibilitychange');
    assert.equal(f.readCount(),1);
    f.setData({mercenariesData:[{id:'restored',name:'Restored'}]});
    f.window.emit('pageshow',{persisted:true});
    await flush();
    assert.equal(f.readCount(),2);
    assert.equal(control.children.at(-1).value,'restored');
    assert.equal(control.disabled,false);
});

test('native smart budget is off by default and saves the same isolated mercenary preference as C3',async()=>{
 const initial={enabled:true,goal:'low-risk',applyMercCostLimiter:true,maxMercCost:500,minCredits:900};
 const f=fixture({autoSendMerc:initial});
 await flush();
 const toggle=f.node('mercPrioritySmartBudgetToggle');
 assert.equal(toggle.type,'checkbox');
 assert.equal(toggle.checked,false);
 assert.equal(toggle.disabled,false);
 assert.equal(f.writes.length,0);
 toggle.checked=true;
 toggle.emit('change');
 await flush();
 assert.equal(toggle.checked,true);
 assert.deepEqual(f.writes,[{key:'autoSendMerc',patch:{smartBudgetEnabled:true}}]);
 f.setData({autoSendMerc:{...initial,smartBudgetEnabled:false}});
 f.event();
 await flush();
 assert.equal(toggle.checked,false);
 assert.equal(f.writes.length,1);
});

test('native preferred mission rejects a concurrently changed destination and reloads the choice',async()=>{
 const old={autoDrone:{autoChooseLocation:false,locationConfigId:'site-a',missionId:'old-a'},droneData:{locations:[
  {id:'site-a',name:'A',missions:[{id:'old-a',name:'A1'},{id:'new-a',name:'A2'}]},
  {id:'site-b',name:'B',missions:[{id:'new-b',name:'B1'}]}
 ]}};
 const f=fixture(old);
 await flush();
 const field=f.node('dronePriorityMissionSelect'), notice=f.node('dronePriorityMissionNotice');
 f.setData({...old,autoDrone:{...old.autoDrone,locationConfigId:'site-b',missionId:'new-b'}});
 field.value='new-a';
 field.emit('change');
 await flush();
 assert.equal(notice.hidden,false);
 assert.equal(field.value,'new-b');
 assert.deepEqual(f.writes,[]);
 field.value='';
 field.emit('change');
 await flush();
 assert.equal(notice.hidden,true);
 assert.deepEqual(f.writes,[{key:'autoDrone',patch:{missionId:null}}]);
});

test('native priority shows each account goal and preserves numeric edits through a refreshed cache',async()=>{
 const f=fixture({autoSendMerc:{goal:'sprint',applyMercCostLimiter:true,maxMercCost:500},
  autoDrone:{goal:'sprint'}});
 await flush();
 assert.equal(f.node('mercPriorityGoal').textContent,'Saved goal: Renown sprint');
 assert.equal(f.node('dronePriorityGoal').textContent,'Saved goal: Endurance cycling');
 const field=f.node('mercPriorityMaxCostInput'), save=f.node('mercPrioritySaveNumbers'), status=f.node('mercPrioritySaveStatus');
 field.value='799'; field.emit('input');
 f.event(); await flush();
 assert.equal(field.value,'799');
 assert.equal(save.disabled,false);
 assert.match(status.textContent,/Save them before closing/);
 assert.deepEqual(f.writes,[]);
 save.emit('click');
 assert.match(status.textContent,/Saving settings/);
 await flush();
 assert.deepEqual(f.writes,[{key:'autoSendMerc',patch:{maxMercCost:799}}]);
 assert.equal(save.hidden,true);
 assert.match(status.textContent,/Settings saved.*dispatch status/);
});

test('native priority reports failed number saves, preserves the draft and can retry by keyboard',async()=>{
 const f=fixture({autoSendMerc:{applyMercCostLimiter:true,maxMercCost:500}});
 await flush();
 const field=f.node('mercPriorityMaxCostInput'), save=f.node('mercPrioritySaveNumbers'), status=f.node('mercPrioritySaveStatus');
 field.value=''; field.emit('input'); save.emit('click');
 assert.match(status.textContent,/valid number/);
 assert.deepEqual(f.writes,[]);
 field.value='900'; field.emit('input');
 f.failWrites(Error('BACKGROUND_TIMEOUT'));
 save.emit('click'); await flush();
 assert.match(status.textContent,/Save unconfirmed/);
 assert.equal(field.value,'900');
 assert.equal(save.disabled,false);
 assert.deepEqual(f.writes,[]);
 f.failWrites(null);
 field.emit('keydown',{key:'Enter',preventDefault(){}});
 await flush();
 assert.deepEqual(f.writes,[{key:'autoSendMerc',patch:{maxMercCost:900}}]);
});

test('native dispatch and repair or insurance switches each merge only their own intent',async()=>{
 const raw=readFileSync(new URL('../extension/popup.js',import.meta.url),'utf8');
 const popup=raw.replaceAll('\r\n','\n');
 const segment=(a,b)=>popup.slice(popup.indexOf(a),popup.indexOf(b,popup.indexOf(a)));
 const writes=[],reads=[];
 const control=()=>Object.assign(new Events(),{checked:false,style:{}});
 const [drone,repair,merc,insurance]=Array.from({length:4},control);
 let droneData={enabled:false,repairEnabled:false,paused:true,locationConfigId:'site-one',missionId:'run-one'};
 let mercData={enabled:false,hasInsurance:true,autoClaim:false};
 const context=vm.createContext({
  autoDroneToggle:drone,autoDroneRepairToggle:repair,autoSendMercenaryToggle:merc,mercInsuranceToggle:insurance,
  _droneSettings:{},_settings:{},_localWarning:'',_localWarning2:'',mercWarning:null,state:{},
  requestDrone(){},updateDroneWarning(){},applySettingsToUi(){},applySettingsToUi2(){},loadExpeditions(){},observeCenterRead(){},renderWarning(){},setTimeout(){},
  beginExpeditionPreferenceSave:()=>()=>{},warningCode:()=>null,
  Cor3CenterStore:{
   get(key){reads.push(key);},remove(){},
   async update(key,patch){
    writes.push({key,patch:structuredClone(patch)});
    if(key==='autoDrone')return droneData={...droneData,...patch};
    return mercData={...mercData,...patch};
   }
  }
 });
 vm.runInContext(
  segment('  autoDroneToggle?.addEventListener("change"','  Cor3CenterStore.get("autoDrone", (data) => {\n    const cfg')+
  segment('  if (autoSendMercenaryToggle) {\n    autoSendMercenaryToggle.addEventListener','  Cor3CenterStore.onChanged.addListener'),context);
 drone.checked=true;drone.emit('change');
 repair.checked=true;repair.emit('change');
 merc.checked=true;merc.emit('change');
 insurance.checked=false;insurance.emit('change');
 await flush();
 assert.deepEqual(reads,[]);
 assert.deepEqual(writes,[
  {key:'autoDrone',patch:{enabled:true,paused:false}},{key:'autoDrone',patch:{repairEnabled:true}},
  {key:'autoSendMerc',patch:{enabled:true,disabledReason:null}},{key:'autoSendMerc',patch:{hasInsurance:false}}
 ]);
 assert.equal(droneData.missionId,'run-one');
 assert.equal(mercData.autoClaim,false);
});

test('a market refresh keeps its cache and waits for the matching market timestamp', async () => {
    const f = toolbarExpeditionRefresh();
    let loads = 0;
    const load = async () => { loads++; };
    const first = f.market(load);
    assert.equal(f.market(load), first);
    await flush();
    f.notify(105); // Expedition update cannot satisfy a market refresh.
    f.notifyMarket(100);
    assert.deepEqual(f.list, ['cached expedition']);
    assert.equal(loads, 0);
    f.notifyMarket(110);
    assert.equal(await first, true);
    assert.equal(loads, 1);
    assert.equal(f.messages.length, 1);
});

const panel25=readFileSync(new URL('../extension/popup.js',import.meta.url),'utf8').replaceAll('\r','');
function panelBlock(start,end){
 const i=panel25.indexOf(start),j=panel25.indexOf(end,i+1);
 assert.ok(i>=0&&j>i);return panel25.slice(i,j);
}
test('warehouse search constrains batch sales and fresh data cannot substitute a hidden item',async()=>{
 const first={id:'a',name:'Water',tier:'COMMON',canSell:true,sellPrice:60};
 const other={...first,id:'b',name:'Energy'};
 const search={value:'wAt'},stash={items:[first,other]};
 const c=vm.createContext({document:{getElementById:()=>search},invBatchRarity:null,invBatchTag:null,
 _stashData:stash,_sorting:false,_invBatchSelling:true,setTimeout:fn=>fn(),
 Cor3CenterUi:{send:async()=>({success:true})},Cor3CenterStore:{get:async()=>({stashData:stash,stashDataUpdatedAt:Date.now()})}});
 vm.runInContext(panelBlock('  function stockQuery()', '  function filterStock()')+panelBlock('  function inventoryBatchMatches()', '  function saleNotice('),c);
 const selected=c.saleSnapshot(c.inventoryBatchMatches());
 assert.equal(selected,JSON.stringify([['a',1,60]]));
 assert.equal(await c.checkSaleStock({id:1},selected),true);
 first.sellPrice++;assert.equal(await c.checkSaleStock({id:1},selected),false);
 first.sellPrice--;search.value='Energy';assert.equal(await c.checkSaleStock({id:1},selected),false);
 search.value='';assert.equal(c.inventoryBatchMatches().length,2);
});
test('stopping a refresh lets the pending read settle and skips subsequent modules',async()=>{
 const nodes=new Map(),getElementById=id=>{
  if(!nodes.has(id))nodes.set(id,{dataset:{},classList:{add(){},remove(){}},setAttribute(){},removeAttribute(){},addEventListener(k,fn){this[k]=fn;}});
  return nodes.get(id);
 };
 let release,extra=0;
 const c=vm.createContext({document:{getElementById},refreshAllBtn:getElementById('refreshAllBtn'),isRefreshing:false,
 fetchDailyOps:()=>new Promise(resolve=>{release=resolve;}),onLangChange(){},popupMessage:k=>k,
 observeCenterRead(){},refreshAllTimestamps(){},humanDelay:async()=>{}});
 for(const k of ['refreshMarket1Only','refreshMarket2Only','refreshMarket3Only','refreshMarket4Only','refreshExpeditionsOnly','refreshInventoryOnly','refreshMercenariesOnly','refreshArchivedOnly','refreshLoadoutOnly'])c[k]=async()=>{extra++;};
 vm.runInContext(panelBlock('  const sequence=[','  // src/popup/auto-refresh.js'),c);
 const work=c.refreshAllBtn.click();getElementById('stopRefresh').click();
 assert.equal(c.refreshAllBtn.disabled,true);release(false);await work;
 assert.equal(c.refreshAllBtn.disabled,false);assert.equal(extra,0);
 assert.match(getElementById('refreshStep').textContent,/dailyOps2/);
});
test('mercenary wakeups handle a fast receipt, listener teardown and timeout without polling',async()=>{
 let listener,timer;
 const c=vm.createContext({setTimeout:fn=>{timer=fn;},clearTimeout(){},Cor3CenterStore:{get:async()=>({}),
 onChanged:{addListener:fn=>listener=fn,removeListener:fn=>{assert.equal(listener,fn);listener=null;}}}});
 vm.runInContext(panelBlock('  function waitForStorageKey(', '  function updateSelectAllState('),c);
 const read=c.waitForStorageKey('ready');listener({ready:{newValue:true}},'local');assert.equal(await read,true);assert.equal(listener,null);
 const missed=c.waitForStorageKey('ready');timer();assert.equal(await missed,false);assert.equal(listener,null);
});
