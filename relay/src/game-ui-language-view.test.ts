import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { test } from 'node:test';
import {
    followGameLanguageInExtension, readLanguageFromGameTab, viewerReadType, viewReadType,
    type GameLanguageExtensionApi, type GameLanguageSender,
} from './game-ui-language-view.ts';
import { installGameLanguageWorker } from './game-ui-language-worker.ts';
import { localeRegistry, type Language } from './locales/registry.ts';

function event<Args extends unknown[]>() {
    const listeners = new Set<(...args: Args) => void>();
    return {
        addListener(listener: (...args: Args) => void) { listeners.add(listener); },
        removeListener(listener: (...args: Args) => void) { listeners.delete(listener); },
        emit(...args: Args) { for (const listener of listeners) listener(...args); },
        size: () => listeners.size,
    };
}

function fixture() {
    const extension = 'chrome-extension://language-fixture';
    const gameUrl = 'https://cor3.gg/';
    const game = (id: number, windowId: number, active: boolean) =>
        ({ id, windowId, active, url: gameUrl, status: 'complete', pendingUrl: '' });
    const tabs = new Map([[22, game(22, 2, true)], [11, game(11, 1, true)]]);
    const language = new Map<number, Language>([[11, 'zh'], [22, 'en']]);
    const queries: number[] = [];
    const reads: number[] = [];
    const onUpdated = event<[number, { url?: string; status?: string }, ReturnType<typeof game>]>();
    const onActivated = event<[{ windowId: number; tabId: number }]>();
    const onRemoved = event<[number, { windowId: number }]>();
    const onNavigated = event<[string]>();
    const onMessage = event<[unknown, GameLanguageSender]>();
    let ownerWindow = 1;
    let delay: Promise<unknown> | undefined;
    const api: GameLanguageExtensionApi = {
        runtime: { id: 'ext', getURL: path => extension + '/' + path, onMessage },
        windows: { async getCurrent() { return { id: ownerWindow, type: 'normal' }; } },
        tabs: {
            onUpdated, onActivated, onRemoved,
            async get(id) { return tabs.get(id); },
            async query({ windowId }) {
                queries.push(windowId);
                return [...tabs.values()];
            },
            async sendMessage(id, request, options) {
                assert.deepEqual(request, { type: 'cor3-relay-game-language-read' });
                assert.deepEqual(options, { frameId: 0 });
                reads.push(id);
                if (delay) {
                    const delayed = delay;
                    delay = undefined;
                    return delayed;
                }
                return { language: language.get(id) };
            },
        },
        devtools: { inspectedWindow: { tabId: 11 }, network: { onNavigated } },
    };
    const values: Language[] = [];
    const announce = (id: number, lifecycle = 'active', frameId = 0) => {
        const tab = tabs.get(id);
        onMessage.emit({ type: 'cor3-relay-game-language-changed' }, {
            id: 'ext', frameId, url: gameUrl, documentLifecycle: lifecycle, ...(tab ? { tab } : {}),
        });
    };
    const follow = (pathname = '/popup.html', search = '') =>
        followGameLanguageInExtension(api, { pathname, search }, value => values.push(value));
    return {
        extension, gameUrl, api, tabs, game, language, queries, reads, onRemoved, onUpdated, onActivated, onNavigated, onMessage,
        values, announce, follow, switchWindow: (id: number) => { ownerWindow = id; },
        hold() {
            let deliver!: (value: unknown) => void;
            delay = new Promise(resolve => { deliver = resolve; });
            return deliver;
        },
    };
}

test('initial popup paint uses the first current read, even when it agrees with the fallback', async () => {
    for (const lang of ['en', 'zh'] as const) {
        const f = fixture();
        const reply = f.hold();
        const painted: Language[] = [];
        const view = followGameLanguageInExtension(f.api, {pathname:'/popup.html', search:''},
            value => f.values.push(value), () => painted.push(f.values.at(-1)!));
        await turn();
        assert.deepEqual(f.values, ['en']);
        assert.deepEqual(painted, []);
        f.language.set(11, lang);
        view.refresh();
        await turn();
        assert.deepEqual(painted, [lang]);
        reply({language: 'fr'});
        view.refresh();
        await turn();
        assert.deepEqual(painted, [lang]);
        assert.equal(f.values.at(-1), lang);
        view.dispose();
    }
});

