import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import vm from 'node:vm';

const worker = readFileSync(new URL('../extension/background-page-recovery.js', import.meta.url), 'utf8');
const id = 'FREEL_FF000245-2045';
const original = {
    accountId: id, documentId: 'a'.repeat(32), browserDocumentId: '11111111-1111-1111-1111-111111111111',
    epoch: 1, tabId: 24, windowId: 31, url: 'https://cor3.gg/',
};
const scope = key => `center:${id}:${key}`;
const name = 'cor3-background-page-recovery';
const queue = scope('networkRuntimeStatus');
const attempt = scope('backgroundPageRecoveryAttempt');
const option = scope('pageAutoReloadEnabled');

function event() {
    const listeners = [];
    return { addListener: method => listeners.push(method), emit: (...args) => listeners.forEach(fn => fn(...args)) };
}

async function setup({ nativeDocument = true } = {}) {
    let now = 100_000;
    let due = null;
    let nextTimer = 0;
    const timers = new Map();
    const onBound = event(), onRevoke = event(), alarm = event(), changed = event(), focused = event(), updated = event(), activated = event();
    const fixture = {
        target: { ...original, browserDocumentId: nativeDocument ? original.browserDocumentId : null },
        tab: { id: original.tabId, windowId: original.windowId, url: original.url, active: false,
            discarded: false, status: 'complete' },
        window: { id: original.windowId, type: 'normal', focused: true, state: 'maximized' },
        store: { cor3CenterBrowserAccount: { version: 1, accountId: id } },
        result: 'idle',
        reloadRejects: false,
        reloads: [],
        probes: [],
        messages: [],
        port: null,
        admitPort: true,
        portScope: null,
        afterWrite: null,
        changed, focused, activated, updated,
        now: () => now,
        bind(target) {
            fixture.target = target;
            (target ? onBound : onRevoke).emit();
        },
        async alarm(lateBy = 0) {
            assert.notEqual(due, null, 'a recovery alarm was scheduled');
            now = due + lateBy;
            due = null;
            alarm.emit({ name });
            await setImmediate();
            for (const [timer, fn] of timers) {
                timers.delete(timer);
                now += 5000;
                fn();
            }
            await setImmediate();
        },
        isScheduled: () => due !== null,
    };
    function assertFrame(options) {
        if (fixture.target.browserDocumentId) {
            assert.equal(options.documentId, fixture.target.browserDocumentId);
            assert.equal(Object.hasOwn(options, 'frameId'), false);
        } else {
            assert.equal(options.frameId, 0);
            assert.equal(Object.hasOwn(options, 'documentId'), false);
        }
    }
    const api = {
        runtime: {},
        alarms: {
            async create(alarmName, options) { assert.equal(alarmName, name); due = options.when; },
            async clear() { due = null; return true; },
            onAlarm: alarm,
        },
        storage: {
            local: {
                async get(keys) { return Object.fromEntries(keys.filter(key => Object.hasOwn(fixture.store, key))
                    .map(key => [key, fixture.store[key]])); },
                async set(values) { Object.assign(fixture.store, values); fixture.afterWrite?.(); },
            },
            onChanged: changed,
        },
        tabs: {
            async get(tabId) { assert.equal(tabId, original.tabId); return { ...fixture.tab }; },
            connect(tabId, options) {
                assert.equal(tabId, original.tabId);
                assert.equal(options.name, name);
                assertFrame(options);
                const port = { onMessage: event(), onDisconnect: event(), disconnect() {} };
                fixture.port = port;
                if (fixture.admitPort) queueMicrotask(() => {
                    const { accountId, documentId } = fixture.portScope ?? fixture.target;
                    port.onMessage.emit({ type: 'ready', accountId, documentId });
                });
                return port;
            },
            async sendMessage(tabId, message, options) {
                assert.ok(fixture.port, 'the content port must exist before a probe');
                assert.equal(tabId, original.tabId);
                assertFrame(options);
                assert.equal(message.documentId, fixture.target.documentId);
                assert.equal(message.type, `${name}-probe`);
                fixture.probes.push([tabId, now]);
                if (fixture.result === 'timeout') return new Promise(() => {});
                if (fixture.result === 'rejected') throw new Error('No receiver');
                return { documentId: message.documentId, accountId: id, hidden: fixture.result !== 'visible',
                    idle: fixture.result === 'idle' };
            },
            async reload(tabId) {
                fixture.reloads.push(tabId);
                if (fixture.reloadRejects) throw Error('No acknowledgement');
            },
            onActivated: activated,
            onUpdated: updated,
        },
        windows: { async get() { return { ...fixture.window }; }, onFocusChanged: focused },
    };
    const context = vm.createContext({
        chrome: api,
        Cor3CenterBinding: {
            recoveryTarget: () => fixture.target, onBound: onBound.addListener, onRevoke: onRevoke.addListener,
        },
        Date: { now: () => now },
        console: { warn: value => fixture.messages.push(value) },
        setTimeout: fn => { const timer = ++nextTimer; timers.set(timer, fn); return timer; },
        clearTimeout: timer => timers.delete(timer),
    });
    vm.runInContext(worker, context);
    await setImmediate();
    return fixture;
}

