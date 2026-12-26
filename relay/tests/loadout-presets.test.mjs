import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const moduleText = name => readFileSync(new URL('../extension/' + name, import.meta.url), 'utf8');
const kitKey = 'loadoutPresetsV1';
const clone = value => structuredClone(value);
const rows = {
    cpu: { id: 'cpu-home', name: 'Home CPU', category: 'CPU', specs: { cpuConsuming: 1, cpuCores: 4 } },
    gpu: { id: 'gpu-home', name: 'Home GPU', category: 'GPU', specs: { gpuConsuming: 1 } },
    ram: { id: 'ram-home', name: 'Home RAM', category: 'RAM', specs: {} },
    psu: { id: 'psu-home', name: 'Home PSU', category: 'PSU', specs: { psuPower: 2.5 } },
};
const upgradedCpu = { id: 'cpu-new', name: 'Workshop CPU', category: 'CPU', specs: { cpuConsuming: 2, cpuCores: 8 } };
const upgradedPsu = { id: 'psu-new', name: 'Workshop PSU', category: 'PSU', specs: { psuPower: 4 } };
const calendar = { id: 'calendar', name: 'Calendar', consuming: { cpu_cores: [0, 1, 2] } };
const journal = { id: 'journal', name: 'Journal', consuming: { cpu_cores: [1, 5, 7] } };
const initialLoadout = () => clone({
    equippedHardware: rows,
    ownedHardware: [...Object.values(rows), upgradedPsu, upgradedCpu],
    equippedSoftware: [calendar],
    ownedSoftware: [calendar, journal],
});
function upgrade(data) {
    data.equippedHardware.cpu = clone(upgradedCpu);
    data.equippedHardware.psu = clone(upgradedPsu);
    data.equippedSoftware = [clone(journal)];
}
const flush = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
function fixture(observeMs = 1600) {
    let scope = { accountId: 'FREEL_FF000005-0005', documentId: 'doc-one' }, now = 10000, passiveReply = false;
    let blockMutation = () => false, onRead;
    const accountCache = new Map(), replies = new Set(), requests = [], reads = [], writes = [];
    function cache() {
        if (!accountCache.has(scope.accountId)) accountCache.set(scope.accountId, { loadoutData: initialLoadout(), loadoutUpdatedAt: now - 100 });
        return accountCache.get(scope.accountId);
    }
    const context = vm.createContext({});
    for (const name of ['loadout-algorithms.js', 'loadout-presets.js', 'network-coordinator.js', 'inpage-controls-core.js']) {
        vm.runInContext(moduleText(name), context);
    }
    const model = context.Cor3LoadoutPresets;
    const network = context.Cor3NetworkCoordinator.create({ scope: () => scope, allowed: () => true, now: () => now });
    const store = {
        async get(keys) {
            reads.push(keys);
            const data = cache();
            const result=Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter(key => Object.hasOwn(data, key)).map(key => [key, clone(data[key])]));
            onRead?.(keys);
            return result;
        },
        async set(values) {
            writes.push(clone(values));
            Object.assign(cache(), clone(values));
            for (const listener of replies) listener(Object.fromEntries(Object.keys(values).map(key => [key, { newValue: values[key] }])));
        },
        onChanged: { addListener: listener => replies.add(listener) },
    };
    function mutate(event) {
        const data = cache(), loadout = data.loadoutData;
        const command = event.action;
        if (command === 'equipHardware') {
            const owned = loadout.ownedHardware.find(row => row.id === event.moduleConfigId);
            loadout.equippedHardware[owned.category.toLowerCase()] = owned;
        } else if (command === 'equipSoftware') {
            const owned = loadout.ownedSoftware.find(row => row.id === event.moduleConfigId);
            loadout.equippedSoftware.push(owned);
        } else if (command === 'unequipSoftware') {
            loadout.equippedSoftware = loadout.equippedSoftware.filter(row => row.id !== event.moduleConfigId);
        }
        if (!passiveReply || command === 'requestLoadout') data.loadoutUpdatedAt = ++now;
        delete data.loadoutError;
        delete data.loadoutErrorAction;
    }
    const client = context.Cor3InPageControlsFactory.create({
        identity: { snapshot: () => scope },
        admit: async () => ({ allowed: true, snapshot: scope }),
        store,
        allowed: () => true,
        dispatch: async event => {
            requests.push(clone(event));
            if (!blockMutation(event)) mutate(event);
            return { success: true };
        },
        enqueue: network.enqueue,
        queue: network.snapshot,
        now: () => now,
        sleep: async ms => { now += ms; },
        observeMs,
    });
    return { context, model, client, network, cache, requests, reads, writes, scope: () => scope, mutate, passive: () => { passiveReply = true; },
        notify: (changes) => { for (const listener of replies) listener(changes); },
        onRead: (fn) => { onRead = fn; },
        block: fn => { blockMutation = fn; }, tick: delta => { now += delta; },
        switchAccount: () => { scope = { accountId: 'FREEL_FF000006-0006', documentId: 'doc-two' }; network.cancel(); } };
}

