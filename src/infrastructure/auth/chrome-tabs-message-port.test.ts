import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeTabResponse, type TabRequestEnvelope } from '../../contracts/tab.js';
import { ChromeTabsMessagePort } from './chrome-tabs-message-port.js';

function stubChrome(
    fixture: {
        readonly tabs?: readonly Partial<chrome.tabs.Tab>[];
        readonly reply?: (request: TabRequestEnvelope) => unknown;
        readonly queryError?: string;
    },
) {
    const runtime: { lastError?: { message: string } } = {};
    const query = vi.fn((_query: chrome.tabs.QueryInfo, reply: (tabs: readonly Partial<chrome.tabs.Tab>[]) => void) => {
        if (fixture.queryError) runtime.lastError = { message: fixture.queryError };
        reply(fixture.tabs ?? []);
        delete runtime.lastError;
    });
    const sendMessage = vi.fn((_tabId: number, request: TabRequestEnvelope, _options: chrome.tabs.MessageSendOptions, reply: (response: unknown) => void) => {
        reply(fixture.reply?.(request));
    });
    vi.stubGlobal('chrome', { runtime, tabs: { query, sendMessage } });
    return { query, sendMessage };
}

afterEach(() => vi.unstubAllGlobals());

describe('ChromeTabsMessagePort', () => {
    it('ignores a stale preferred tab outside the content script origins', async () => {
        stubChrome({ tabs: [
            { id: 1, url: 'https://svc-corie.cor3.gg/', active: true },
            { id: 2, url: 'http://cor3.gg/', active: true },
            { id: 3, url: 'https://os.cor3.gg/', active: true },
        ] });
        const port = new ChromeTabsMessagePort();
        port.setPreferredTabId(1);
        await expect(port.findCor3Tab()).resolves.toBe(3);
    });

    it('does not silently move a pending lookup to a replacement document owner', async () => {
        let respond!: (tabs: readonly Partial<chrome.tabs.Tab>[]) => void;
        const query = vi.fn((_query, reply: typeof respond) => { respond = reply; });
        vi.stubGlobal('chrome', { runtime: {}, tabs: { query } });
        const port = new ChromeTabsMessagePort();
        const tabs = [{ id: 1, url: 'https://cor3.gg/' }, { id: 2, url: 'https://os.cor3.gg/' }];
        port.setPreferredTabId(1);
        const pending = port.findCor3Tab();
        port.setPreferredTabId(2);
        respond(tabs);
        await expect(pending).resolves.toBeNull();
        const next = port.findCor3Tab();
        respond(tabs);
        await expect(next).resolves.toBe(2);
    });

    it('returns no page if the browser reports a search error', async () => {
        stubChrome({ tabs: [{ id: 1, url: 'https://cor3.gg/' }], queryError: 'Tabs unavailable' });
        await expect(new ChromeTabsMessagePort().findCor3Tab()).resolves.toBeNull();
    });

    it('unwraps only the response for the current request', async () => {
        const { sendMessage } = stubChrome({ reply: (request) => encodeTabResponse(request.requestId, { ok: true }) });
        await expect(new ChromeTabsMessagePort().send(3, { type: 'V2_GAME_READINESS' })).resolves.toEqual({ ok: true });
        expect(sendMessage).toHaveBeenCalledOnce();
        expect(sendMessage.mock.calls[0]?.[2]).toEqual({ frameId: 0 });
    });

    it.each([
        { ok: true, value: 'uncorrelated response' },
        encodeTabResponse('earlier-request', { ok: true }),
        undefined,
    ])('rejects a raw or stale response %j', async (reply) => {
        stubChrome({ reply: () => reply });
        await expect(new ChromeTabsMessagePort().send(3, { type: 'V2_GAME_READINESS' })).rejects.toThrow('Unmatched tab response');
    });
});
