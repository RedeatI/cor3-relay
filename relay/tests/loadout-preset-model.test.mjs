import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const context = vm.createContext({});
vm.runInContext(readFileSync(new URL('../extension/loadout-presets.js', import.meta.url), 'utf8'), context);
const model = context.Cor3LoadoutPresets;

function loadout() {
    const equippedHardware = {
        cpu: { id: 'cpu-a', category: 'cpu', specs: { cpuConsuming: 1, cpuCores: 4 } },
        gpu: { id: 'gpu-a', category: 'gpu', specs: { gpuConsuming: 1, gpuMemory: 4 } },
        ram: { id: 'ram-a', category: 'ram', specs: { ramMemory: 8 } },
        psu: { id: 'psu-a', category: 'psu', specs: { psuPower: 3 } },
    };
    const cpu = { id: 'cpu-b', category: 'cpu', specs: { cpuConsuming: 1.5, cpuCores: 8 } };
    const software = { id: 'editor', consuming: { cpu_cores: [1, 3, 4], ram_memory: [2, 4] } };
    return {
        equippedHardware,
        equippedSoftware: [],
        ownedHardware: [...Object.values(equippedHardware), cpu],
        ownedSoftware: [software],
    };
}

test('capture, no-change planning and install confirmation read only equipped rows', () => {
    const source = loadout();
    source.equippedSoftware = [{ id: 'editor' }];
    let reads = 0;
    for (const key of ['ownedHardware', 'ownedSoftware']) Object.defineProperty(source, key, {
        get() { reads++; return []; },
    });
    const current = model.capture(source);
    assert.equal(current.hardware.cpu, 'cpu-a');
    assert.deepEqual(Array.from(current.software), ['editor']);
    assert.equal(model.makePlan(source, current).steps.length, 0);
    assert.equal(model.verifiesStep(source, { kind: 'hardware', slot: 'cpu', moduleId: 'cpu-a', install: true }), true);
    assert.equal(model.verifiesStep(source, { kind: 'software', moduleId: 'editor', install: true }), true);
    assert.equal(reads, 0);
    source.equippedSoftware = [];
    assert.equal(model.verifiesStep(source, { kind: 'software', moduleId: 'editor', install: false }), false);
    assert.equal(reads, 1);
});

test('partial equipped specs can borrow missing fields from the matching owned row without overriding live values', () => {
    const source = loadout();
    source.equippedHardware.cpu = { id: 'cpu-a', specs: { cpu_consuming: 1.25 } };
    const current = model.capture(source);
    const target = { ...current, software: ['editor'] };
    assert.deepEqual(Array.from(model.makePlan(source, target).steps, row => row.moduleId), ['editor']);
    source.equippedHardware.cpu.specs.cpu_consuming = 3;
    assert.equal(model.makePlan(source, target).blocked, 'PAGE_PRESET_CAPACITY_INSUFFICIENT');
});

test('an ambiguous replacement ID is rejected without disabling unrelated presets', () => {
    const source = loadout();
    source.ownedHardware.push({ id: 'cpu-b', category: 'gpu', specs: { gpuConsuming: .2 } });
    const current = model.capture(source);
    const ambiguous = { ...current, hardware: { ...current.hardware, cpu: 'cpu-b' } };
    assert.equal(model.makePlan(source, ambiguous).blocked, 'PAGE_PRESET_ITEM_UNAVAILABLE');
    source.ownedHardware.push({ id: 'cpu-a', category: 'gpu', specs: {} });
    assert.deepEqual(Array.from(model.makePlan(source, { ...current, software: ['editor'] }).steps, row => row.moduleId), ['editor']);
});

test('sparse equipped or saved kit software is malformed rather than evidence of an empty slot', () => {
    const source = loadout();
    const current = model.capture(source);
    source.equippedSoftware = Array(1);
    assert.equal(model.capture(source), null);
    assert.equal(model.readLibrary({ presets: [
        { name: 'Incomplete', updatedAt: 1, kit: { ...current, software: Array(1) } },
        { name: 'Usable', updatedAt: 2, kit: current },
    ] }).presets.length, 1);
});
