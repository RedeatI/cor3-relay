import {c3CopySource,c3FormatSource} from "./c3-ui-language-fixture.mjs";
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../extension/inpage-controls.js', import.meta.url), 'utf8');
const start = source.indexOf(' const presetErrors=');
const end = source.indexOf(' const choices=new Map();', start);
const eventsStart = source.indexOf(" el('loadoutPresetsSection').addEventListener");
const eventsEnd = source.indexOf(" for (const kind of ['hardware','software'])", eventsStart);
const flush = () => new Promise(resolve => setImmediate(resolve));
const scopeA = { documentId: 'doc-a', accountId: 'FREEL_FF000001-0001' };
const scopeB = { documentId: 'doc-b', accountId: 'FREEL_FF000002-0002' };
const presets = [{ name: '远征 A', updatedAt: 40 }, { name: 'Second', updatedAt: 42 }];
const suggestionRoles = [{ ability: 'DECRYPT', target: '.doc' }];

class Node {
    attributes = {};
    children = [];
    events = new Map();
    value = '';
    textContent = '';

    get firstChild() { return this.children[0]; }
    addEventListener(type, handle) { this.events.set(type, handle); }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(name, value) { this.attributes[name] = value; }
    getAttribute(name) { return this.attributes[name]; }
    contains(node) { return this.children.includes(node); }
    closest() { return this; }
    emit(type, options = {}) { return this.events.get(type)?.({ isTrusted: true, preventDefault() {}, target: this, ...options }); }
}

function fixture() {
    const nodes = new Map();
    const el = name => {
        if (!nodes.has(name)) nodes.set(name, new Node());
        return nodes.get(name);
    };
    const previewCalls = [];
    const suggestionCalls = [];
    const writes = [];
    let scope = scopeA;
    const viewOf = (presetList, at = 100, canRestore = true, operation = null, queue = null, restoreRevision, suggestionReady = true, suggestionRevision = 1) => ({
        scope, allowed: true, operation, queue,
        loadout: { at, presets: presetList, available: true, canRestore, restoreRevision, suggestionRoles, suggestionReady, suggestionRevision },
    });
    let readVisible = true, now = 0, english = false;
    const addRead = name => new Promise((resolve, reject) => previewCalls.push({ resolve, reject, name }));
    const api = {
        previewLoadoutPreset: name => addRead(name),
        previewLoadoutRestore: () => addRead(null),
        suggestLoadout: (role, expected, at) => new Promise(resolve => suggestionCalls.push({ role, expected, at, resolve })),
        saveLoadoutPreset: (name, _scope, replace) => { writes.push(['save', name, replace]); return { phase: 'saved' }; },
        deleteLoadoutPreset: name => { writes.push(['delete', name]); return { phase: 'saved' }; },
        applyLoadoutPreset: (name, expected, stamp) => { writes.push(['apply', name, expected.accountId, stamp]); return { phase: 'queued' }; },
        restoreLoadoutPreset: (expected, stamp) => { writes.push(['restore', expected.accountId, stamp]); return { phase: 'queued' }; },
    };
    const context = vm.createContext({
        document: { createElement: () => new Node() },
        el, current: null, busy: false, stale: false, Date: { now: () => now },
        Cor3UiLanguage: { message: id => english && id === 'c3.copy.choose-a-role-to-compare-equipment-you-own' ? 'Choose a role' : id },
        errors: { get PAGE_EQUIPMENT_PENDING() { return english ? 'Equipment change pending' : '已有配装操作等待确认'; } },
        host: { dataset: { view: 'operations' } },
        canPollPanel: () => readVisible,
        client: () => api, currentScope: () => scope,
        samePageScope: (left, right) => left?.accountId === right?.accountId && left?.documentId === right?.documentId,
        setText: (node, value) => { node.textContent = value; },
        act: async (event, action) => { if (event.isTrusted) return action(scope); },
    });
    vm.runInContext(c3CopySource+c3FormatSource+source.slice(start, end) + source.slice(eventsStart, eventsEnd) + String.raw`
        globalThis.view = next => {
            if (!samePageScope(current?.scope, next.scope)) resetPresets();
            current = next;
            renderLoadoutPresets(current);
            syncPresetControls();
        };
        globalThis.hide = () => { invalidatePresetPreview(); syncPresetControls(); };
    `, context);
    el('loadoutSection').open = true;
    el('loadoutPresetsSection').open = true;
    context.view(viewOf(presets));
    return {
        el, previewCalls, suggestionCalls, writes,
        choose(index, options) { el('presetChoices').emit('click', { target: el('presetChoices').children[index], ...options }); },
        update({ nextScope = scopeA, list = presets, at, canRestore, operation, queue, restoreRevision, suggestionReady, suggestionRevision } = {}) {
            scope = nextScope;
            context.view(viewOf(list, at, canRestore, operation, queue, restoreRevision, suggestionReady, suggestionRevision));
        },
        clock: milliseconds => { now += milliseconds; },
        useEnglish() { english = true; },
        hide() { readVisible = false; context.hide(); },
    };
}

