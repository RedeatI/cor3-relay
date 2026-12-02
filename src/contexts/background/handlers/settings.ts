import { z } from 'zod';
import { settingsPatchSchema, settingsV1Schema, type SettingsPatch, type SettingsV1 } from '../../../contracts/storage.js';
import { ok, type Result } from '../../../kernel/result.js';
import type { CoreRuntime } from '../composition/core.js';
import type { AutomationRuntime } from '../composition/automation.js';
import { AUTO_DRONE_ALARM, AUTO_DRONE_RETRY_ALARM, AUTO_EXPEDITION_ALARM, AUTO_EXPEDITION_RETRY_ALARM, AUTO_MAIL_ALARM, AUTO_REFRESH_ALARM } from '../automation/alarm-ids.js';
import { hasEnabledAutomation } from '../automation/enabled.js';
import { alarmRoutes } from '../alarms.js';

export interface SettingsHandlerDeps {
    readonly core: CoreRuntime;
    readonly automation: AutomationRuntime;
}

const LOCKED_SWITCHES = [
    'autoJobsEnabled',
    'autoFinishEnabled',
    'autoDismissFailedJobsEnabled',
    'autoDroneEnabled',
    'autoExpeditionEnabled',
    'dailyHackEnabled',
    'mailAutoClaimEnabled',
    'autoDecryptEnabled',
    'autoIceWallEnabled',
    'autoSimpleDecryptEnabled',
] as const;

const settingsExportSchema = z.object({
    format: z.literal('cor3-helper-v2-settings'),
    version: z.string(),
    exportedAt: z.number().int().nonnegative(),
    settings: settingsV1Schema,
}).strict();

type SettingsSource = 'update' | 'import' | 'reset';

async function applySettingsPatch(
    deps: SettingsHandlerDeps,
    requested: SettingsPatch,
    source: SettingsSource,
): Promise<Result<SettingsV1, { readonly code: string; readonly message: string }>> {
    const { core, automation } = deps;
    const current = await core.settings.get();
    // An export can carry automation settings, but it cannot authorize unlocking this profile.
    const patch = source === 'import' ? {
        ...requested,
        helperMode: current.helperMode || requested.helperMode === true,
        helperModeConsent: current.helperModeConsent,
        helperModeSaved: current.helperModeSaved,
    } : requested;
    if (current.helperMode && patch.helperMode === false && (patch.helperModeConsent ?? current.helperModeConsent) !== true) {
        return {
            ok: false,
            error: { code: 'HELPER_MODE_CONSENT_REQUIRED', message: 'Confirm disabling Helper Mode in Settings first' },
        };
    }
    let effective: SettingsPatch = patch;
    // Helper Mode is a hard lock: turning it on disables every automation in
    // the same write so the alarms and settings can never disagree. Keep a
    // snapshot of the user's automation switches so turning Helper Mode off
    // restores the previous setup, like v1.
    if (source !== 'reset' && patch.helperMode === true && !current.helperMode) {
        effective = {
            ...effective,
            helperModeSaved: {
                autoJobsEnabled: current.autoJobsEnabled,
                autoFinishEnabled: current.autoFinishEnabled,
                autoDismissFailedJobsEnabled: current.autoDismissFailedJobsEnabled,
                autoDecryptEnabled: current.autoDecryptEnabled,
                autoIceWallEnabled: current.autoIceWallEnabled,
                autoSimpleDecryptEnabled: current.autoSimpleDecryptEnabled,
                autoDroneEnabled: current.autoDroneEnabled,
                autoExpeditionEnabled: current.autoExpeditionEnabled,
                mailAutoClaimEnabled: current.mailAutoClaimEnabled,
                dailyHackEnabled: current.dailyHackEnabled,
            },
        };
    }
    if (patch.helperMode ?? current.helperMode) {
        for (const key of LOCKED_SWITCHES) {
            if (patch.helperMode === true || patch[key] !== undefined || current[key]) effective = { ...effective, [key]: false };
        }
    }
    if (patch.helperMode === false
        && current.helperMode
        && (patch.helperModeConsent ?? current.helperModeConsent) === true
        && patch.helperModeSaved === undefined
        && current.helperModeSaved) {
        effective = {
            ...current.helperModeSaved,
            ...effective,
            helperMode: false,
            helperModeSaved: null,
        };
        const mercAutoSelect = effective.mercAutoSelectEnabled ?? current.mercAutoSelectEnabled;
        if (effective.autoExpeditionEnabled === true && !mercAutoSelect) {
            effective = { ...effective, autoExpeditionEnabled: false };
        }
    }
    // Auto Expedition cannot run without its mercenary selector.
    if (patch.mercAutoSelectEnabled === false && current.autoExpeditionEnabled) {
        effective = { ...effective, autoExpeditionEnabled: false };
    }
    const mercAutoSelect = effective.mercAutoSelectEnabled ?? current.mercAutoSelectEnabled;
    const autoExpeditionEnabled = effective.autoExpeditionEnabled ?? current.autoExpeditionEnabled;
    if (autoExpeditionEnabled && !mercAutoSelect) {
        return {
            ok: false,
            error: {
                code: 'MERC_AUTO_SELECT_REQUIRED',
                message: 'Enable automatic mercenary selection before starting Auto Expedition',
            },
        };
    }
    const maxPrice = effective.mercMaxPrice !== undefined ? effective.mercMaxPrice : current.mercMaxPrice;
    const maxPriceEnabled = effective.mercMaxPriceEnabled ?? current.mercMaxPriceEnabled;
    if (maxPriceEnabled && maxPrice === null) {
        return {
            ok: false,
            error: {
                code: 'MERC_MAX_PRICE_REQUIRED',
                message: 'Set a maximum mercenary price before enabling the price cap',
            },
        };
    }
    const next = await core.settings.update(effective);
    if ('autoDecryptEnabled' in effective || 'autoIceWallEnabled' in effective || 'autoSimpleDecryptEnabled' in effective || 'helperMode' in effective) {
        void core.syncAutoSolvers(next);
    }
    if ('autoJobsIntervalMinutes' in effective || 'autoJobsEnabled' in effective || 'autoFinishEnabled' in effective || 'helperMode' in effective) {
        void automation.autoJobs.scheduleNextRefresh();
    }
    if (!next.helperMode && hasEnabledAutomation(next)) {
        automation.scheduler.create(AUTO_REFRESH_ALARM, { periodInMinutes: 5 });
    } else {
        await automation.scheduler.clear(AUTO_REFRESH_ALARM);
    }
    if (effective.helperMode === true) {
        automation.autoJobs.cancel();
        automation.expedition.cancelRun();
        automation.autoFinish.requestCancel();
        await Promise.all(alarmRoutes(automation, core.logger).map((route) => automation.scheduler.clear(route.alarm)));
        core.logger.info('automation', 'Helper Mode enabled; all automation disabled');
    }
    if (patch.helperMode === false) {
        // Restored settings need their alarms back. Auto Jobs is scheduled by
        // scheduleNextAutoJobsRefresh above.
        if (next.autoDroneEnabled) automation.scheduler.create(AUTO_DRONE_ALARM, { periodInMinutes: next.autoDroneIntervalMinutes });
        if (next.autoExpeditionEnabled) automation.scheduler.create(AUTO_EXPEDITION_ALARM, { periodInMinutes: next.autoExpeditionIntervalMinutes });
        if (next.mailAutoClaimEnabled) automation.scheduler.create(AUTO_MAIL_ALARM, { periodInMinutes: 45 });
        if (next.dailyHackEnabled) void automation.daily.scheduleNext();
        core.logger.info('automation', 'Helper Mode disabled; previous automation settings restored', {
            autoJobs: next.autoJobsEnabled,
            autoFinish: next.autoFinishEnabled,
            autoDrone: next.autoDroneEnabled,
            autoExpedition: next.autoExpeditionEnabled,
            autoMail: next.mailAutoClaimEnabled,
            autoDaily: next.dailyHackEnabled,
        });
    }
    if (effective.autoExpeditionEnabled === false) {
        automation.expedition.cancelRun();
        await Promise.all([
            automation.scheduler.clear(AUTO_EXPEDITION_ALARM),
            automation.scheduler.clear(AUTO_EXPEDITION_RETRY_ALARM),
        ]);
    }
    if (effective.autoDroneEnabled === false) {
        await Promise.all([
            automation.scheduler.clear(AUTO_DRONE_ALARM),
            automation.scheduler.clear(AUTO_DRONE_RETRY_ALARM),
        ]);
    }
    return ok(next);
}

