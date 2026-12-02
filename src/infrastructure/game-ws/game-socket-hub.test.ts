import { afterEach, describe, expect, it, vi } from 'vitest';
import { collectDecisionObjects, collectExpeditionObjects, GameSocketHub, isMinigameSocketUrl, looksLikeExpeditionData, looksLikeSpecialistState, parseOutgoingMarketRequest, pickActiveSocket } from './game-socket-hub.js';

function hookFixture() {
    class Socket extends EventTarget {
        static readonly OPEN = 1;
        static readonly CLOSED = 3;
        readonly readyState = 0;
        readonly url: string;
        send = vi.fn();

        constructor(url: string) {
            super();
            this.url = url;
        }
    }
    class Xhr {
        open() {}
        setRequestHeader() {}
    }
    const browser = {
        WebSocket: Socket,
        location: { href: 'https://cor3.gg/' },
        fetch: vi.fn(async (..._args: unknown[]) => new Response('{}')),
        postMessage: vi.fn(),
        setTimeout: globalThis.setTimeout,
    };
    vi.stubGlobal('window', browser);
    vi.stubGlobal('XMLHttpRequest', Xhr);
    const hub = new GameSocketHub();
    hub.install();
    return { hub, browser, Xhr };
}

describe('game authentication capture scope', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('redacts the complete JSON credential value, including escaped characters', async () => {
        const { hub, browser } = hookFixture();
        const socket = new browser.WebSocket('wss://cor3.gg/socket.io/');
        const frame = '42' + JSON.stringify(['fixture', { data: { token: 'fixture"secret-tail', note: 'ordinary' } }]);
        socket.dispatchEvent(new MessageEvent('message', { data: frame }));
        await Promise.resolve();
        expect(hub.wsLogs()[0]?.text).toBe('42["fixture",{"data":{"token":"[REDACTED]","note":"ordinary"}}]');
    });

    it('ignores fetch headers outside the game origins', async () => {
        const { hub, browser } = hookFixture();
        await browser.fetch('https://telemetry.example/endpoint', { headers: { Authorization: 'Bearer fixture' } });
        expect(hub.authStatus().authenticated).toBe(false);
    });

    it('reads headers from a Request at a game origin', async () => {
        const { hub, browser } = hookFixture();
        const request = new Request('https://svc-corie.cor3.gg/api/read', { headers: { Authorization: 'Bearer fixture' } });
        await browser.fetch(request);
        expect(hub.authStatus().authenticated).toBe(true);
    });

    it('accepts relative game URLs and ignores lookalike XHR addresses', () => {
        const { hub, Xhr } = hookFixture();
        const request = new Xhr() as unknown as XMLHttpRequest;
        request.open('GET', 'https://cor3.gg.example/read');
        request.setRequestHeader('Authorization', 'Bearer fixture');
        expect(hub.authStatus().authenticated).toBe(false);
        request.open('GET', '/api/read');
        request.setRequestHeader('Authorization', 'Bearer fixture');
        expect(hub.authStatus().authenticated).toBe(true);
    });

    it('keeps non-game WebSockets outside hook observation', () => {
        const { browser } = hookFixture();
        const socket = new browser.WebSocket('wss://telemetry.example/cor3');
        socket.send('fixture');
        expect(socket.send).toHaveBeenCalledOnce();
    });
});

describe('room read lifecycle', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it.each(['getMail', 'getStash'] as const)('shares one %s read during reconnection and releases it on failure', async (action) => {
        vi.useFakeTimers();
        const { hub, browser } = hookFixture();
        await browser.fetch('/api/read', { headers: { Authorization: 'Bearer fixture' } });

        const first = hub[action]();
        const second = hub[action]();
        expect(second).toBe(first);
        await vi.advanceTimersByTimeAsync(500);
        await expect(first).resolves.toMatchObject({ ok: false, error: { code: 'GAME_NO_SOCKET' } });

        const later = hub[action]();
        expect(later).not.toBe(first);
        await vi.advanceTimersByTimeAsync(500);
        await expect(later).resolves.toMatchObject({ ok: false, error: { code: 'GAME_NO_SOCKET' } });
    });
});

describe('isMinigameSocketUrl', () => {
    it('excludes minigame sockets from active selection', () => {
        expect(isMinigameSocketUrl('wss://cor3.gg/ice-wall-break')).toBe(true);
        expect(isMinigameSocketUrl('wss://cor3.gg/minigame/socket')).toBe(true);
        expect(isMinigameSocketUrl('wss://cor3.gg/socket.io/?EIO=4')).toBe(false);
    });
});