async function firstMiss(fixture) {
    await fixture.alarm();
    assert.equal(fixture.probes.length, 1);
    fixture.result = 'timeout';
    await fixture.alarm();
    assert.equal(fixture.probes.length, 2);
    assert.deepEqual(fixture.reloads, []);
}

test('only two separated timeouts after a fresh exact-document idle reading request one reload', async () => {
    const fixture = await setup();
    await firstMiss(fixture);
    await fixture.alarm();
    assert.deepEqual(fixture.reloads, [original.tabId]);
    assert.ok(fixture.probes[2][1] - fixture.probes[1][1] >= 180_000);
    assert.equal(fixture.store[attempt].browserDocumentId, original.browserDocumentId);
    assert.match(fixture.messages[0], /Reload requested/);
    assert.equal(fixture.isScheduled(), false);
});

test('a minimized unfocused window can recover its selected tab, with no retry after a lost acknowledgement', async () => {
    const fixture = await setup();
    fixture.tab.active = true;
    fixture.window.focused = false;
    fixture.window.state = 'minimized';
    fixture.reloadRejects = true;
    await firstMiss(fixture);
    await fixture.alarm();
    assert.deepEqual(fixture.reloads, [original.tabId]);
    assert.match(fixture.messages[0], /could not be confirmed/);
    fixture.bind({ ...original, epoch: 2 });
    await setImmediate();
    await fixture.alarm();
    assert.equal(fixture.probes.length, 3);
    assert.equal(fixture.reloads.length, 1);
    fixture.bind({ ...original, epoch: 3, browserDocumentId: '22222222-2222-2222-2222-222222222222' });
    await setImmediate();
    await fixture.alarm();
    assert.equal(fixture.probes.length, 3, 'the replacement document also observes the per-account cooldown');
});

test('active, discarded, browser-frozen, and disabled tabs send no page probe', async () => {
    for (const change of [
        f => { f.tab.active = true; },
        f => { f.tab.discarded = true; },
        f => { f.tab.frozen = true; },
        f => { f.store[option] = false; },
        f => { f.store.helperMode = true; },
    ]) {
        const fixture = await setup();
        change(fixture);
        await fixture.alarm();
        assert.deepEqual(fixture.probes, []);
        assert.deepEqual(fixture.reloads, []);
    }
});

test('a document that does not accept the browser port cannot provide recovery evidence', async () => {
    const fixture = await setup();
    fixture.admitPort = false;
    await fixture.alarm();
    await fixture.alarm();
    assert.deepEqual(fixture.probes, []);
    assert.deepEqual(fixture.reloads, []);
});

