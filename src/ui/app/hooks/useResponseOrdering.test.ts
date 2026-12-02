import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {JOB_MARKETS} from '../../../application/popup/catalog.js';
import type {JobQueueProgress, MarketOptionsView, PopupPortal} from '../../../application/popup/portal.js';
import {settingsV1Schema} from '../../../contracts/storage.js';
import {useAutoFinish} from './useAutoFinish.js';
import {useAutoJobs} from './useAutoJobs.js';
import {useDebugLogs} from './useDebugLogs.js';
import {useDrone} from './useDrone.js';
import {useExpeditions} from './useExpeditions.js';
import {useInventory} from './useInventory.js';
import {useJobQueue} from './useJobQueue.js';
import {useJobs, type JobsState} from './useJobs.js';
import {useLoadout} from './useLoadout.js';
import {useNetwork} from './useNetwork.js';
import {usePortalConnection} from './usePortalConnection.js';
import {useSettings} from './useSettings.js';

const hook = vi.hoisted(() => ({
    nextState: 0,
    nextRef: 0,
    states: [] as unknown[],
    refs: [] as {current: unknown}[],
    effects: [] as {run: () => void | (() => void); deps: readonly unknown[]}[],
}));

vi.mock('preact/hooks', () => ({
    useState(initial: unknown) {
        const index = hook.nextState++;
        if (!(index in hook.states)) hook.states[index] = initial;
        return [hook.states[index], (value: unknown) => {
            hook.states[index] = typeof value === 'function' ? value(hook.states[index]) : value;
        }];
    },
    useRef(value: unknown) { return hook.refs[hook.nextRef++] ??= {current: value}; },
    useCallback(fn: unknown) { return fn; },
    useEffect(run: () => void | (() => void), deps: readonly unknown[]) { hook.effects.push({run, deps}); },
}));

function render<T>(run: () => T): T {
    hook.nextState = 0;
    hook.nextRef = 0;
    hook.effects.length = 0;
    return run();
}
function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(settle => { resolve = settle; });
    return {promise, resolve};
}
const ok = <T,>(value: T) => ({ok: true as const, value});
const text = (source: string) => source;
const asPortal = (value: object) => value as PopupPortal;

beforeEach(() => { hook.states.length = 0; hook.refs.length = 0; });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('requires a separate current preview confirmation after changing the sale filter', async () => {
    const delayed = deferred<ReturnType<typeof ok<{stacks: number}>>>();
    const previewInventoryFilter = vi.fn().mockReturnValueOnce(delayed.promise).mockResolvedValue(ok({stacks: 2}));
    const sellInventoryFilter = vi.fn().mockResolvedValue({ok:false,error:{message:'sale response fixture'}});
    const portal = asPortal({previewInventoryFilter, sellInventoryFilter});
    const view = () => render(() => useInventory(portal, text));
    const first = view().sellInventoryFilter();
    view().changeSellTier('RARE');
    delayed.resolve(ok({stacks: 9}));
    await first;
    expect(view().sellConfirm).toBe(false);
    expect(view().sellPreview).toBeNull();
    await view().sellInventoryFilter();
    expect(view().sellPreview?.stacks).toBe(2);
    expect(view().sellConfirm).toBe(true);
    expect(sellInventoryFilter).not.toHaveBeenCalled();
    await Promise.all([view().sellInventoryFilter(), view().sellInventoryFilter()]);
    expect(sellInventoryFilter).toHaveBeenCalledExactlyOnceWith(['RARE'], 'none');
});

it('does not replace a newer loadout snapshot when an earlier read completes last', async () => {
    const delayed = deferred<ReturnType<typeof ok<{ownedHardware:number;ownedSoftware:number}>>>();
    const current = {ownedHardware: 3, ownedSoftware: 5};
    const portal = asPortal({loadoutView: vi.fn().mockReturnValueOnce(delayed.promise).mockResolvedValue(ok(current))});
    const view = () => render(() => useLoadout(portal, text));
    const first = view().loadLoadout();
    await view().loadLoadout();
    delayed.resolve(ok({ownedHardware: 1, ownedSoftware: 1}));
    await first;
    expect(view().loadout).toBe(current);
});

