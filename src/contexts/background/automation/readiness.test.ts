import { expect, it, vi } from 'vitest';
import type { GameReadiness } from '../../../application/game/readiness.js';
import { ReadinessRegistry } from './readiness.js';

it('ignores a readiness reply for an already removed tab', async () => {
    let reply!: (snapshot: { tabId: number; readiness: GameReadiness }) => void;
    const pending = new Promise<{ tabId: number; readiness: GameReadiness }>((resolve) => { reply = resolve; });
    const setPreferredTabId = vi.fn();
    const registry = new ReadinessRegistry({
        adapter: { read: () => pending },
        tabs: { setPreferredTabId, getPreferredTabId: () => null },
        settings: { get: async () => ({}) as never, update: vi.fn() },
        events: { publish: vi.fn() },
        autoJobs: { allMarketsCompletedForCurrentReset: () => false, ensureInfo: vi.fn(), scheduleNextRefresh: vi.fn() },
        syncAutoSolvers: vi.fn(),
    });
    const refresh = registry.refreshFromTab();
    registry.removeTab(7);
    reply({ tabId: 7, readiness: { ready: true, readyAt: 4 } as GameReadiness });
    await refresh;
    expect(registry.summary()).toEqual([]);
    expect(setPreferredTabId).not.toHaveBeenCalled();
});