test('a second inventory revision during a panel read does not label an old inventory current', async()=>{
    const f=fixture(),data=f.cache();
    let reads=0;
    f.onRead(keys=>{
        if(!keys.includes('loadoutData'))return;
        const entry=data.loadoutData.ownedSoftware[0];
        entry.specs=[{type:'DECRYPT',power:[14,38],fileTypes:[++reads===1?'.old':'.new']}];
        f.notify({loadoutData:{newValue:data.loadoutData}});
    });
    const superseded=await f.client.read(f.scope());
    assert.equal(reads,2);
    assert.equal(superseded.loadout.suggestionReady,false);
    assert.equal(superseded.loadout.suggestionRoles[0].target,'.old');
    f.onRead(null);
    const ready=await f.client.read(f.scope());
    assert.equal(ready.loadout.suggestionReady,true);
    assert.equal(ready.loadout.suggestionRoles[0].target,'.new');
    assert.equal(ready.loadout.at,superseded.loadout.at);
    assert.ok(ready.loadout.suggestionRevision>superseded.loadout.suggestionRevision);
});

test('owned loadout suggestion is explicit, local, account-bound and work-limited', async () => {
    const f = fixture(), cache = f.cache(), data = cache.loadoutData;
    const engine = f.context.Cor3LoadoutAlgorithms;
    let plans = 0;
    f.context.Cor3LoadoutAlgorithms = { ...engine, plan: (...args) => { plans++; return engine.plan(...args); } };
    for (const row of [...data.ownedHardware, ...Object.values(data.equippedHardware)]) {
        if (row.category === 'CPU') Object.assign(row.specs, { cpuFrequency: 14 });
        if (row.category === 'GPU') Object.assign(row.specs, { gpuMemory: 2, gpuPower: 1 });
        if (row.category === 'RAM') Object.assign(row.specs, { ramMemory: 8, ramFrequency: 1 });
        if (row.category === 'PSU') Object.assign(row.specs, { psuProtection: 45 });
    }
    const role = { ability: 'DECRYPT', target: '.doc' };
    const tool = data.ownedSoftware.find(row => row.id === 'journal');
    tool.consuming = { cpuCores: [1, 5, 7] };
    tool.specs = [{ type: role.ability, power: [14, 38], fileTypes: [role.target] }];
    await f.client.read(f.scope());
    const view = await f.client.read(f.scope());
    assert.deepEqual(clone(view.loadout.suggestionRoles), [role]);
    assert.equal(plans, 0);
    await assert.rejects(() => f.client.suggestLoadout(role, f.scope(), view.loadout.at - 1), /PAGE_PRESET_CHANGED/);
    const unsupported = await f.client.suggestLoadout({ ...role, target: '.unknown' }, f.scope(), view.loadout.at);
    assert.equal(unsupported.blocked, 'PAGE_PRESET_SUGGEST_UNAVAILABLE');
    assert.equal(plans, 0);
    const preview = await f.client.suggestLoadout(role, f.scope(), view.loadout.at);
    assert.equal(plans, 1);
    assert.equal(preview.softwareName, 'Journal');
    assert.equal(preview.power, 38);
    assert.deepEqual(clone(preview.steps), [
        { kind: 'software', name: 'Calendar', install: false },
        { kind: 'hardware', name: 'Workshop PSU', install: true },
        { kind: 'hardware', name: 'Workshop CPU', install: true },
        { kind: 'software', name: 'Journal', install: true },
    ]);
    for (const row of Object.values(data.equippedHardware)) {
        for (let i = 0; i < 12; i++) data.ownedHardware.push({ ...row, id: `${row.id}-${i}` });
    }
    const limited = await f.client.suggestLoadout(role, f.scope(), view.loadout.at);
    assert.equal(limited.blocked, 'PAGE_PRESET_SUGGEST_LIMIT');
    assert.equal(plans, 1);
    f.notify({ loadoutData: { newValue: data } });
    await assert.rejects(() => f.client.suggestLoadout(role, f.scope(), view.loadout.at, view.loadout.suggestionRevision), /PAGE_PRESET_CHANGED/);
    const oldScope = f.scope();
    f.switchAccount();
    await assert.rejects(() => f.client.suggestLoadout(role, oldScope, view.loadout.at), /PAGE_CHANGED/);
    assert.equal(plans, 1);
    assert.deepEqual(f.requests, []);
    assert.deepEqual(f.writes, []);
});

