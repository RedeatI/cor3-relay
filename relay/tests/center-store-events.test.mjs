import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../extension/center-store.js', import.meta.url), 'utf8');
const account = 'FREEL_FF000014-0014';
const prefix = 'center:' + account + ':';

function fixture({ clone = structuredClone, resolve } = {}) {
    const binding = { accountId: account, documentId: '12'.repeat(16), epoch: 1 };
    let listener;
    let diagnostics = 0;
    const context = vm.runInNewContext(source + '\n;globalThis', {
        chrome: {
            storage: { local: {}, onChanged: { addListener: handler => { listener = handler; } } },
            runtime: { id: 'fixture-extension', onMessage: { addListener() {} } },
        },
        Cor3CenterBinding: { snapshot: () => binding, isCurrent: value => value === binding, resolve: resolve ?? (async () => binding) },
        Cor3RunLog: { errorRows: rows => { diagnostics++; return rows?.map(() => ({ message: '[redacted]' })); } },
        structuredClone: clone,
    });
    return {
        listen: subscriber => context.Cor3CenterStore.onChanged.addListener(subscriber),
        emit: changes => listener(changes, 'local'),
        diagnostics: () => diagnostics,
    };
}

test('scoped change subscriptions copy a large payload only for subscribers that read it', async () => {
    let marketCopies = 0;
    const f = fixture({ clone(value) {
        if (value?.marketData?.newValue?.jobs || value?.newValue?.jobs) marketCopies++;
        return structuredClone(value);
    } });
    for (let i = 0; i < 3; i++) f.listen(event => assert.equal(event.autoJobsRunning.newValue, true));
    f.listen(event => {
        assert.deepEqual(Object.keys(event), ['autoJobsRunning', 'marketData']);
        assert.equal(event.marketData.newValue.jobs.length, 250);
        assert.equal(event.marketData, event.marketData, 'the same subscriber receives a stable clone');
    });
    await f.emit({
        [prefix + 'autoJobsRunning']: { newValue: true },
        [prefix + 'marketData']: { newValue: { jobs: Array.from({ length: 250 }, (_, id) => ({ id })) } },
    });
    assert.equal(marketCopies, 1);
});

test('diagnostic events redact only when read and keep the result independent per subscriber', async () => {
    const f = fixture();
    const changes = { [prefix + 'cor3_errors']: { newValue: [{ message: 'fixture sensitive text' }] } };
    f.listen(event => assert.equal(Object.hasOwn(event, 'cor3_errors'), true));
    await f.emit(changes);
    assert.equal(f.diagnostics(), 0);
    let second;
    f.listen(event => { event.cor3_errors.newValue[0].message = 'subscriber edited local copy'; });
    f.listen(event => { second = event.cor3_errors.newValue[0].message; });
    await f.emit(changes);
    assert.equal(second, '[redacted]');
    assert.equal(f.diagnostics(), 1);
});

test('a denied proof does not expose account changes to lazy readers', async () => {
    const f = fixture({ resolve: async () => null });
    let received;
    f.listen(event => { received = event; });
    await f.emit({
        [prefix + 'marketData']: { newValue: { jobs: [{ id: 10 }] } },
        helperMode: { newValue: true },
    });
    assert.deepEqual(Object.keys(received), ['helperMode']);
    assert.equal(received.helperMode.newValue, true);
});
