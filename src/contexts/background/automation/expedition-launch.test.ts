import { afterEach, expect, it, vi } from 'vitest';
import { settingsV1Schema } from '../../../contracts/storage.js';
import { jobMarketByKey } from '../../../domains/jobs/markets.js';
import { ok } from '../../../kernel/result.js';
import { launchExpedition, type ExpeditionLaunchContext } from './expedition-launch.js';
import type { ExpeditionRunState } from './expedition-types.js';

afterEach(() => vi.useRealTimers());

it('honors disable while expedition configuration is in progress', async () => {
    vi.useFakeTimers();
    const state: ExpeditionRunState = {
        running: true, last: null, preparation: null, preparationCancelled: false, lastViewAt: 0,
    };
    const current = settingsV1Schema.parse({ helperMode: false, autoExpeditionEnabled: true });
    let enabled = true;
    let finishConfiguration!: (value: ReturnType<typeof ok<unknown>>) => void;
    const configuration = new Promise<ReturnType<typeof ok<unknown>>>((resolve) => { finishConfiguration = resolve; });
    const configure = vi.fn(() => configuration);
    const launch = vi.fn(async () => ok(undefined));
    const run = launchExpedition({
        state,
        current,
        home: jobMarketByKey('home'),
        decisions: 0,
        paid: 0,
        selected: { marketKey: 'core', mercenary: { id: 'mercenary', name: 'Fixture' }, totalCost: 40, riskScore: 0 },
        deps: {
            clock: { now: () => Date.now() },
            routing: { routeToServer: async () => ok(undefined) },
            state: { set: vi.fn(async () => undefined) },
            logger: { info: vi.fn() },
            events: { publish: vi.fn() },
            scheduler: { create: vi.fn() },
            service: { overview: async () => ok({ active: [], archived: [], decisions: [] }), configure, launch },
            settings: { get: async () => ({ ...current, autoExpeditionEnabled: enabled }) },
        },
    } as unknown as ExpeditionLaunchContext);

    await vi.advanceTimersByTimeAsync(31_000);
    expect(configure).toHaveBeenCalledOnce();
    enabled = false;
    state.preparationCancelled = true;
    finishConfiguration(ok({}));
    await vi.advanceTimersByTimeAsync(1_000);
    await run;

    expect(launch).not.toHaveBeenCalled();
    expect(state.last).toMatchObject({ launched: false, error: expect.stringContaining('disabled') });
});
