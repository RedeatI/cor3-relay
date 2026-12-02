import { describe, expect, it, vi } from 'vitest';
import { makeBridgeRequest } from '../../../contracts/bridge.js';
import { settingsV1Schema, type SettingsPatch } from '../../../contracts/storage.js';
import { BridgeServer } from '../../../infrastructure/bridge/bridge-server.js';
import { CapturingLogger } from '../../../infrastructure/logging/logger.js';
import { SettingsRepository } from '../../../infrastructure/storage/settings-repository.js';
import { MemoryStorageArea } from '../../../infrastructure/storage/storage-area.js';
import type { AutomationRuntime } from '../composition/automation.js';
import type { CoreRuntime } from '../composition/core.js';
import { registerSettingsHandlers } from './settings.js';

async function fixture(initial: SettingsPatch) {
    const logger = new CapturingLogger();
    const settings = new SettingsRepository(new MemoryStorageArea());
    await settings.update(initial);
    const server = new BridgeServer('background', logger);
    const create = vi.fn();
    const clear = vi.fn(async () => undefined);
    const automation = {
        scheduler: { create, clear },
        autoJobs: { scheduleNextRefresh: vi.fn(), cancel: vi.fn() },
        expedition: { cancelRun: vi.fn() },
        autoFinish: { requestCancel: vi.fn() },
    } as unknown as AutomationRuntime;
    const core = { logger, settings, syncAutoSolvers: vi.fn(), appVersion: () => 'fixture' } as unknown as CoreRuntime;
    registerSettingsHandlers(server, { core, automation });
    let id = 0;
    const request = (type: string, payload: unknown) => server.handle(makeBridgeRequest({
        id: String(++id), source: 'popup', target: 'background', type, payload,
    }));
    return { settings, create, clear, request, update: (patch: SettingsPatch) => request('settings.update', patch) };
}

describe('settings updates for Helper Mode', () => {
    it('keeps the automation lock even if a stale UI toggle arrives concurrently', async () => {
        const { settings, create, update } = await fixture({ helperMode: false, helperModeConsent: true, autoJobsEnabled: true });
        await Promise.all([update({ helperMode: true }), update({ autoJobsEnabled: true })]);
        expect(await settings.get()).toMatchObject({ helperMode: true, autoJobsEnabled: false, helperModeSaved: { autoJobsEnabled: true } });
        expect(create).not.toHaveBeenCalled();
    });

    it('checks existing consent in the background before unlocking', async () => {
        const { settings, update } = await fixture({ helperMode: true, helperModeConsent: false });
        await expect(update({ helperMode: false })).resolves.toMatchObject({
            payload: { ok: false, error: { code: 'HELPER_MODE_CONSENT_REQUIRED' } },
        });
        expect((await settings.get()).helperMode).toBe(true);
        await expect(update({ helperMode: false, helperModeConsent: true })).resolves.toMatchObject({
            payload: { ok: true, value: { helperMode: false, helperModeConsent: true } },
        });
    });

    it('keeps a local lock and never inherits consent from a settings backup', async () => {
        const { settings, create, request, update } = await fixture({ helperMode: true, helperModeConsent: false });
        await expect(request('settings.import', { payload: {
            format: 'cor3-helper-v2-settings',
            version: 'fixture',
            exportedAt: 1,
            settings: settingsV1Schema.parse({
                helperMode: false, helperModeConsent: true, autoDroneEnabled: true,
                autoDismissFailedJobsEnabled: true, disableBackground: true,
            }),
        } })).resolves.toMatchObject({ payload: { ok: true } });
        expect(await settings.get()).toMatchObject({
            helperMode: true, helperModeConsent: false, autoDroneEnabled: false,
            autoDismissFailedJobsEnabled: false, disableBackground: true,
        });
        expect(create).not.toHaveBeenCalled();
        await expect(update({ helperMode: false })).resolves.toMatchObject({
            payload: { ok: false, error: { code: 'HELPER_MODE_CONSENT_REQUIRED' } },
        });
    });

    it('resets the saved automation preferences too', async () => {
        const { settings, request, update } = await fixture({
            helperMode: false, helperModeConsent: true, autoDroneEnabled: true,
        });
        await expect(request('settings.reset', {})).resolves.toMatchObject({ payload: { ok: true } });
        expect(await settings.get()).toMatchObject({ helperMode: true, helperModeConsent: false, helperModeSaved: null });
        await update({ helperMode: false, helperModeConsent: true });
        expect((await settings.get()).autoDroneEnabled).toBe(false);
    });
});