test('Gecko uses a top-frame port and a Relay document receipt without native document metadata', async () => {
    const fixture = await setup({ nativeDocument: false });
    await firstMiss(fixture);
    await fixture.alarm();
    assert.deepEqual(fixture.reloads, [original.tabId]);
    assert.equal(fixture.store[attempt].documentId, original.documentId);
    assert.equal(fixture.store[attempt].browserDocumentId, null);
    fixture.bind({ ...fixture.target, epoch: 2 });
    await setImmediate();
    await fixture.alarm();
    assert.equal(fixture.probes.length, 3);
    assert.equal(fixture.reloads.length, 1);
});

test('Gecko rejects an old document or wrong-account top-frame handshake', async () => {
    for (const scope of [{ ...original, documentId: 'c'.repeat(32) },
        { ...original, accountId: 'FREEL_FF000987-0987' }]) {
        const fixture = await setup({ nativeDocument: false });
        fixture.portScope = scope;
        await fixture.alarm();
        assert.deepEqual(fixture.probes, []);
        assert.deepEqual(fixture.reloads, []);
    }
});

test('Gecko navigation, revocation and a visible-frame transition each discard previous timeout evidence', async () => {
    for (const invalidate of [
        f => { f.port.onDisconnect.emit(); },
        f => { f.bind(null); },
        f => { f.port.onMessage.emit({ type: 'unsafe' }); },
        f => { f.focused.emit(original.windowId); },
        f => { f.bind({ ...f.target, epoch: 2, documentId: 'c'.repeat(32) }); },
    ]) {
        const fixture = await setup({ nativeDocument: false });
        await firstMiss(fixture);
        invalidate(fixture);
        await setImmediate();
        if (fixture.isScheduled()) await fixture.alarm();
        assert.deepEqual(fixture.reloads, []);
        assert.equal(fixture.store[attempt], undefined);
    }
});

test('a delayed alarm cannot act on expired idle evidence', async () => {
    const fixture = await setup();
    await firstMiss(fixture);
    await fixture.alarm(40_000);
    assert.deepEqual(fixture.reloads, []);
    assert.equal(fixture.store[attempt], undefined);
});

test('busy states, foreground recovery, and immediate transport errors do not accumulate a timeout pair', async () => {
    for (const status of ['busy', 'visible', 'rejected']) {
        const fixture = await setup();
        if (status === 'rejected') await fixture.alarm();
        fixture.result = status;
        await fixture.alarm();
        fixture.result = 'timeout';
        await fixture.alarm();
        await fixture.alarm();
        assert.deepEqual(fixture.reloads, []);
    }
});

test('new queue evidence, activity notices, port unload, focus, or a replaced document disarm earlier idle proof', async () => {
    for (const invalidate of [
        f => { f.store[queue] = { accountId: id, documentId: original.documentId, updatedAt: f.now(), active: 'state-change' }; },
        f => { f.port.onMessage.emit({ type: 'unsafe' }); },
        f => { f.port.onDisconnect.emit(); },
        f => { f.focused.emit(original.windowId); },
        f => { f.bind({ ...original, epoch: 2, browserDocumentId: '22222222-2222-2222-2222-222222222222' }); },
        f => { f.store[scope('autoJobsRunning')] = true; },
    ]) {
        const fixture = await setup();
        await firstMiss(fixture);
        invalidate(fixture);
        await setImmediate();
        await fixture.alarm();
        assert.deepEqual(fixture.reloads, []);
        assert.equal(fixture.store[attempt], undefined);
    }
});

test('reload rechecks tab activity and account settings after persisting its reservation', async () => {
    for (const change of [f => { f.tab.active = true; }, f => { f.store[option] = false; },
        f => { f.port.onDisconnect.emit(); }]) {
        const fixture = await setup();
        await firstMiss(fixture);
        fixture.afterWrite = () => change(fixture);
        await fixture.alarm();
        assert.deepEqual(fixture.reloads, []);
    }
});