const nextStep = [{ kind: 'hardware', name: '<owned device>', install: true }];

test('a pending equipment warning clears after the locale changes and the operation finishes', () => {
    const f = fixture();
    f.el('presetSuggestSection').open = true;
    f.update({ queue: { queued: ['page-equip'] } });
    assert.equal(f.el('presetSuggestStatus').textContent, '已有配装操作等待确认');
    f.useEnglish();
    f.update();
    assert.equal(f.el('presetSuggestStatus').textContent, 'Choose a role');
    assert.equal(f.suggestionCalls.length, 0);
});

test('a suggestion runs only on a trusted role click and ignores the result from an older loadout', async () => {
    const f = fixture();
    f.el('presetSuggestSection').open = true;
    f.el('presetSuggestSection').emit('toggle');
    const firstRole = f.el('presetSuggestRoles').children[0];
    assert.equal(firstRole.children[1].getAttribute('data-language-raw'), '');
    assert.equal(firstRole.children[1].textContent, '.doc');
    f.update();
    assert.equal(f.el('presetSuggestRoles').children[0], firstRole);
    f.el('presetSuggestRoles').emit('click', { target: firstRole, isTrusted: false });
    assert.equal(f.suggestionCalls.length, 0);
    f.el('presetSuggestRoles').emit('click', { target: firstRole });
    f.el('presetSuggestRoles').emit('click', { target: firstRole });
    assert.equal(f.suggestionCalls.length, 1);
    assert.deepEqual(f.suggestionCalls[0].role, suggestionRoles[0]);
    const result = { softwareName: '<owned software>', power: 15, steps: nextStep };
    f.suggestionCalls[0].resolve(result);
    await flush();
    assert.equal(f.el('presetSuggestName').textContent, '<owned software>');
    assert.equal(f.el('presetSuggestSteps').children.length, 1);
    assert.equal(f.el('presetApply').disabled, true);
    f.update();
    assert.equal(f.suggestionCalls.length, 1);
    f.el('presetSuggestRoles').emit('click', { target: firstRole });
    f.update({ at: 200 });
    f.suggestionCalls[1].resolve(result);
    await flush();
    assert.equal(f.el('presetSuggestName').textContent, '');
    assert.equal(f.el('presetSuggestSteps').children.length, 0);
    assert.deepEqual(f.writes, []);
});

test('a completed suggestion clears for equipment changes or invalidated loadout without waiting for a new timestamp', async () => {
    const f = fixture();
    f.el('presetSuggestSection').open = true;
    f.el('presetSuggestSection').emit('toggle');
    const target = f.el('presetSuggestRoles').children[0];
    const click = () => f.el('presetSuggestRoles').emit('click', { target });
    for (const unavailable of [{ queue: { queued: ['page-equip'] } }, { suggestionReady: false }, { suggestionRevision: 2 }]) {
        click();
        f.suggestionCalls.at(-1).resolve({ softwareName: 'Result', power: 15, steps: nextStep });
        await flush();
        assert.equal(f.el('presetSuggestName').textContent, 'Result');
        f.update(unavailable);
        assert.equal(f.el('presetSuggestName').textContent, '');
        assert.equal(f.el('presetSuggestSteps').children.length, 0);
        assert.equal(target.disabled, unavailable.suggestionRevision !== 2);
        f.update();
    }
    assert.equal(f.suggestionCalls.length, 3);
});

