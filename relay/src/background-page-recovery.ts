type EventSource<Args extends unknown[]> = { addListener(listener: (...args: Args) => void): void };
type Stored = Record<string, unknown>;
type Target = {
    accountId: string;
    documentId: string;
    browserDocumentId: string | null;
    tabId: number;
    windowId: number;
    url: string;
    epoch: number;
};
type Binding = {
    recoveryTarget(): Target | null;
    onBound(listener: () => void): void;
    onRevoke(listener: () => void): void;
};
type Port = {
    disconnect(): void;
    onDisconnect: EventSource<[]>;
    onMessage: EventSource<[unknown]>;
};
type FrameTarget = { documentId: string } | { frameId: 0 };
type BrowserApi = {
    runtime: { readonly lastError?: unknown };
    alarms: {
        create(name: string, options: { when: number }): void | Promise<void>;
        clear(name: string): Promise<boolean>;
        onAlarm: EventSource<[{ name: string }]>;
    };
    tabs: {
        get(tabId: number): Promise<{
            id?: number; windowId: number; url?: string; pendingUrl?: string; status?: string;
            active: boolean; discarded: boolean; frozen?: boolean;
        }>;
        connect(tabId: number, options: FrameTarget & { name: string }): Port;
        sendMessage(tabId: number, request: object, options: FrameTarget): Promise<unknown>;
        reload(tabId: number): Promise<void>;
        onActivated?: EventSource<[{ tabId: number; windowId: number }]>;
        onUpdated?: EventSource<[number, { discarded?: boolean; frozen?: boolean }]>;
    };
    windows: {
        get(windowId: number): Promise<{ id?: number; type?: string; focused: boolean; state?: string }>;
        onFocusChanged?: EventSource<[number]>;
    };
    storage: {
        local: { get(keys: string[]): Promise<Stored>; set(values: Stored): Promise<void> };
        onChanged: EventSource<[Stored, string]>;
    };
};

const alarmName = 'cor3-background-page-recovery';
const option = 'pageAutoReloadEnabled';
const profileKey = 'cor3CenterBrowserAccount';
const queueKey = 'networkRuntimeStatus';
const receiptKey = 'backgroundPageRecoveryAttempt';
const lockKeys = ['autoJobsRunning', 'valuableSearchRunning', 'valuableSellerRunning', 'forceMaintenanceInProgress', 'dailyHackRunLock'];
const healthyDelay = 90_000;
const stallDelay = 3 * 60_000;
const parkDelay = 3 * 60_000;
const idleProofMaxAge = 5 * 60_000;
const cooldown = 30 * 60_000;
const probeTimeout = 5_000;
const record = (value: unknown): Stored => value && typeof value === 'object' && !Array.isArray(value) ? value as Stored : {};
const scope = (target: Target, key: string) => `center:${target.accountId}:${key}`;
const frame = (target: Target): FrameTarget => target.browserDocumentId ? { documentId: target.browserDocumentId } : { frameId: 0 };

type Watch = {
    target: Target;
    generation: number;
    port?: Port;
    portReady?: Promise<boolean>;
    idleAt: number | null;
    firstMissAt: number | null;
    attempted: boolean;
};

