import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeTabRequest } from '../../contracts/tab.js';
import type { AutomationRuntime } from './composition/automation.js';
import type { CoreRuntime } from './composition/core.js';
import { registerMessaging } from './messaging.js';

vi.mock('./composition/core.js', () => ({ VERSION: 'fixture' }));

afterEach(() => vi.unstubAllGlobals());

function fixture() {
    const addListener = vi.fn<(listener: (message: unknown, sender: chrome.runtime.MessageSender) => boolean) => void>();
    vi.stubGlobal('chrome', { runtime: { id: 'test-extension', onMessage: { addListener }, onInstalled: { addListener: vi.fn() } }, tabs: {} });
    const info = vi.fn();
    registerMessaging({ logger: { info } } as unknown as CoreRuntime, {} as AutomationRuntime);
    const receive = addListener.mock.calls[0]?.[0];
    if (!receive) throw new Error('Notice listener is missing');
    return { receive, info };
}

describe('background content notices', () => {
    const fromPage: chrome.runtime.MessageSender = {
        id: 'test-extension',
        frameId: 0,
        documentLifecycle: 'active',
        tab: { id: 1 } as chrome.tabs.Tab,
        url: 'https://cor3.gg/',
    };
    const notice = encodeTabRequest({ type: 'V2_WS_NOTICE', level: 'info', message: 'Background fixture' });

    it.each([
        { id: 'foreign-extension' },
        { frameId: 2 },
        { documentLifecycle: 'cached' },
        { url: 'http://cor3.gg/' },
        { url: 'https://svc-corie.cor3.gg/' },
        { tab: undefined },
    ])('drops a notice outside the active content context %j', (mismatch) => {
        const { receive, info } = fixture();
        expect(receive(notice, { ...fromPage, ...mismatch } as chrome.runtime.MessageSender)).toBe(false);
        expect(info).not.toHaveBeenCalled();
    });

    it('accepts a notice from the game content context', () => {
        const { receive, info } = fixture();
        expect(receive(notice, fromPage)).toBe(false);
        expect(info).toHaveBeenCalledWith('ws', 'Background fixture', undefined);
    });
});