it('keeps market events received during a batch even if the corresponding cached read starts later', async () => {
    const delayed = deferred<ReturnType<typeof ok<{view: MarketOptionsView}>>>();
    const cached: MarketOptionsView = {marketId:'stale',marketName:'Cached',credits:5,reputation:null};
    const updated: MarketOptionsView = {...cached,marketId:'updated',credits:50};
    const portal = asPortal({cachedMarket:vi.fn().mockReturnValueOnce(delayed.promise).mockResolvedValue(ok({view:cached}))});
    const view = () => render(() => useNetwork(portal, {reportDetail:()=>{},tt:text,activePage:'overview'}));
    const pending = view().loadMarketProgress();
    const first = JOB_MARKETS[0]!.key, second = JOB_MARKETS[1]!.key;
    view().mergeMarketProgress(first, updated);
    view().mergeMarketProgress(second, updated);
    delayed.resolve(ok({view:cached}));
    await pending;
    expect(view().marketProgress[first]).toBe(updated);
    expect(view().marketProgress[second]).toBe(updated);
    expect(view().marketProgress[JOB_MARKETS[2]!.key]?.credits).toBe(5);
});

it('accepts progress for the active queue, ignores older IDs, and keeps one pending submission', async () => {
    vi.stubGlobal('crypto', {randomUUID: () => 'current-run'});
    const response = deferred<{ok: false;error:{message:string}}>();
    const runJobQueue = vi.fn().mockReturnValue(response.promise);
    const setJobProgress = vi.fn();
    const jobs = {
        jobs: [{id:'item',marketKey:'home'}],marketKey:'home',selectedJobs:new Set(['item']),
        setJobRunId:vi.fn(),setJobBusy:vi.fn(),setJobProgress,setJobRunStatusById:vi.fn(),setJobStatus:vi.fn(),
        loadJobHistory:vi.fn(async()=>{}),
    } as unknown as JobsState;
    const portal = asPortal({runJobQueue});
    const queue = render(() => useJobQueue(portal, {tt:text,jobs}));
    const pending = queue.runSelectedJobs();
    await queue.runSelectedJobs();
    expect(runJobQueue).toHaveBeenCalledOnce();
    const progress: JobQueueProgress = {index:1,total:1,jobId:'item',jobName:'Fixture',serverName:null,doneCount:0,failedCount:0};
    queue.applyQueueProgress('older-run', progress);
    expect(setJobProgress).toHaveBeenCalledExactlyOnceWith(null);
    queue.applyQueueProgress('current-run', progress);
    expect(setJobProgress).toHaveBeenLastCalledWith(progress);
    response.resolve({ok:false,error:{message:'fixture'}});
    await pending;
    queue.applyQueueProgress('current-run', progress);
    expect(setJobProgress).toHaveBeenCalledTimes(2);
});

it('keeps the current run log when an earlier diagnostic read resolves after switching runs', async () => {
    const delayed = deferred<ReturnType<typeof ok<unknown[]>>>();
    const row = {at:1,level:'info',scope:'fixture',message:'current run log'};
    const portal = asPortal({
        debugLogs:vi.fn().mockResolvedValue(ok([])),
        runDebugLogs:vi.fn().mockReturnValueOnce(delayed.promise).mockResolvedValue(ok([row])),
        versionInfo:()=>({version:'1',versionName:'1',build:null}),
    });
    const view = (jobRunId:string) => render(() => useDebugLogs(portal,{activePage:'developer',jobRunId,autoFinishRunId:null}));
    const first=view('old-run').loadDebugLogs();
    await view('current-run').loadDebugLogs(true);
    delayed.resolve(ok([{...row,message:'old run log'}]));
    await first;
    expect(view('current-run').debugLogs.map(entry=>entry.message)).toContain('current run log');
    expect(view('current-run').debugLogs.map(entry=>entry.message)).not.toContain('old run log');
    expect(view('current-run').debugLogsLoading).toBe(false);
});