async function savedUpgrade(f) {
    upgrade(f.cache().loadoutData);
    await f.client.saveLoadoutPreset('Workshop', f.scope());
    f.cache().loadoutData = initialLoadout();
}

test('a preset keeps only account-local hardware and software identifiers, and only explicit overwrite replaces it', async () => {
    const f = fixture();
    f.cache().loadoutData.unrelated = 'never save unrelated source data';
    await Promise.all([f.client.saveLoadoutPreset(' Morning ', f.scope()), f.client.saveLoadoutPreset('Night', f.scope())]);
    await assert.rejects(f.client.saveLoadoutPreset('Morning', f.scope()), /PAGE_PRESET_NAME_TAKEN/);
    await f.client.saveLoadoutPreset('Morning', f.scope(), true);
    assert.deepEqual(clone((await f.client.read()).loadout.presets).map(row => row.name), ['Morning', 'Night']);
    const stored = f.cache()[kitKey];
    assert.deepEqual(stored.presets[0].kit, { hardware: { cpu: 'cpu-home', gpu: 'gpu-home', ram: 'ram-home', psu: 'psu-home' }, software: ['calendar'] });
    assert.ok(!JSON.stringify(stored).includes('never save'));
    await f.client.deleteLoadoutPreset('Night', f.scope());
    const old = f.scope();
    f.switchAccount();
    assert.deepEqual(clone(await f.client.listLoadoutPresets(f.scope())), []);
    await assert.rejects(f.client.saveLoadoutPreset('Morning', old), /PAGE_CHANGED/);
    assert.deepEqual(f.requests, []);
});

test('preview orders removal before a capacity-safe hardware route, then installs the target software', async () => {
    const f = fixture();
    await savedUpgrade(f);
    const preview = await f.client.previewLoadoutPreset('Workshop', f.scope());
    assert.deepEqual(clone(preview.steps), [
        { kind: 'software', name: 'Calendar', install: false },
        { kind: 'hardware', name: 'Workshop PSU', install: true },
        { kind: 'hardware', name: 'Workshop CPU', install: true },
        { kind: 'software', name: 'Journal', install: true },
    ]);
    assert.equal(preview.blocked, undefined);
    assert.deepEqual(f.requests, []);
});