describe('pickActiveSocket', () => {
    const socket = (url: string, minigame: boolean, lastActivityAt: number, readyState = 1) => ({
        url,
        minigame,
        lastActivityAt,
        readyState,
    });

    it('ignores minigame sockets even when they are the newest', () => {
        const selected = pickActiveSocket([
            socket('wss://cor3.gg/socket.io/', false, 100),
            socket('wss://cor3.gg/ice-wall-break', true, 900),
        ]);
        expect(selected?.url).toBe('wss://cor3.gg/socket.io/');
    });

    it('falls back to the game socket after the minigame socket closes', () => {
        const selected = pickActiveSocket([socket('wss://cor3.gg/socket.io/', false, 100)]);
        expect(selected?.url).toBe('wss://cor3.gg/socket.io/');
    });

    it('picks the most recently active open game socket', () => {
        const selected = pickActiveSocket([
            socket('wss://cor3.gg/a', false, 100),
            socket('wss://cor3.gg/b', false, 500),
            socket('wss://cor3.gg/c', false, 900, 3),
        ]);
        expect(selected?.url).toBe('wss://cor3.gg/b');
    });

    it('returns null when only minigame or closed sockets exist', () => {
        expect(pickActiveSocket([
            socket('wss://cor3.gg/ice-wall-break', true, 900),
            socket('wss://cor3.gg/socket.io/', false, 100, 3),
        ])).toBeNull();
    });
});

describe('looksLikeExpeditionData', () => {
    it('accepts active expedition payloads', () => {
        expect(looksLikeExpeditionData([])).toBe(true);
        expect(looksLikeExpeditionData({ expeditions: [] })).toBe(true);
        expect(looksLikeExpeditionData({ active: [] })).toBe(true);
        expect(looksLikeExpeditionData([{ id: 'exp-1', status: 'IN_PROGRESS', locationName: 'Skylift Remains' }])).toBe(true);
        expect(looksLikeExpeditionData({ id: 'exp-1', status: 'IN_PROGRESS', locationName: 'Skylift Remains' })).toBe(true);
    });

    it('rejects mercenary and decision payloads', () => {
        expect(looksLikeExpeditionData([{ id: 'merc-1', status: 'AVAILABLE', price: 100 }])).toBe(false);
        expect(looksLikeExpeditionData({ decisions: [{ id: 'msg-1' }] })).toBe(false);
        expect(looksLikeExpeditionData(null)).toBe(false);
    });
});


describe('looksLikeSpecialistState', () => {
    it('accepts specialist state pushes with empty or null lists', () => {
        expect(looksLikeSpecialistState({ specialists: [] })).toBe(true);
        expect(looksLikeSpecialistState({ specialists: null })).toBe(true);
        expect(looksLikeSpecialistState({ specialists: [{ id: 'engineer-1' }] })).toBe(true);
    });

    it('rejects unrelated payloads', () => {
        expect(looksLikeSpecialistState(null)).toBe(false);
        expect(looksLikeSpecialistState({ data: { specialists: [] } })).toBe(false);
    });
});

describe('expedition event extraction', () => {
    it('captures expedition objects that carry decision messages', () => {
        const expeditions = collectExpeditionObjects({
            expeditions: [{
                id: 'exp-1',
                status: 'IN_PROGRESS',
                locationName: 'Skylift Remains',
                messages: [{ id: 'msg-1', options: [{ id: 'opt-1' }] }],
            }],
        });
        expect(expeditions).toHaveLength(1);
        expect(expeditions[0]?.id).toBe('exp-1');
    });

    it('captures explicit decision arrays from event payloads', () => {
        expect(collectDecisionObjects({ decisions: [{ id: 'msg-1' }] })).toHaveLength(1);
    });

    it('captures a single decision object or a nested event decision', () => {
        expect(collectDecisionObjects({ id: 'msg-1', expeditionId: 'exp-1', options: [{ id: 'a' }] })).toHaveLength(1);
        expect(collectDecisionObjects({
            expeditionId: 'exp-1',
            messageId: 'msg-2',
            event: { id: 'event-2', options: [{ id: 'b' }] },
        })).toHaveLength(1);
    });
});

describe('parseOutgoingMarketRequest', () => {
    it('captures manual market refresh frames', () => {
        expect(parseOutgoingMarketRequest('42' + JSON.stringify([
            'event',
            { event: { name: 'market', action: 'get.jobs' }, data: { marketId: 'usol-market' } },
        ]))).toEqual({ action: 'get.jobs', marketId: 'usol-market' });
    });

    it('ignores other events and malformed frames', () => {
        expect(parseOutgoingMarketRequest('42' + JSON.stringify([
            'event',
            { event: { name: 'market', action: 'take.job' }, data: { marketId: 'usol-market' } },
        ]))).toBeNull();
        expect(parseOutgoingMarketRequest('42not-json')).toBeNull();
        expect(parseOutgoingMarketRequest('40{"token":"x"}')).toBeNull();
    });
});
