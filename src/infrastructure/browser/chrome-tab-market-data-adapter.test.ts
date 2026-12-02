import { describe, expect, it } from 'vitest';
import { ChromeTabMarketDataAdapter } from './chrome-tab-market-data-adapter.js';

describe('ChromeTabMarketDataAdapter', () => {
    it('validates and returns market data', async () => {
        const adapter = new ChromeTabMarketDataAdapter({
            findCor3Tab: async () => 1,
            send: async () => ({ ok: true, value: { options: { a: 1 }, lots: [], jobs: [] } }),
        });
        expect(await adapter.fetchMarket('m1')).toEqual({
            ok: true,
            value: { options: { a: 1 }, lots: [], jobs: [] },
        });
    });

    it('rejects malformed market data', async () => {
        const adapter = new ChromeTabMarketDataAdapter({
            findCor3Tab: async () => 1,
            send: async () => ({ ok: true, value: { lots: [] } }),
        });
        expect((await adapter.fetchMarket('m1')).ok).toBe(false);
    });
    it('shares reads by both tab and market', async () => {
        let tab = 1;
        let finishRead!: (value: unknown) => void;
        const held = new Promise<unknown>((resolve) => { finishRead = resolve; });
        const sent: number[] = [];
        const result = (id: number) => ({ ok: true, value: { options: { credits: id }, lots: [], jobs: [] } });
        const adapter = new ChromeTabMarketDataAdapter({
            findCor3Tab: async () => tab,
            send: async (id) => {
                sent.push(id);
                return id === 1 ? held : result(id);
            },
        });
        const first = adapter.fetchMarket('market');
        const same = adapter.fetchMarket('market');
        await Promise.resolve();
        tab = 2;
        const separate = adapter.fetchMarket('market');
        await Promise.resolve();
        finishRead(result(1));
        await expect(same).resolves.toEqual(result(1));
        await expect(first).resolves.toEqual(result(1));
        await expect(separate).resolves.toEqual(result(2));
        expect(sent).toEqual([1, 2]);
    });
});