test('loadout preset controls live inside the C3 loadout and keep saved names as text', () => {
    const block = source.slice(source.indexOf('id="loadoutSection"'), source.indexOf('id="hardwareHeading"'));
    assert.match(block, /id="loadoutPresetsSection"/);
    assert.match(block, /id="presetName"/);
    assert.match(block, /role="status" aria-live="polite"/);
    assert.doesNotMatch(block, /<select[\s>]/);
    const f = fixture();
    const first = f.el('presetChoices').children[0];
    assert.equal(first.textContent, '远征 A');
    assert.equal(first.getAttribute('data-language-raw'), '');
    f.update();
    assert.equal(f.el('presetChoices').children[0], first);
    assert.equal(f.previewCalls.length, 0);
});

test('only the current preset preview renders, and it supplies the apply stamp', async () => {
    const f = fixture();
    f.choose(0, { isTrusted: false });
    assert.equal(f.previewCalls.length, 0);
    f.choose(0);
    f.choose(1);
    assert.equal(f.el('presetApply').disabled, true);
    f.previewCalls[1].resolve({ name: 'Second', steps: nextStep, stamp: 'second-stamp' });
    await flush();
    f.previewCalls[0].resolve({ name: '远征 A', steps: [], stamp: 'obsolete' });
    await flush();
    assert.equal(f.el('presetSteps').children.length, 1);
    assert.equal(f.el('presetSteps').children[0].children[1].textContent, '<owned device>');
    assert.equal(f.el('presetSteps').children[0].children[1].getAttribute('data-language-raw'), '');
    f.update();
    assert.equal(f.previewCalls.length, 2);
    f.el('presetApply').emit('click', { isTrusted: false });
    assert.deepEqual(f.writes, []);
    f.el('presetApply').emit('click');
    assert.deepEqual(f.writes, [['apply', 'Second', scopeA.accountId, 'second-stamp']]);
});

test('scope and visibility changes discard a pending preset preview', async () => {
    const f = fixture();
    f.choose(0);
    f.update({ nextScope: scopeB, list: [], canRestore: false });
    f.previewCalls[0].resolve({ name: presets[0].name, steps: nextStep, stamp: 'old-scope' });
    await flush();
    assert.equal(f.el('presetSteps').children.length, 0);
    assert.equal(f.el('presetApply').disabled, true);
    assert.equal(f.el('presetChoices').children.length, 0);
    assert.equal(f.el('presetRestore').hidden, true);

    f.update({ nextScope: scopeB });
    f.choose(0);
    f.hide();
    f.previewCalls[1].resolve({ name: presets[0].name, steps: nextStep, stamp: 'old-view' });
    await flush();
    assert.equal(f.el('presetSteps').children.length, 0);
    assert.equal(f.el('presetApply').disabled, true);
});

test('no-op or blocked previews cannot apply, while restore passes its verified stamp', async () => {
    const f = fixture();
    f.choose(0);
    f.previewCalls[0].resolve({ name: presets[0].name, steps: [], stamp: 'no-change' });
    await flush();
    assert.equal(f.el('presetApply').disabled, true);
    f.choose(1);
    f.previewCalls[1].resolve({ name: presets[1].name, steps: nextStep, blocked: 'PAGE_PRESET_CAPACITY_INSUFFICIENT' });
    await flush();
    assert.equal(f.el('presetApply').disabled, true);
    assert.match(f.el('presetStatus').textContent, /超出可用资源/);
    f.el('presetRestore').emit('click');
    assert.equal(f.previewCalls[2].name, null);
    f.previewCalls[2].resolve({ steps: nextStep, stamp: 'restore-stamp' });
    await flush();
    f.el('presetApply').emit('click');
    assert.deepEqual(f.writes, [['restore', scopeA.accountId, 'restore-stamp']]);
});

test('saving trims the new name, and removal requires a second deliberate click', async () => {
    const f = fixture();
    f.el('presetName').value = ' Nice set ';
    f.el('presetName').emit('input');
    f.el('presetName').emit('keydown', { key: 'Enter', isComposing: true });
    assert.deepEqual(f.writes, []);
    f.el('presetName').emit('keydown', { key: 'Enter' });
    await flush();
    assert.equal(f.el('presetName').value, '');
    assert.deepEqual(f.writes, [['save', 'Nice set', false]]);

    f.update({ list: [...presets, { name: 'Nice set', updatedAt: 45 }] });
    f.choose(0);
    f.el('presetDelete').emit('click', { isTrusted: false });
    f.el('presetDelete').emit('click');
    assert.equal(f.el('presetDelete').textContent, '确认删除方案');
    assert.deepEqual(f.writes, [['save', 'Nice set', false]]);
    f.choose(1);
    assert.equal(f.el('presetDelete').textContent, '删除方案');
    f.el('presetDelete').emit('click');
    f.el('presetDelete').emit('click');
    await flush();
    assert.deepEqual(f.writes.at(-1), ['delete', 'Second']);
});

