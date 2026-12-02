import { expect, it, vi } from 'vitest';
import { JobQueueCoordinator, type JobQueueDeps } from './job-queue.js';

it('clears the cancellation and stale progress after a preparation exception', async () => {
    let rejectSnapshot!: (error: Error) => void;
    const snapshot = new Promise<never>((_resolve, reject) => { rejectSnapshot = reject; });
    const queue = new JobQueueCoordinator({
        clock: { now: () => 5_000 },
        runLogs: { add: vi.fn() },
        snapshots: { get: () => snapshot },
    } as unknown as JobQueueDeps);
    const result = queue.run({ runId: 'batch', owner: 'test', jobs: [] });

    queue.cancel('batch');
    expect(queue.hasPendingCancellation()).toBe(true);
    await expect(queue.run({ runId: 'batch', owner: 'test', jobs: [] })).resolves.toMatchObject({
        ok: false,
        error: { code: 'JOB_QUEUE_BUSY' },
    });
    rejectSnapshot(new Error('snapshot unavailable'));
    await expect(result).rejects.toThrow('snapshot unavailable');

    expect(queue.hasPendingCancellation()).toBe(false);
    expect(queue.progress('batch')).toMatchObject({ status: 'error', error: 'snapshot unavailable' });
    expect(queue.runningCount()).toBe(0);
});