test('a preset blocks unavailable, incompatible or unverified inventory before beginning a switch', async () => {
    const f = fixture();
    await savedUpgrade(f);
    const cache = f.cache();
    cache.loadoutData.ownedHardware = cache.loadoutData.ownedHardware.filter(item => item.id !== 'cpu-new');
    assert.equal((await f.client.previewLoadoutPreset('Workshop', f.scope())).blocked, 'PAGE_PRESET_ITEM_UNAVAILABLE');
    const cpu = clone(upgradedCpu);
    cache.loadoutData.ownedHardware.push(cpu);
    cpu.specs.cpuCores = 3;
    assert.equal((await f.client.previewLoadoutPreset('Workshop', f.scope())).blocked, 'PAGE_PRESET_CAPACITY_INSUFFICIENT');
    delete cpu.specs.cpuCores;
    await assert.rejects(f.client.applyLoadoutPreset('Workshop', f.scope()), /PAGE_PRESET_CAPACITY_UNKNOWN/);
    f.tick(301000);
    await assert.rejects(f.client.previewLoadoutPreset('Workshop', f.scope()), /PAGE_PRESET_LOADOUT_STALE/);
    assert.deepEqual(f.requests, []);
});

test('an unchanged preset verifies live state and finishes without equipment writes', async () => {
    const f = fixture();
    await f.client.saveLoadoutPreset('Morning', f.scope());
    const same = await f.client.previewLoadoutPreset('Morning', f.scope());
    assert.equal(same.steps.length, 0);
    await f.client.applyLoadoutPreset('Morning', f.scope(), same.stamp);
    await flush();
    assert.equal((await f.client.read()).operation.phase, 'observed');
    assert.deepEqual(f.requests.map(row => row.action), ['requestLoadout']);
    assert.equal(f.cache()[kitKey].previous, null);
});

test('each stage waits for the current account result, and restore returns to the verified original setup', async () => {
    const f = fixture();
    await savedUpgrade(f);
    const preview = await f.client.previewLoadoutPreset('Workshop', f.scope());
    await f.client.applyLoadoutPreset('Workshop', f.scope(), preview.stamp);
    await flush();
    assert.equal((await f.client.read()).operation.phase, 'observed');
    assert.equal(f.cache().loadoutData.equippedHardware.cpu.id, 'cpu-new');
    assert.deepEqual(f.requests.map(row => [row.action, row.moduleConfigId]), [
        ['requestLoadout', undefined], ['unequipSoftware', 'calendar'],
        ['equipHardware', 'psu-new'], ['equipHardware', 'cpu-new'], ['equipSoftware', 'journal'],
    ]);
    assert.ok(f.requests.every(row => row.centerIdentityDocumentId === f.scope().documentId));
    const restore = await f.client.previewLoadoutRestore(f.scope());
    assert.equal(restore.blocked, undefined);
    await f.client.restoreLoadoutPreset(f.scope(), restore.stamp);
    await flush();
    assert.equal((await f.client.read()).operation.phase, 'observed');
    assert.deepEqual(clone(f.model.capture(f.cache().loadoutData)), clone(f.model.capture(initialLoadout())));
});

test('a changed loadout while queued prevents stale preview actions from being sent', async () => {
    const f = fixture();
    await savedUpgrade(f);
    let blocker;
    f.network.enqueue('other', task => { blocker = task; });
    const preview = await f.client.previewLoadoutPreset('Workshop', f.scope());
    await f.client.applyLoadoutPreset('Workshop', f.scope(), preview.stamp);
    f.cache().loadoutData.equippedSoftware = [];
    blocker.finish();
    await flush();
    assert.equal((await f.client.read()).operation.details, 'PAGE_PRESET_CHANGED');
    assert.deepEqual(f.requests.map(row => row.action), ['requestLoadout']);
});

test('an unconfirmed step stops the remaining sequence and a late receipt never replays it', async () => {
    const f = fixture();
    await savedUpgrade(f);
    f.block(row => row.action === 'unequipSoftware');
    const preview = await f.client.previewLoadoutPreset('Workshop', f.scope());
    await f.client.applyLoadoutPreset('Workshop', f.scope(), preview.stamp);
    await flush();
    assert.equal((await f.client.read()).operation.phase, 'unconfirmed');
    assert.equal(f.network.snapshot().blocked, 'equipment-unconfirmed');
    f.mutate({ action: 'unequipSoftware', moduleConfigId: 'calendar' });
    assert.equal((await f.client.read()).operation.phase, 'partial');
    assert.equal(f.network.current(), null);
    assert.deepEqual(f.requests.map(row => row.action), ['requestLoadout', 'unequipSoftware', 'requestLoadout']);
});

