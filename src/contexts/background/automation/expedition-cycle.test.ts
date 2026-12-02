import { expect, it, vi } from 'vitest';
import { settingsV1Schema } from '../../../contracts/storage.js';
import { ExpeditionCycle } from './expedition-cycle.js';
import type { AutoExpeditionDeps, ExpeditionRunState } from './expedition-types.js';

it('allows a subsequent expedition check after a storage lease failure', async () => {
    const state: ExpeditionRunState = {
        running: false,
        last: null,
        preparation: null,
        preparationCancelled: false,
        lastViewAt: 0,
    };
    const lease = {
        acquireLease: vi.fn(async () => true).mockRejectedValueOnce(new Error('storage unavailable')),
        releaseLease: vi.fn(async () => undefined),
    };
    const get = vi.fn(async () => settingsV1Schema.parse({ autoExpeditionEnabled: false }));
    const cycle = new ExpeditionCycle({ state: lease, settings: { get } } as unknown as AutoExpeditionDeps, state);

    await expect(cycle.run()).rejects.toThrow('storage unavailable');
    expect(state.running).toBe(false);
    expect(lease.releaseLease).not.toHaveBeenCalled();
    await cycle.run();
    expect(get).toHaveBeenCalledOnce();
    expect(lease.releaseLease).toHaveBeenCalledOnce();
});
