import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = name => readFileSync(new URL('../extension/' + name, import.meta.url), 'utf8');

test('a 150-event burst copies history rows only for the one published snapshot', async () => {
    const box = vm.createContext({ copiedRows: 0 });
    vm.runInContext(`
        const nativeMap = Array.prototype.map;
        Array.prototype.map = function (fn, receiver) {
            if (this[0]?.code === 'queue.started' && typeof this[0]?.at === 'number') copiedRows += this.length;
            return nativeMap.call(this, fn, receiver);
        };
    `, box);
    vm.runInContext(read('run-log.js'), box);
    let now = 0;
    const saved = [];
    const log = box.Cor3RunLog.create({
        now: () => now, scope: () => ({ accountId: 'account', documentId: 'document' }),
        sink: payload => saved.push(payload),
    });
    for (let step = 0; step < 150; step++) {
        now += 2000;
        log.log('queue.started', 'batch step', { step, token: 'fixture-only' });
    }
    await log.flush();
    assert.equal(saved.length, 1);
    assert.equal(log.stats().coalesced, 149);
    assert.equal(box.copiedRows, 120);
    assert.deepEqual(Array.from(saved[0].entries, row => row.data.step), Array.from({ length: 120 }, (_, i) => i + 30));
    assert.ok(saved[0].entries.every(row => row.data.token === '[REDACTED]'));
});

test('an in-flight publication retains its rows while clock rollback and age limits trim new history', async () => {
    const box = vm.createContext({});
    vm.runInContext(read('run-log.js'), box);
    let now = 1000, release;
    const saved = [];
    const log = box.Cor3RunLog.create({
        now: () => now, scope: () => ({ accountId: 'account', documentId: 'document' }),
        sink: async payload => {
            saved.push(payload);
            if (saved.length === 1) await new Promise(done => { release = done; });
        },
    });
    log.log('page.ready', 'first');
    await new Promise(done => setImmediate(done));
    now = 2000;
    log.log('read.started', 'future after clock rollback');
    now = 1500;
    log.log('read.finished', 'clock restored');
    now += 8 * 3_600_000;
    log.log('page.ready', 'next day');
    release();
    await log.flush();
    assert.deepEqual(saved.map(payload => Array.from(payload.entries, row => row.message)), [['first'], ['next day']]);
});

test('an unbound extension console forwards every entry without formatting nonexistent storage output', async () => {
    let redactCalls = 0;
    const messages = [], batches = [], timers = [];
    let scope = null;
    const box = vm.createContext({
        chrome: { storage: { local: {} } },
        location: { protocol: 'chrome-extension:' },
        console: { log: value => messages.push(value), warn(){}, error(){} },
        Cor3RunLog: { redact(value) { redactCalls++; return value; } },
        Cor3CenterBinding: { snapshot: () => scope },
        Cor3CenterStore: { appendConsole(batch) { batches.push(batch); } },
        setTimeout(fn) { timers.push(fn); return timers.length; },
    });
    vm.runInContext(read('console-logger.js'), box);
    for (let i = 0; i < 250; i++) box.console.log(i);
    assert.equal(messages.length, 250);
    assert.equal(timers.length, 0);
    assert.equal(redactCalls, 0);
    scope = { accountId: 'account', documentId: 'document' };
    box.console.log('bound status');
    assert.equal(redactCalls, 1);
    timers.shift()();
    await new Promise(done => setImmediate(done));
    assert.equal(batches[0][0].args, 'bound status');
});
