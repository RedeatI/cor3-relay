import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeBridgeRequest, makeBridgeResponse, type BridgeEnvelope } from '../../contracts/bridge.js';
import { ok } from '../../kernel/result.js';
import { WindowBridgeTransport } from './window-transport.js';

const origin = 'https://fixture.example.test';
const request = makeBridgeRequest({ id: 'request', source: 'content', target: 'main-world', type: 'system.ping', payload: {} });
const response = makeBridgeResponse({ request, id: 'response', result: ok('fixture') });

function createWindow() {
    vi.useFakeTimers();
    const listeners = new Set<(event: MessageEvent) => void>();
    const fake = {
        location: { origin },
        setTimeout,
        clearTimeout,
        postMessage: vi.fn(),
        addEventListener: (_event: string, listener: (event: MessageEvent) => void) => listeners.add(listener),
        removeEventListener: (_event: string, listener: (event: MessageEvent) => void) => listeners.delete(listener),
    };
    vi.stubGlobal('window', fake);
    const deliver = (data: unknown) => {
        for (const listener of [...listeners]) listener({ source: fake, origin, data } as unknown as MessageEvent);
    };
    return { fake, listeners, deliver };
}

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('WindowBridgeTransport', () => {
    it('accepts a matching reply after an unrelated one and clears its timer and listener', async () => {
        const { fake, listeners, deliver } = createWindow();
        const client = new WindowBridgeTransport('main-world', 'fixture-client');
        const pending = client.send(request);
        expect(fake.postMessage).toHaveBeenCalledWith({ ...request, bridgeToken: 'fixture-client' }, origin);
        const reply = { ...response, bridgeToken: 'fixture-client' };
        deliver({ ...reply, type: 'settings.get' });
        expect(listeners.size).toBe(1);
        deliver(reply);
        await expect(pending).resolves.toEqual(reply);
        expect(listeners.size).toBe(0);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('cleans up immediately when local message delivery throws', async () => {
        const { fake, listeners } = createWindow();
        fake.postMessage.mockImplementationOnce(() => { throw new Error('delivery failed'); });
        await expect(new WindowBridgeTransport('main-world').send(request)).rejects.toThrow('delivery failed');
        expect(listeners.size).toBe(0);
        expect(vi.getTimerCount()).toBe(0);
    });

    it.each(['reopened', 'closed'])('drops a pending result after the receiving session is %s', async (change) => {
        const { fake, listeners, deliver } = createWindow();
        let complete!: (reply: BridgeEnvelope) => void;
        const delayed = new Promise<BridgeEnvelope>(resolve => { complete = resolve; });
        const server = new WindowBridgeTransport('main-world');
        const stop = server.start(() => delayed);
        deliver({ type: 'V2_BRIDGE_HELLO', bridgeToken: 'first' });
        deliver({ ...request, bridgeToken: 'first' });
        if (change === 'reopened') deliver({ type: 'V2_BRIDGE_HELLO', bridgeToken: 'second' });
        else stop();
        complete(response);
        await delayed;
        expect(fake.postMessage).not.toHaveBeenCalled();
        stop();
        expect(listeners.size).toBe(0);
    });
});