test('popup and side panels pin their own window and filter other tabs and inactive documents', async () => {
    const f = fixture();
    const view = f.follow('/popup.html', '?mode=sidepanel');
    await turn();
    assert.deepEqual(f.values, ['en', 'zh']);
    f.switchWindow(2);
    f.announce(22);
    f.announce(11, 'cached');
    f.announce(11, 'active', 1);
    await turn();
    assert.deepEqual(f.reads, [11]);
    f.language.set(11, 'en');
    f.announce(11);
    f.announce(11);
    await turn();
    assert.deepEqual(f.queries, [1, 1]);
    assert.deepEqual(f.reads, [11, 11]);
    assert.deepEqual(f.values, ['en', 'zh', 'en']);
    view.dispose();
    assert.equal(f.onUpdated.size(), 0);
    assert.equal(f.onMessage.size(), 0);
});

test('activation picks an active game tab, with fallback for an ambiguous owner window', async () => {
    const f = fixture();
    f.tabs.set(12, f.game(12, 1, false));
    f.language.set(12, 'en');
    const view = f.follow();
    await turn();
    assert.deepEqual(f.reads, [11]);
    f.tabs.set(11, f.game(11, 1, false));
    f.onActivated.emit({ windowId: 1, tabId: 15 });
    await turn();
    assert.deepEqual(f.values, ['en', 'zh', 'en']);
    assert.deepEqual(f.reads, [11]);
    f.tabs.delete(12);
    f.onRemoved.emit(12, { windowId: 1 });
    await turn();
    assert.deepEqual(f.reads, [11, 11]);
    assert.deepEqual(f.values, ['en', 'zh', 'en', 'zh']);
    view.dispose();
});

test('same-URL navigation invalidates an in-flight frame reply and rereads the new document', async () => {
    const f = fixture();
    const finishPrevious = f.hold();
    const view = f.follow();
    await turn();
    assert.deepEqual(f.reads, [11]);
    const loading = { ...f.game(11, 1, true), status: 'loading' };
    f.tabs.set(11, loading);
    f.onUpdated.emit(11, { status: 'loading' }, loading);
    await turn();
    f.language.set(11, 'en');
    const loaded = f.game(11, 1, true);
    f.tabs.set(11, loaded);
    f.onUpdated.emit(11, { status: 'complete' }, loaded);
    await turn();
    finishPrevious({ language: 'zh' });
    await turn();
    assert.deepEqual(f.reads, [11, 11, 11]);
    assert.deepEqual(f.values, ['en', 'zh', 'en']);
    view.dispose();
});

test('the toolbar popup reads C3 language while the committed game tab is still loading', async () => {
    const f = fixture();
    const loading = { ...f.game(11, 1, true), status: 'loading' };
    f.tabs.set(11, loading);
    // Edge can open the toolbar before the content listener finishes registering.
    const waitForReceiver = f.hold();
    const view = f.follow();
    await turn();
    assert.deepEqual(f.reads, [11]);
    waitForReceiver(undefined);
    await turn();
    assert.deepEqual(f.values, ['en']);
    f.announce(11);
    await turn();
    assert.deepEqual(f.reads, [11, 11]);
    assert.deepEqual(f.values, ['en', 'zh']);
    view.dispose();
});

test('a late receiver in a complete game tab gets one retry without a tab event', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const f = fixture();
    const send = f.api.tabs!.sendMessage!;
    let rejected = false;
    f.api.tabs!.sendMessage = async (...args) => {
        const reply = await send(...args);
        if (!rejected) {
            rejected = true;
            throw new Error('Receiving end does not exist');
        }
        return reply;
    };
    const painted: Language[] = [];
    const view = followGameLanguageInExtension(f.api, {pathname:'/popup.html', search:''},
        value => f.values.push(value), () => painted.push(f.values.at(-1)!));
    await turn();
    assert.deepEqual(f.reads, [11]);
    assert.deepEqual(painted, []);
    t.mock.timers.tick(400);
    await turn();
    assert.deepEqual(f.reads, [11, 11]);
    assert.deepEqual(painted, ['zh']);
    assert.deepEqual(f.values, ['en', 'zh']);
    t.mock.timers.tick(6000);
    await turn();
    assert.deepEqual(f.reads, [11, 11]);
    view.dispose();
});

test('a pending same-URL navigation cannot read the previous game document', async () => {
    const f = fixture();
    const old = { ...f.game(11, 1, true), status: 'loading', pendingUrl: f.gameUrl };
    f.tabs.set(11, old);
    const view = f.follow();
    await turn();
    assert.deepEqual(f.reads, []);
    assert.deepEqual(f.values, ['en']);
    const committed = { ...old, pendingUrl: '' };
    f.tabs.set(11, committed);
    f.announce(11);
    await turn();
    assert.deepEqual(f.reads, [11]);
    assert.deepEqual(f.values, ['en', 'zh']);
    view.dispose();
});