test('absent mutation notifications use one read confirmation per step and do not repeat writes', async () => {
    const f = fixture();
    await savedUpgrade(f);
    f.passive();
    await f.client.applyLoadoutPreset('Workshop', f.scope());
    await flush();
    assert.equal((await f.client.read()).operation.phase, 'observed');
    assert.equal(f.requests.filter(row => row.action !== 'requestLoadout').length, 4);
    assert.equal(f.requests.filter(row => row.action === 'requestLoadout').length, 5);
});

test('a slow step uses bounded fallback storage reads without resending the mutation', async () => {
    const f = fixture(8000);
    await savedUpgrade(f);
    f.block(row => row.action === 'unequipSoftware');
    const preview = await f.client.previewLoadoutPreset('Workshop', f.scope());
    await f.client.applyLoadoutPreset('Workshop', f.scope(), preview.stamp);
    await flush();
    const view = await f.client.read();
    assert.equal(view.operation.phase, 'unconfirmed');
    assert.equal(f.requests.filter(row => row.action === 'unequipSoftware').length, 1);
    assert.ok(f.reads.filter(keys => Array.isArray(keys) && keys.length === 4 && keys.includes('loadoutErrorAction')).length <= 10);
    assert.equal(f.writes.filter(row => row.inPageOperationState?.phase === 'requested').length, 1);
    assert.equal(typeof view.loadout.restoreRevision, 'string');
});

function recommendedFixture() {
    const f=fixture(),data=f.cache().loadoutData;
    for(const row of [...data.ownedHardware,...Object.values(data.equippedHardware)]) {
        const specs={CPU:{cpuFrequency:14},GPU:{gpuMemory:2,gpuPower:1},RAM:{ramMemory:8,ramFrequency:1},PSU:{psuProtection:45}};
        Object.assign(row.specs,specs[row.category]);
    }
    const tool=data.ownedSoftware.find(item=>item.id==='journal');
    tool.consuming={cpuCores:[1,5,7]};
    tool.specs=[{type:'DECRYPT',power:[14,38],fileTypes:['.doc']}];
    const suggest=(extra={})=>f.client.suggestLoadout({ability:'DECRYPT',target:'.doc',...extra},f.scope(),f.cache().loadoutUpdatedAt);
    return {...f,suggest};
}
test('owned suggestions can switch to minimum viable power and apply only the single explicit preview, with restore',async()=>{
    const f=recommendedFixture();
    const high=await f.suggest();
    const low=await f.suggest({strategy:'weakest',requiredPower:14});
    assert.equal(low.role.strategy,'weakest');
    assert.ok(low.power>=14&&low.power<=high.power);
    await assert.rejects(f.client.applyLoadoutSuggestion(high.token,f.scope()),/PAGE_PRESET_CHANGED/);
    assert.equal(f.requests.length,0);
    await f.client.applyLoadoutSuggestion(low.token,f.scope());
    await assert.rejects(f.client.applyLoadoutSuggestion(low.token,f.scope()),/PAGE_PRESET_CHANGED/);
    await flush();
    assert.equal((await f.client.read()).operation.phase,'observed');
    assert.equal(f.cache().loadoutData.equippedSoftware[0].id,'journal');
    const restore=await f.client.previewLoadoutRestore(f.scope());
    assert.ok(restore.steps.length);
    await f.client.restoreLoadoutPreset(f.scope(),restore.stamp);
    await flush();assert.equal(f.cache().loadoutData.equippedSoftware[0].id,'calendar');
});
test('impossible, stale or wrong-account suggestions cannot change equipped items',async()=>{
    const f=recommendedFixture();
    for(const role of [{requiredPower:39},{requiredPower:-1},{requiredPower:1.2},{strategy:'unrecognised'}]){
        const advice=await f.suggest(role);
        assert.equal(advice.token,undefined);assert.ok(advice.blocked);
    }
    const a=await f.suggest();
    f.notify({loadoutData:{newValue:f.cache().loadoutData}});
    await assert.rejects(f.client.applyLoadoutSuggestion(a.token,f.scope()),/PAGE_PRESET_CHANGED/);
    const b=await f.suggest();f.switchAccount();
    await assert.rejects(f.client.applyLoadoutSuggestion(b.token,f.scope()),/PAGE_PRESET_CHANGED/);
    assert.equal(f.requests.length,0);
});
test('a different power returned by the just-in-time equipment read cancels before the first write',async()=>{
    const f=recommendedFixture();
    const suggestion=await f.suggest();
    f.cache().loadoutData.ownedSoftware.find(item=>item.id==='journal').specs[0].power=[16,40];
    await f.client.applyLoadoutSuggestion(suggestion.token,f.scope());
    await flush();
    assert.deepEqual(f.requests.map(row=>row.action),['requestLoadout']);
    assert.equal((await f.client.read()).operation.phase,'failed');
});

