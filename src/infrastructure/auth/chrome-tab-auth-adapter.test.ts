import { describe, expect, it } from 'vitest';
import { ChromeTabAuthAdapter } from './chrome-tab-auth-adapter.js';

describe('ChromeTabAuthAdapter', () => {
    it('reports no session when there is no cor3 tab', async () => {
        const adapter = new ChromeTabAuthAdapter({
            findCor3Tab: async () => null,
            send: async () => ({ authenticated: true, source: 'content' }),
        });
        expect(await adapter.status()).toEqual({ authenticated: false, source: 'none' });
    });

    it('reports a content session only when the content response says so', async () => {
        const adapter = new ChromeTabAuthAdapter({
            findCor3Tab: async () => 7,
            send: async () => ({ authenticated: true, source: 'content' }),
        });
        expect(await adapter.status()).toEqual({ authenticated: true, source: 'content' });
    });

    it('does not expose a token in status', async () => {
        const adapter = new ChromeTabAuthAdapter({
            findCor3Tab: async () => 7,
            send: async () => ({ authenticated: true, source: 'content', token: 'secret' }),
        });
        expect(JSON.stringify(await adapter.status())).not.toContain('secret');
    });
    it('keeps a retry on its original tab when the preferred one changes', async () => {
        let tab = 7;
        const sent: number[] = [];
        const adapter = new ChromeTabAuthAdapter({
            findCor3Tab: async () => tab,
            send: async (id) => {
                sent.push(id);
                if (sent.length === 1) {
                    tab = 8;
                    return { ok: false, error: { code: 'AUTH_EXPIRED', message: 'Expired fixture' } };
                }
                return { ok: true, value: id };
            },
        }, 0);
        await expect(adapter.execute({ operation: 'dailyOps', payload: null })).resolves.toEqual({ ok: true, value: 7 });
        expect(sent).toEqual([7, 7]);
    });
});