test('a validated late reply cannot republish after teardown', async () => {
    const f = fixture();
    const finishPrevious = f.hold();
    const view = f.follow();
    await turn();
    view.dispose();
    finishPrevious({ language: 'zh' });
    await turn();
    assert.deepEqual(f.values, ['en']);
});

test('every registered game locale crosses the popup bridge and a transient unknown keeps the last verified locale', async () => {
    const f = fixture();
    const view = f.follow();
    await turn();
    assert.equal(f.values.at(-1), 'zh');
    for (const { id } of localeRegistry.locales) {
        f.language.set(11, id);
        f.announce(11);
        await turn();
        assert.equal(f.values.at(-1), id);
    }
    f.language.set(11, 'es');
    f.announce(11);
    await turn();
    assert.equal(f.values.at(-1), 'es');
    const respond = f.hold();
    f.announce(11);
    await turn();
    respond({ language: 'it' });
    await turn();
    assert.equal(f.values.at(-1), 'es');
    view.dispose();
});

test('DevTools reads via its inspected tab on the worker regardless of browser focus', async () => {
    const f = fixture();
    const routed: object[] = [];
    f.api.runtime!.sendMessage = async message => {
        routed.push(message);
        return { language: f.language.get(11) };
    };
    f.switchWindow(2);
    const view = f.follow('/devtools-panel.html');
    await turn();
    assert.deepEqual(routed, [{ type: viewReadType, tabId: 11 }]);
    assert.deepEqual(f.values, ['en', 'zh']);
    assert.deepEqual(f.queries, []);
    f.language.set(11, 'en');
    f.onNavigated.emit('https://example.com/');
    await turn();
    assert.deepEqual(f.values, ['en', 'zh', 'en']);
    view.dispose();
});

test('DevTools follows a replaced inspected tab and cannot display its old locale reply', async () => {
    const f = fixture();
    const routed: number[] = [];
    let older!: (result: unknown) => void;
    f.api.runtime!.sendMessage = async message => {
        assert.ok('tabId' in message && typeof message.tabId === 'number');
        routed.push(message.tabId);
        if (message.tabId === 11) return new Promise(resolve => { older = resolve; });
        return { language: 'de' };
    };
    const view = f.follow('/devtools-panel.html');
    await turn();
    f.api.devtools!.inspectedWindow!.tabId = 22;
    older({ language: 'ja' });
    await turn();
    assert.deepEqual(routed, [11, 22]);
    assert.deepEqual(f.values, ['en', 'de']);
    view.dispose();
});

test('a detached log viewer follows its explicit verified language source on change', async () => {
    const f = fixture();
    const path = '/devtools-log-viewer.html';
    const routed: object[] = [];
    f.api.runtime!.sendMessage = async message => {
        routed.push(message);
        return readLanguageFromGameTab(f.api.tabs!, 11);
    };
    const duplicate = f.follow(path, '?sourceTab=11&sourceTab=22');
    await turn();
    assert.deepEqual(routed, []);
    duplicate.dispose();
    const viewer = f.follow(path, '?sourceTab=11');
    await turn();
    assert.deepEqual(f.reads, [11]);
    assert.deepEqual(routed, [{ type: viewerReadType, tabId: 11 }]);
    f.language.set(11, 'fr');
    f.announce(22);
    await turn();
    assert.deepEqual(f.reads, [11]);
    f.announce(11);
    await turn();
    assert.deepEqual(f.values, ['en', 'en', 'zh', 'fr']);
    f.tabs.delete(11);
    f.onRemoved.emit(11, { windowId: 1 });
    await turn();
    assert.equal(f.values.at(-1), 'en');
    viewer.dispose();
});

test('opening the log viewer without a source follows this window only', async () => {
    const f = fixture();
    const viewer = f.follow('/devtools-log-viewer.html');
    await turn();
    assert.deepEqual(f.reads, [11]);
    assert.deepEqual(f.values, ['en', 'zh']);
    f.announce(22);
    await turn();
    assert.deepEqual(f.reads, [11]);
    viewer.dispose();
});