function runCountdown(remaining: number, portal: PopupPortal): void {
    const effect = hook.effects.find(({deps}) => deps[0] === remaining && deps[1] === portal);
    expect(effect).toBeDefined();
    effect!.run();
    if (remaining > 0) vi.advanceTimersByTime(1000);
}

it('does not run a scheduled Finish countdown after the saved switch turns off', async () => {
    vi.useFakeTimers();
    let enabled = true;
    const runAutoFinish = vi.fn();
    const portal = asPortal({enableAutoFinish:vi.fn().mockResolvedValue(ok(null)),
        autoFinishStatus:vi.fn(async()=>ok({enabled,running:false})),runAutoFinish});
    const view=()=>render(()=>useAutoFinish(portal,{tt:text,activePage:'overview',jobRunId:null,
        setJobStatus:()=>{},setJobReport:()=>{},updatePanelOpen:()=>{}}));
    await view().toggleAutoFinish();
    enabled = false;
    for (let remaining=5; remaining>=0; remaining--) {
        expect(view().autoCompleteCountdown).toBe(remaining);
        runCountdown(remaining,portal);
    }
    await Promise.resolve();
    expect(runAutoFinish).not.toHaveBeenCalled();
});

it('does not submit dismissals from a countdown after the saved switch turns off', async () => {
    vi.useFakeTimers();
    const dismissFailedJobs = vi.fn();
    const portal = asPortal({
        updateSettings:vi.fn().mockResolvedValue(ok({autoDismissFailedJobsEnabled:true})),
        getSettings:vi.fn().mockResolvedValue(ok({autoDismissFailedJobsEnabled:false})),dismissFailedJobs,
    });
    const settings={autoCompleteJobTypes:[],autoDismissFailedJobsEnabled:false};
    const view=()=>render(()=>useAutoJobs(portal,{tt:text,settings:settings as never,setSettings:()=>{},
        setJobStatus:()=>{},loadSnapshot:async()=>{},reloadSettings:async()=>{}}));
    await view().toggleAutoDismissFailed();
    for (let remaining=5; remaining>=0; remaining--) {
        expect(view().autoDismissCountdown).toBe(remaining);
        runCountdown(remaining,portal);
    }
    await Promise.resolve();
    expect(dismissFailedJobs).not.toHaveBeenCalled();
});

it('ignores a previous market snapshot when an explicit refresh has started', async () => {
    const stale = deferred<ReturnType<typeof ok<unknown>>>();
    const fresh = [{id:'fresh',marketKey:'home'}];
    const portal=asPortal({
        autoJobsSnapshot:vi.fn().mockReturnValueOnce(stale.promise),
        syncAllJobs:vi.fn().mockResolvedValue(ok({jobs:fresh,markets:[]})),
    });
    const view=()=>render(()=>useJobs(portal,{tt:text,activePage:'overview'}));
    const pending=view().loadAutoJobsSnapshot();
    await view().syncJobs(true);
    stale.resolve(ok({jobs:[{id:'stale',marketKey:'home'}],markets:[]}));
    await pending;
    expect(view().jobs).toBe(fresh);
    expect([...view().selectedJobs]).toStrictEqual(['fresh']);
});

it('keeps loadout writes serial and releases the control after a rejected bridge call', async () => {
    let reject!: (reason: Error) => void;
    const pending = new Promise<never>((_, fail) => { reject = fail; });
    const equipLoadoutHardware = vi.fn().mockReturnValue(pending);
    const equipLoadoutSoftware = vi.fn().mockResolvedValue(ok(undefined));
    const loadoutView = vi.fn().mockResolvedValue(ok({ownedHardware: 1, ownedSoftware: 1}));
    const portal = asPortal({equipLoadoutHardware, equipLoadoutSoftware, loadoutView});
    const view = () => render(() => useLoadout(portal, text));
    const first = view().equipLoadoutHardware('hardware-item');
    expect(view().loadoutBusy).toBe(true);
    await view().equipLoadoutSoftware('software-item');
    expect(equipLoadoutSoftware).not.toHaveBeenCalled();
    reject(new Error('fixture timeout'));
    await first;
    expect(view().loadoutFeedback?.tone).toBe('error');
    expect(view().loadoutBusy).toBe(false);
    await view().equipLoadoutSoftware('software-item');
    expect(equipLoadoutSoftware).toHaveBeenCalledExactlyOnceWith('software-item');
    expect(loadoutView).toHaveBeenCalledOnce();
});


