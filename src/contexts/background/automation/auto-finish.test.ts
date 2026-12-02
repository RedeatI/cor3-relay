import { expect, it, vi } from 'vitest';
import { NetworkOperationQueue } from '../../../application/network/operation-queue.js';
import { settingsV1Schema } from '../../../contracts/storage.js';
import type { JobOffer } from '../../../domains/jobs/model.js';
import { AutoFinishCoordinator } from './auto-finish.js';
import type { AutoFinishDeps } from './auto-finish-types.js';

it('keeps the completed report inside the successful queue result', async () => {
    const coordinator = new AutoFinishCoordinator({
        settings: { get: async () => settingsV1Schema.parse({ helperMode: false }) },
        networkOps: new NetworkOperationQueue(),
    } as unknown as AutoFinishDeps);
    const report = { jobs: 0, done: 0, failed: 0, stopped: false, markets: [], failures: [] };
    vi.spyOn(coordinator, 'run').mockResolvedValue(report);

    await expect(coordinator.runExclusive('test')).resolves.toEqual({ ok: true, value: report });
});

it('clears the running state when initial alarm removal fails', async () => {
    const coordinator = new AutoFinishCoordinator({
        scheduler: { clear: async () => { throw Error('alarm unavailable'); } },
        runLogs: { add: vi.fn() },
        events: { publish: vi.fn() },
        clock: { now: () => 5_000 },
    } as unknown as AutoFinishDeps);

    await expect(coordinator.run('test')).rejects.toThrow('alarm unavailable');
    expect(coordinator.isRunning()).toBe(false);
    expect(coordinator.progressValue()).toBeNull();
});

it('writes stopped jobs as skipped in the terminal report', async () => {
    const store = { get: async () => ({ completedResets: {}, completedJobs: {} }), set: vi.fn(async () => undefined) };
    const coordinator = new AutoFinishCoordinator({
        settings: { get: async () => settingsV1Schema.parse({ helperMode: false }) },
        scheduler: { clear: async () => undefined },
        runLogs: { add: vi.fn() },
        logger: { info: vi.fn() },
        events: { publish: vi.fn() },
        clock: { now: () => 5_000 },
        snapshots: { get: async () => ({ ok: false }) },
        queue: { run: async () => ({ done: [], failed: [], stopped: true }) },
        locks: {
            isLocked: () => false,
            isRetryExhausted: () => false,
            lockUntil: () => undefined,
            reconcileResets: vi.fn(),
            clearAttempts: vi.fn(),
            pruneExpiredLocks: vi.fn(),
            persist: vi.fn(async () => undefined),
        },
        history: { record: vi.fn(async () => undefined) },
        store,
    } as unknown as AutoFinishDeps);
    const job: JobOffer = {
        id: 'wait', name: 'Waiting task', type: 'Data Upload', marketId: 'core',
        marketKey: 'home', serverId: 'fixture', serverName: 'Fixture', rewardCredits: 0,
        rewardReputation: 0, deposit: 0, alreadyTaken: false, canComplete: false,
    };

    const report = await coordinator.run('test', true, {
        jobs: [job],
        markets: [{ marketKey: 'home', label: 'CORE', ok: true, skipped: 0 }],
    });

    expect(report).toMatchObject({ stopped: true, markets: [{ pending: 0, jobs: [{ status: 'skipped' }] }] });
    expect(store.set).toHaveBeenCalledWith(expect.objectContaining({
        last: expect.objectContaining({ markets: [{ marketKey: 'home', label: 'CORE', ok: true, jobTotal: 1,
            success: 0, failed: 0, pending: 0, skipped: 1, retry: 0, expired: 0,
            jobs: [expect.objectContaining({ status: 'skipped' })],
        }] }),
    }));
});