test('worker reads only on the read-only DevTools route and denies navigation to other hosts', async () => {
    const f = fixture();
    let handler: ((message: unknown, sender: GameLanguageSender, reply: (value: unknown) => void) => unknown) | undefined;
    installGameLanguageWorker({
        ...(f.api.tabs ? { tabs: f.api.tabs } : {}),
        runtime: {
            id: 'ext', getURL: path => f.extension + '/' + path,
            onMessage: { addListener(listener) { handler = listener; } },
        },
    });
    assert.ok(handler);
    const sender = { id: 'ext', url: f.extension + '/devtools-panel.html' };
    const message = { type: viewReadType, tabId: 11 };
    const shouldNotReply = () => assert.fail('unrelated or foreign sender');
    assert.equal(handler(message, { ...sender, id: 'other' }, shouldNotReply), undefined);
    assert.equal(handler(message, { ...sender, url: f.extension + '/popup.html' }, shouldNotReply), undefined);
    assert.equal(handler({ type: 'centerResolve' }, sender, shouldNotReply), undefined);
    const viewer = { id: 'ext', url: f.extension + '/devtools-log-viewer.html?sourceTab=11' };
    const viewerRequest = { type: viewerReadType, tabId: 11 };
    assert.equal(handler({ ...viewerRequest, tabId: 22 }, viewer, shouldNotReply), undefined);
    assert.equal(handler(viewerRequest, { ...viewer, url: viewer.url + '&sourceTab=11' }, shouldNotReply), undefined);
    assert.equal(handler(viewerRequest, sender, shouldNotReply), undefined);
    const askViewer = () => new Promise(resolve => assert.equal(handler?.(viewerRequest, viewer, resolve), true));
    assert.deepEqual(await askViewer(), { language: 'zh' });
    const ask = () => new Promise(resolve => assert.equal(handler?.(message, sender, resolve), true));
    assert.deepEqual(await ask(), { language: 'zh' });
    for (const { id } of localeRegistry.locales) {
        f.language.set(11, id);
        assert.deepEqual(await ask(), { language: id });
    }
    const beforeNavigation = f.reads.length;
    f.tabs.set(11, { ...f.game(11, 1, true), url: 'https://cor3.gg.example.com/' });
    assert.equal(await ask(), null);
    assert.equal(await askViewer(), null);
    assert.equal(f.reads.length, beforeNavigation);
});

test('the direct game-frame read rejects an old response after a same-URL worker-side navigation', async () => {
    const f = fixture();
    const finishPrevious = f.hold();
    const pending = readLanguageFromGameTab(f.api.tabs!, 11);
    await turn();
    f.onUpdated.emit(11, { status: 'loading' }, { ...f.game(11, 1, true), status: 'loading' });
    finishPrevious({ language: 'zh' });
    assert.equal(await pending, undefined);
    assert.equal(f.onUpdated.size(), 0);
});

test('DevTools startup waits for game tab completion without reading the preceding document', async () => {
    const f = fixture();
    const loading = { ...f.game(11, 1, true), status: 'loading' };
    f.tabs.set(11, loading);
    const pending = readLanguageFromGameTab(f.api.tabs!, 11, { waitForCompletion: true });
    await turn();
    assert.deepEqual(f.reads, []);
    const complete = f.game(11, 1, true);
    f.tabs.set(11, complete);
    f.onUpdated.emit(11, { status: 'complete' }, complete);
    assert.deepEqual(await pending, { language: 'zh' });
    assert.deepEqual(f.reads, [11]);
    assert.equal(f.onUpdated.size(), 0);
});

test('a stalled tab metadata lookup cannot leak a read observer or send a late message', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const f = fixture();
    let resume!: (tab: ReturnType<typeof f.game>) => void;
    f.api.tabs!.get = () => new Promise(resolve => { resume = resolve; });
    const pending = readLanguageFromGameTab(f.api.tabs!, 11);
    t.mock.timers.tick(2000);
    assert.equal(await pending, undefined);
    assert.equal(f.onUpdated.size(), 0);
    resume(f.game(11, 1, true));
    await turn();
    assert.deepEqual(f.reads, []);
});

test('the deadline also covers final metadata validation after the content reply', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const f = fixture();
    const tab = f.game(11, 1, true);
    let validate!: (tab: ReturnType<typeof f.game>) => void;
    let lookups = 0;
    f.api.tabs!.get = async () => ++lookups === 1 ? tab : new Promise(resolve => { validate = resolve; });
    const pending = readLanguageFromGameTab(f.api.tabs!, 11);
    await turn();
    assert.deepEqual(f.reads, [11]);
    assert.equal(lookups, 2);
    t.mock.timers.tick(2000);
    assert.equal(await pending, undefined);
    assert.equal(f.onUpdated.size(), 0);
    validate(tab);
});