export function registerSettingsHandlers(server: CoreRuntime['server'], deps: SettingsHandlerDeps): void {
    // Policy depends on the previous settings. Queue the read and policy decision together with its write.
    let writeTail: Promise<unknown> = Promise.resolve();
    const apply = (patch: SettingsPatch, source: SettingsSource = 'update') => {
        const pending = writeTail.then(() => applySettingsPatch(deps, patch, source));
        writeTail = pending.catch(() => undefined);
        return pending;
    };
    server.register('settings.get', z.object({}).strict(), async () => ok(await deps.core.settings.get()));
    server.register('settings.update', settingsPatchSchema, async (patch) => apply(patch));
    server.register('settings.export', z.object({}).strict(), async () => ok({
        format: 'cor3-helper-v2-settings' as const,
        version: deps.core.appVersion(),
        exportedAt: Date.now(),
        settings: await deps.core.settings.get(),
    }));
    server.register('settings.import', z.object({ payload: z.unknown() }).strict(), async ({ payload }) => {
        const parsed = settingsExportSchema.safeParse(payload);
        if (!parsed.success) {
            return {
                ok: false,
                error: {
                    code: 'INVALID_SETTINGS_EXPORT',
                    message: parsed.error.issues[0]?.message ?? 'The file is not a COR3 Helper settings export',
                },
            };
        }
        const result = await apply(parsed.data.settings, 'import');
        if (!result.ok) return result;
        deps.core.logger.info('settings', 'Settings imported from backup', {
            version: parsed.data.version,
            exportedAt: parsed.data.exportedAt,
        });
        return result;
    });
    server.register('settings.reset', z.object({}).strict(), async () => {
        const defaults = settingsV1Schema.parse({});
        const result = await apply(defaults, 'reset');
        if (!result.ok) return result;
        deps.core.logger.info('settings', 'Settings reset to defaults');
        return result;
    });
}