it('keeps settings confirmed by a write when a storage-triggered read returns later', async () => {
    const older = deferred<ReturnType<typeof ok>>();
    const before = settingsV1Schema.parse({languageInitialized: true, developerMode: true});
    const after = settingsV1Schema.parse({...before, developerMode: false});
    const reportDetail = vi.fn();
    const portal = asPortal({getSettings: vi.fn().mockReturnValue(older.promise), updateSettings: vi.fn().mockResolvedValue(ok(after))});
    const view = () => render(() => useSettings(portal, {activePage: 'overview', setActivePage: vi.fn(), reloadAutomation: async () => {}, reportDetail}));
    const pending = view().loadSettings();
    await view().changeDeveloperMode(false);
    older.resolve(ok(before));
    await pending;
    expect(view().settings).toBe(after);
});

it('shows the current connection failure when the previous ping completes late', async () => {
    const older = deferred<ReturnType<typeof ok>>();
    const portal = asPortal({ping: vi.fn().mockReturnValueOnce(older.promise).mockRejectedValueOnce(new Error('current connection lost'))});
    const view = () => render(() => usePortalConnection(portal));
    const first = view().check(text);
    await expect(view().check(text)).resolves.toBeUndefined();
    older.resolve(ok({version: 'old', phase: 'ready'}));
    await first;
    expect(view()).toMatchObject({ping: 'error', detail: 'current connection lost'});
});


it('keeps a fresh drone view and releases its busy indicator after a rejected read', async () => {
    const older = deferred<ReturnType<typeof ok>>();
    const current = {activeMissionId: 'current-mission'};
    const droneView = vi.fn().mockReturnValueOnce(older.promise).mockResolvedValueOnce(ok(current))
        .mockRejectedValueOnce(new Error('fixture timed out'));
    const portal = asPortal({droneView});
    const view = () => render(() => useDrone(portal, {activePage:'overview',expeditionPanelOpen:false,reloadSettings:async()=>{}}));
    const pending = view().loadDrone();
    await view().loadDrone();
    older.resolve(ok({activeMissionId: 'older-mission'}));
    await pending;
    expect(view().drone).toBe(current);
    await expect(view().loadDrone()).resolves.toBeNull();
    expect(view().droneBusy).toBe(false);
    expect(view().drone).toBe(current);
});

it('keeps the newest expedition view and status after slower requests finish', async () => {
    const olderView = deferred<ReturnType<typeof ok>>();
    const olderStatus = deferred<ReturnType<typeof ok>>();
    const current = {active:[]};
    const status = {enabled:false,intervalMinutes:30};
    const reportDetail = vi.fn();
    const portal = asPortal({
        expeditionView:vi.fn().mockReturnValueOnce(olderView.promise).mockResolvedValueOnce(ok(current))
            .mockRejectedValueOnce(new Error('current expedition view unavailable')),
        autoExpeditionStatus:vi.fn().mockReturnValueOnce(olderStatus.promise).mockResolvedValueOnce(ok(status)),
    });
    const view = () => render(() => useExpeditions(portal, {
        activePage:'overview',expeditionPanelOpen:false,reportDetail,
        reloadSettings:async()=>{},setSettings:()=>{},loadAutoDrone:async()=>{},
    }));
    const old = [view().loadExpeditions(), view().loadAutoExpedition()];
    await Promise.all([view().loadExpeditions(), view().loadAutoExpedition()]);
    olderView.resolve(ok({active:['older']}));
    olderStatus.resolve(ok({enabled:true,intervalMinutes:5}));
    await Promise.all(old);
    expect(view()).toMatchObject({expeditions:current,autoExpedition:status});
    await expect(view().loadExpeditions()).resolves.toBeUndefined();
    expect(view().expeditionBusy).toBe(false);
    expect(reportDetail).toHaveBeenCalledWith('current expedition view unavailable');
});