test('missing or stale preflight replies retry the read once and never accept another action as a read',async()=>{
    for(const mode of ['drop','other','persistent']){
        const f=fixture();
        await savedUpgrade(f);
        let attempts=0;
        f.block(row=>{
            if(row.action!=='requestLoadout')return false;
            attempts++;
            f.cache().loadoutAction=attempts===1||mode==='persistent'?'equip.software':'get.options';
            return mode==='drop'&&attempts===1;
        });
        await f.client.applyLoadoutPreset('Workshop',f.scope());
        await flush();
        assert.equal(attempts,2);
        assert.equal(f.requests.filter(r=>r.action!=='requestLoadout').length,mode==='persistent'?0:4);
    }
});

test('an interrupted upgrade remembers its first restore point when the same target resumes',async()=>{
    const f=fixture();
    await savedUpgrade(f);
    const before=f.model.capture(f.cache().loadoutData);
    f.block(row=>row.action==='unequipSoftware');
    await f.client.applyLoadoutPreset('Workshop',f.scope());await flush();
    assert.equal(f.cache().equipmentReceiptV1.phase,'pending');
    f.mutate({action:'unequipSoftware',moduleConfigId:'calendar'});
    await f.client.read();
    assert.equal(f.cache().equipmentReceiptV1.phase,'resume');
    f.block(()=>false);
    await f.client.applyLoadoutPreset('Workshop',f.scope());await flush();
    assert.equal(f.cache().equipmentReceiptV1.phase,'closed');
    await f.client.restoreLoadoutPreset(f.scope());await flush();
    assert.ok(f.model.equal(before,f.model.capture(f.cache().loadoutData)));
});

test('a late last step confirms the complete set without replaying the preceding changes',async()=>{
    const f=fixture();
    await savedUpgrade(f);
    f.block(row=>row.action==='equipSoftware');
    await f.client.applyLoadoutPreset('Workshop',f.scope());await flush();
    assert.equal((await f.client.read()).operation.phase,'unconfirmed');
    f.mutate({action:'equipSoftware',moduleConfigId:'journal'});
    assert.equal((await f.client.read()).operation.phase,'observed');
    assert.equal(f.requests.filter(row=>row.action==='equipSoftware').length,1);
});

test('equipped stubs cannot replace complete owned metadata or remove a usable target',async()=>{
    const f=recommendedFixture(),data=f.cache().loadoutData;
    const tool=data.ownedSoftware.find(x=>x.id==='journal');
    data.equippedHardware.cpu=data.ownedHardware.find(row=>row.id==='cpu-new');
    data.equippedHardware.psu=data.ownedHardware.find(row=>row.id==='psu-new');
    const original=await f.suggest();
    tool.specs[0].fileTypes=['DOC'];
    data.equippedSoftware=[{id:'journal',name:'',abilities:[],specs:null,consuming:{}}];
    const result=await f.suggest();
    assert.equal(result.softwareName,'Journal');
    assert.equal(result.power,original.power);
    data.equippedSoftware[0].consuming=tool.consuming;
    tool.consuming={};
    assert.equal((await f.suggest()).power,original.power);
});