test('same-name saves explicitly offer replacing the existing preset', async () => {
    const f = fixture();
    f.el('presetName').value = presets[0].name;
    f.el('presetName').emit('input');
    assert.equal(f.el('presetSave').textContent, '覆盖同名方案');
    f.el('presetSave').emit('click');
    await flush();
    assert.deepEqual(f.writes, [['save', presets[0].name, true]]);
});


test('selecting the same preset shares the active and the completed preview', async () => {
    const f = fixture();
    f.choose(0);
    f.choose(0);
    assert.equal(f.previewCalls.length, 1);
    f.previewCalls[0].resolve({ name: presets[0].name, steps: nextStep, stamp: 'stable' });
    await flush();
    f.choose(0);
    f.update();
    assert.equal(f.previewCalls.length, 1);
    assert.equal(f.el('presetApply').disabled, false);
});

test('a transient preview failure recovers on the next eligible view read and caps repeated timeouts', async () => {
    const f = fixture();
    f.choose(0);
    f.previewCalls[0].reject(Error('CENTER_STORE_TIMEOUT'));
    await flush();
    f.update();
    assert.equal(f.previewCalls.length, 1);
    assert.match(f.el('presetStatus').textContent, /正在重试/);
    f.clock(1000);
    f.update();
    f.update();
    assert.equal(f.previewCalls.length, 2);
    f.previewCalls[1].resolve({ name: presets[0].name, steps: nextStep, stamp: 'recovered' });
    await flush();
    assert.equal(f.el('presetApply').disabled, false);

    f.choose(1);
    f.previewCalls[2].reject(Error('CENTER_STORE_UNAVAILABLE'));
    await flush();
    f.clock(1000);
    f.update();
    f.previewCalls[3].reject(Error('CENTER_STORE_TIMEOUT'));
    await flush();
    f.clock(60000);
    f.update();
    assert.equal(f.previewCalls.length, 4);
    assert.match(f.el('presetStatus').textContent, /请重新选择/);
    assert.equal(f.el('presetApply').disabled, true);
    f.choose(1);
    assert.equal(f.previewCalls.length, 5);
});

test('queued and active equipment suppress interim previews through the final confirmed read', async () => {
    const f = fixture();
    f.choose(0);
    f.update({ queue: { queued: ['page-equip'] } });
    assert.equal(f.el('presetApply').disabled, true);
    assert.match(f.el('presetStatus').textContent, /等待确认/);
    f.previewCalls[0].resolve({ name: presets[0].name, steps: nextStep, stamp: 'old' });
    await flush();
    f.update({ at: 120, operation: { phase: 'requested' } });
    f.update({ at: 150, queue: { active: 'page-equip' } });
    assert.equal(f.previewCalls.length, 1);
    assert.equal(f.el('presetSteps').children.length, 0);
    f.update({ at: 160, operation: { phase: 'observed' } });
    assert.equal(f.previewCalls.length, 2);
    f.previewCalls[1].resolve({ name: presets[0].name, steps: [], stamp: 'confirmed' });
    await flush();
    assert.match(f.el('presetStatus').textContent, /已符合方案/);
    assert.equal(f.el('presetApply').disabled, true);
    assert.deepEqual(f.writes, []);
});

test('a changed restore revision invalidates an otherwise unchanged preview', async () => {
    const f = fixture();
    f.update({ restoreRevision: 'before' });
    f.el('presetRestore').emit('click');
    f.previewCalls[0].resolve({ steps: nextStep, stamp: 'before' });
    await flush();
    assert.equal(f.el('presetApply').disabled, false);
    f.update({ restoreRevision: 'after' });
    assert.equal(f.previewCalls.length, 2);
    assert.equal(f.el('presetApply').disabled, true);
    f.previewCalls[1].resolve({ steps: nextStep, stamp: 'after' });
    await flush();
    f.el('presetApply').emit('click');
    assert.deepEqual(f.writes, [['restore', scopeA.accountId, 'after']]);
});
