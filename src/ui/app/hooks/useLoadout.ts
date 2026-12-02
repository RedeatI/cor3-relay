import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { LoadoutView, PopupPortal } from '../../../application/popup/portal.js';
import type { BridgeResult } from '../../../contracts/bridge.js';
import type { TranslateSource } from '../../i18n-context.js';
import type { LoadoutFeedback, LoadoutFeedbackScope } from '../../pages/LoadoutPage.js';

/**
 * Loadout view, recommendation and module equipping (H8 phase 7).
 */

export interface LoadoutState {
    readonly loadout: LoadoutView | null;
    readonly loadoutStatus: string;
    readonly loadoutFeedback: LoadoutFeedback | null;
    readonly loadoutAbility: 'HACK' | 'DECRYPT' | 'SEARCH';
    readonly setLoadoutAbility: (ability: 'HACK' | 'DECRYPT' | 'SEARCH') => void;
    readonly loadoutTarget: string;
    readonly setLoadoutTarget: (target: string) => void;
    readonly loadoutPower: number;
    readonly setLoadoutPower: (power: number) => void;
    readonly loadoutBusy: boolean;
    readonly setLoadoutFeedback: (feedback: LoadoutFeedback | null) => void;
    readonly loadLoadout: () => Promise<void>;
    readonly applyLoadout: (strategy?: 'best' | 'weakest') => Promise<void>;
    readonly equipLoadoutHardware: (moduleConfigId: string) => Promise<void>;
    readonly equipLoadoutSoftware: (moduleConfigId: string) => Promise<void>;
    readonly unequipLoadoutSoftware: (moduleConfigId: string) => Promise<void>;
}

export function useLoadout(portal: PopupPortal, tt: TranslateSource): LoadoutState {
    const [loadout, setLoadout] = useState<LoadoutView | null>(null);
    const [loadoutStatus, setLoadoutStatus] = useState('Loadout not loaded');
    const [loadoutFeedback, setLoadoutFeedback] = useState<LoadoutFeedback | null>(null);
    const [loadoutAbility, setLoadoutAbility] = useState<'HACK' | 'DECRYPT' | 'SEARCH'>('HACK');
    const [loadoutTarget, setLoadoutTarget] = useState('');
    const [loadoutPower, setLoadoutPower] = useState(0);
    const [loadoutBusy, setLoadoutBusy] = useState(false);

    const loadoutWritePending = useRef(false);
    const loadoutReadRevision = useRef(0);
    const loadLoadout = useCallback(async () => {
        const revision = ++loadoutReadRevision.current;
        try {
            const response = await portal.loadoutView();
            if (revision !== loadoutReadRevision.current) return;
            if (!response.ok) throw Error(response.error.message);
            setLoadout(response.value);
            setLoadoutStatus(tt('{hardware} hardware / {software} software owned', { hardware: response.value.ownedHardware, software: response.value.ownedSoftware }));
        } catch (error) {
            if (revision !== loadoutReadRevision.current) return;
            setLoadoutStatus(tt('Loadout load failed'));
            setLoadoutFeedback({ scope: 'general', message: error instanceof Error ? error.message : String(error), tone: 'error' });
        }
    }, [portal, tt]);

    useEffect(() => {
        void loadLoadout();
        return () => { ++loadoutReadRevision.current; };
    }, [loadLoadout]);

    const updateLoadout = useCallback(async <T>(
        scope: LoadoutFeedbackScope,
        message: string,
        submit: () => Promise<BridgeResult<T>>,
        success: (value: T) => LoadoutFeedback,
    ) => {
        if (loadoutWritePending.current) return;
        loadoutWritePending.current = true;
        setLoadoutBusy(true);
        setLoadoutFeedback({ scope, message });
        try {
            const response = await submit();
            if (!response.ok) {
                setLoadoutFeedback({ scope, message: response.error.message, tone: 'error' });
                return;
            }
            setLoadoutFeedback(success(response.value));
            await loadLoadout();
        } catch (error) {
            setLoadoutFeedback({ scope, message: error instanceof Error ? error.message : String(error), tone: 'error' });
        } finally {
            loadoutWritePending.current = false;
            setLoadoutBusy(false);
        }
    }, [loadLoadout]);

    const applyLoadout = useCallback((strategy: 'best' | 'weakest' = 'best') => updateLoadout(
        'recommend',
        strategy === 'weakest' ? tt('Applying weakest viable loadout...') : tt('Applying recommended loadout...'),
        () => portal.applyLoadout(loadoutAbility, loadoutTarget, loadoutPower, strategy),
        (result) => ({
            scope: 'recommend',
            message: `${strategy === 'weakest' ? tt('Weakest') : tt('Optimized')} · ${result.ability} ${result.target} · ${result.softwareName} · ${tt('Power')} ${result.power}/${result.requiredPower} · ${result.feasible ? tt('feasible') : tt('infeasible')}`,
            tone: result.feasible ? 'ok' : 'warn',
        }),
    ), [portal, loadoutAbility, loadoutTarget, loadoutPower, updateLoadout, tt]);

    const equipLoadoutHardware = useCallback((moduleConfigId: string) => updateLoadout(
        'hardware', tt('Equipping hardware...'), () => portal.equipLoadoutHardware(moduleConfigId),
        () => ({ scope: 'hardware', message: tt('Hardware equipped'), tone: 'ok' }),
    ), [portal, updateLoadout, tt]);

    const equipLoadoutSoftware = useCallback((moduleConfigId: string) => updateLoadout(
        'software', tt('Installing software...'), () => portal.equipLoadoutSoftware(moduleConfigId),
        () => ({ scope: 'software', message: tt('Software installed'), tone: 'ok' }),
    ), [portal, updateLoadout, tt]);

    const unequipLoadoutSoftware = useCallback((moduleConfigId: string) => updateLoadout(
        'software', tt('Uninstalling software...'), () => portal.unequipLoadoutSoftware(moduleConfigId),
        () => ({ scope: 'software', message: tt('Software uninstalled'), tone: 'ok' }),
    ), [portal, updateLoadout, tt]);

    return {
        loadout,
        loadoutStatus,
        loadoutFeedback,
        loadoutAbility,
        setLoadoutAbility,
        loadoutTarget,
        setLoadoutTarget,
        loadoutPower,
        setLoadoutPower,
        loadoutBusy,
        setLoadoutFeedback,
        loadLoadout,
        applyLoadout,
        equipLoadoutHardware,
        equipLoadoutSoftware,
        unequipLoadoutSoftware,
    };
}