export function installBackgroundPageRecovery(
    api: BrowserApi,
    binding: Binding,
    { now = Date.now, log = (message: string) => console.warn(`[COR3 Relay] ${message}`) } = {},
) {
    let watch: Watch | null = null;
    let flight: Watch | null = null;
    let scheduled = Promise.resolve();

    function clearIdle(entry: Watch) {
        entry.generation++;
        entry.idleAt = entry.firstMissAt = null;
        const port = entry.port;
        delete entry.port;
        delete entry.portReady;
        try { port?.disconnect(); } catch { /* The browser already closed the document's port. */ }
    }

    function current(entry: Watch, generation: number): boolean {
        const latest = binding.recoveryTarget();
        const target = entry.target;
        return watch === entry && entry.generation === generation && !!latest && latest.epoch === target.epoch &&
            latest.tabId === target.tabId && latest.windowId === target.windowId && latest.url === target.url &&
            latest.accountId === target.accountId && latest.documentId === target.documentId &&
            latest.browserDocumentId === target.browserDocumentId;
    }

    function schedule(entry: Watch | null, delay: number) {
        const when = now() + delay;
        scheduled = scheduled.then(async () => {
            if (watch !== entry) return;
            if (!entry || entry.attempted) {
                await api.alarms.clear(alarmName);
            } else {
                await api.alarms.create(alarmName, { when });
            }
        }).catch(() => {});
    }

    function start() {
        if (watch) clearIdle(watch);
        const target = binding.recoveryTarget();
        watch = target ? { target, generation: 0, idleAt: null, firstMissAt: null, attempted: false } : null;
        schedule(watch, 30_000);
    }

    async function backgroundTab(target: Target): Promise<boolean> {
        const [tab, window] = await Promise.all([api.tabs.get(target.tabId), api.windows.get(target.windowId)]);
        return tab.id === target.tabId && tab.windowId === target.windowId && tab.url === target.url &&
            (tab.pendingUrl === undefined || tab.pendingUrl === target.url) && tab.status === 'complete' &&
            !tab.discarded && tab.frozen !== true && window.id === target.windowId && window.type === 'normal' &&
            (tab.active === false || (window.focused === false && window.state === 'minimized'));
    }

    async function readState(target: Target) {
        return api.storage.local.get([profileKey, 'helperMode', scope(target, option), scope(target, queueKey),
            scope(target, receiptKey), ...lockKeys.map(key => scope(target, key))]);
    }

    function enabled(target: Target, state: Stored): boolean {
        const profile = record(state[profileKey]);
        return profile.version === 1 && profile.accountId === target.accountId &&
            state.helperMode !== true && state[scope(target, option)] !== false;
    }

    function hasWork(target: Target, state: Stored, idleAt: number): boolean {
        if (lockKeys.some(key => Boolean(state[scope(target, key)]))) return true;
        const value = state[scope(target, queueKey)];
        if (value === undefined) return false;
        const queue = record(value);
        if (queue.accountId !== target.accountId || queue.documentId !== target.documentId ||
            typeof queue.updatedAt !== 'number' || !Number.isFinite(queue.updatedAt)) return true;
        return queue.updatedAt >= idleAt &&
            (queue.active !== null || queue.lease !== null || queue.blocked !== null ||
                !Array.isArray(queue.queued) || queue.queued.length !== 0);
    }

    function available(target: Target, state: Stored): boolean {
        const attempt = record(state[scope(target, receiptKey)]);
        const attemptedDocument = attempt.documentId === target.documentId ||
            (target.browserDocumentId !== null && attempt.browserDocumentId === target.browserDocumentId);
        return !attemptedDocument &&
            (attempt.at === undefined || (typeof attempt.at === 'number' && Number.isFinite(attempt.at) && now() - attempt.at >= cooldown));
    }

    async function waitFor<T>(call: () => Promise<T>): Promise<{ kind: 'reply'; value: T } | { kind: 'timeout' | 'unavailable' }> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            const expired = new Promise<{ kind: 'timeout' }>(resolve => {
                timer = setTimeout(() => resolve({ kind: 'timeout' }), probeTimeout);
            });
            const response = call().then(value => ({ kind: 'reply' as const, value }));
            return await Promise.race([expired, response]);
        } catch {
            return { kind: 'unavailable' };
        } finally {
            clearTimeout(timer);
        }
    }

    function connect(entry: Watch): Promise<boolean> {
        if (entry.portReady) return entry.portReady;
        const { target } = entry;
        // A browser-managed port closes on unload or replacement independently of page timers.
        const port = api.tabs.connect(target.tabId, { name: alarmName, ...frame(target) });
        entry.port = port;
        entry.portReady = new Promise(resolve => {
            port.onDisconnect.addListener(() => {
                void api.runtime.lastError;
                resolve(false);
                if (entry.port === port) clearIdle(entry);
            });
            port.onMessage.addListener(message => {
                if (entry.port !== port) return;
                const { type, accountId, documentId } = record(message);
                if (type === 'ready') {
                    const matches = accountId === target.accountId && documentId === target.documentId;
                    resolve(matches);
                    if (!matches) clearIdle(entry);
                }
                if (type === 'unsafe') clearIdle(entry);
            });
        });
        return entry.portReady;
    }

    function rememberIdle(entry: Watch, response: unknown) {
        const reply = record(response);
        const { target } = entry;
        if (reply.documentId !== target.documentId || reply.accountId !== target.accountId ||
            reply.hidden !== true || reply.idle !== true) {
            clearIdle(entry);
            return;
        }
        entry.idleAt = now();
        entry.firstMissAt = null;
    }

    async function recover(entry: Watch, generation: number): Promise<void> {
        const { target, idleAt, port } = entry;
        const valid = () => current(entry, generation) && !entry.attempted && !!port &&
            idleAt !== null && now() >= idleAt && now() - idleAt <= idleProofMaxAge;
        if (!valid() || idleAt === null) return;
        const [before, safe] = await Promise.all([readState(target), backgroundTab(target)]);
        if (!valid() || !safe || !enabled(target, before) || hasWork(target, before, idleAt) || !available(target, before)) return;

        // Reserve the single attempt before calling the browser. A lost acknowledgement cannot cause a repeat.
        await api.storage.local.set({ [scope(target, receiptKey)]: {
            at: now(), documentId: target.documentId, browserDocumentId: target.browserDocumentId,
        } });
        const [after, stillSafe] = await Promise.all([readState(target), backgroundTab(target)]);
        if (!valid() || !stillSafe || !enabled(target, after) || hasWork(target, after, idleAt)) return;
        entry.attempted = true;
        try {
            await api.tabs.reload(target.tabId);
            log('Reload requested for an unresponsive background game page.');
        } catch {
            log('Background game page reload could not be confirmed.');
        }
    }

    async function check(entry: Watch): Promise<number> {
        const { target, generation, idleAt } = entry;
        if (!current(entry, generation) || entry.attempted) return parkDelay;
        const [state, eligible] = await Promise.all([readState(target), backgroundTab(target)]);
        if (!current(entry, generation)) return parkDelay;
        if (!enabled(target, state) || !eligible || !available(target, state) ||
            (idleAt !== null && hasWork(target, state, idleAt))) {
            clearIdle(entry);
            return parkDelay;
        }
        const ready = await waitFor(() => connect(entry));
        if (!current(entry, generation)) return parkDelay;
        if (ready.kind !== 'reply' || !ready.value) {
            clearIdle(entry);
            return parkDelay;
        }
        const result = await waitFor(() => api.tabs.sendMessage(target.tabId, {
            type: 'cor3-background-page-recovery-probe', documentId: target.documentId,
        }, frame(target)));
        if (!current(entry, generation)) return parkDelay;
        if (result.kind === 'reply') {
            rememberIdle(entry, result.value);
            return healthyDelay;
        }
        if (result.kind !== 'timeout' || idleAt === null || !entry.port ||
            now() < idleAt || now() - idleAt > idleProofMaxAge) {
            clearIdle(entry);
            return parkDelay;
        }
        if (entry.firstMissAt === null) {
            entry.firstMissAt = now();
            return stallDelay;
        }
        const remaining = stallDelay - (now() - entry.firstMissAt);
        if (remaining > 0) return Math.max(30_000, remaining);
        await recover(entry, generation);
        clearIdle(entry);
        return parkDelay;
    }

    api.alarms.onAlarm.addListener(alarm => {
        if (alarm.name !== alarmName || !watch || flight === watch) return;
        const entry = watch;
        flight = entry;
        void check(entry).catch(() => {
            clearIdle(entry);
            return parkDelay;
        }).then(delay => schedule(entry, delay)).finally(() => {
            if (flight === entry) flight = null;
        });
    });
    api.storage.onChanged.addListener((changes, area) => {
        const entry = watch;
        if (area !== 'local' || !entry) return;
        const { target, idleAt } = entry;
        const changed = (key: string) => Object.hasOwn(changes, key);
        if (changed('helperMode') || changed(profileKey) || changed(scope(target, option)) ||
            lockKeys.some(key => changed(scope(target, key)))) {
            clearIdle(entry);
        } else if (idleAt !== null && changed(scope(target, queueKey)) &&
            hasWork(target, { [scope(target, queueKey)]: record(changes[scope(target, queueKey)]).newValue }, idleAt)) {
            clearIdle(entry);
        }
    });
    api.tabs.onActivated?.addListener(({ windowId }) => {
        if (watch?.target.windowId === windowId) clearIdle(watch);
    });
    api.tabs.onUpdated?.addListener((id, change) => {
        if (watch?.target.tabId === id && (change.discarded !== undefined || change.frozen !== undefined)) clearIdle(watch);
    });
    api.windows.onFocusChanged?.addListener(id => {
        if (watch?.target.windowId === id) clearIdle(watch);
    });
    binding.onBound(start);
    binding.onRevoke(start);
    start();
}

const host = globalThis as typeof globalThis & { chrome?: BrowserApi; browser?: BrowserApi; Cor3CenterBinding?: Binding };
const api = host.browser ?? host.chrome;
if (typeof api?.tabs?.connect === 'function' && typeof api.alarms?.create === 'function' && host.Cor3CenterBinding) {
    installBackgroundPageRecovery(api, host.Cor3CenterBinding);
}
