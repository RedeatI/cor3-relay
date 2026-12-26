import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../extension/ui-language.js', import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
const receiver = () => {
    const listeners = new Set();
    return {
        addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn),
        emit: (...args) => { for (const fn of listeners) fn(...args); },
    };
};

function start(chrome, url, doc, extras = {}) {
    const ctx = vm.createContext({
        chrome, location: new URL(url), document: doc, URL, URLSearchParams, queueMicrotask,
        setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {}, ...extras,
    });
    vm.runInContext('window = globalThis; top = window;', ctx);
    vm.runInContext(source, ctx);
    return ctx.Cor3UiLanguage;
}

test('the shipped bundle sends only the current game language to an open popup and repaints after a change', async () => {
    const id = 'fixture';
    const getURL = path => 'chrome-extension://' + id + '/' + path;
    const gameTab = { id: 5, windowId: 1, active: true, status: 'complete', url: 'https://cor3.gg/' };
    const toView = receiver(), toGame = receiver();
    const header = {};
    let updateHeader;
    class Observer {
        constructor(fn) { updateHeader = fn; }
        observe() {}
        disconnect() {}
    }
    let title = '语言';
    const menu = {
        querySelector: () => ({ textContent: title }),
        querySelectorAll: () => [],
        parentElement: header,
    };
    const game = start({
        runtime: {
            id, getURL, onMessage: toGame,
            async sendMessage(message) {
                assert.deepEqual(Object.keys(message), ['type']);
                toView.emit(message, { id, tab: gameTab, frameId: 0, url: gameTab.url, documentLifecycle: 'active' });
            },
        },
    }, gameTab.url, { querySelector: () => menu, documentElement: header }, {
        MutationObserver: Observer, localStorage: { getItem: () => assert.fail('Defined header needs no cache') },
    });
    const htmlAttributes = new Map();
    const popup = start({
        runtime: { id, getURL, onMessage: toView },
        windows: { getCurrent: async () => ({ id: 1, type: 'normal' }) },
        tabs: {
            query: async filter => { assert.equal(filter.windowId, 1); return [gameTab]; },
            get: async tabId => { assert.equal(tabId, 5); return gameTab; },
            sendMessage: async (tabId, message, opts) => {
                assert.equal(tabId, 5);
                assert.equal(opts.frameId, 0);
                let response;
                toGame.emit(message, { id, tab: { id: 10, windowId: 1 }, url: getURL('popup.html?mode=sidepanel') },
                    value => { response = value; });
                assert.deepEqual(Object.keys(response), ['language']);
                return response;
            },
        },
    }, getURL('popup.html?mode=sidepanel'), {
        nodeType: 9, readyState: 'complete', childNodes: [],
        documentElement: {
            getAttribute: name => htmlAttributes.get(name),
            setAttribute: (name, value) => htmlAttributes.set(name, value),
            removeAttribute: name => htmlAttributes.delete(name),
        },
    });
    assert.equal(popup.get(), 'en');
    assert.equal(htmlAttributes.has('data-awaiting-locale'), true);
    await flush();
    assert.equal(game.get(), 'zh');
    assert.equal(popup.get(), 'zh');
    assert.equal(htmlAttributes.has('data-awaiting-locale'), false);
    assert.equal(htmlAttributes.get('lang'), 'zh-CN');

    for (const [nextTitle, expected] of [
        ['Язык', 'ru'], ['Sprache', 'de'], ['言語', 'ja'], ['Langue', 'fr'], ['Idioma', 'es'], ['Language', 'en'],
    ]) {
        title = nextTitle;
        updateHeader();
        await flush();
        assert.equal(game.get(), expected);
        assert.equal(popup.get(), expected);
        assert.equal(htmlAttributes.get('lang'), expected === 'zh' ? 'zh-CN' : expected);
    }

    const forbidden = () => assert.fail('Untrusted sender received the language');
    toGame.emit({ type: 'cor3-relay-game-language-read' }, { id: 'unrelated' }, forbidden);
    toGame.emit({ type: 'cor3-relay-game-language-read' }, { id, tab: gameTab, url: gameTab.url }, forbidden);
});
