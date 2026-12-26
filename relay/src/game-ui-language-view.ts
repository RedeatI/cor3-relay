import { gameLanguageChanged, gameLanguageRead } from './game-ui-language.ts';
import { localeRegistry, type Language } from './locales/registry.ts';

type BrowserEvent<Args extends unknown[]> = {
    addListener(listener: (...args: Args) => void): void;
    removeListener?(listener: (...args: Args) => void): void;
};
type Tab = {
    id?: number;
    windowId?: number;
    url?: string;
    pendingUrl?: string;
    status?: string;
    active?: boolean;
};
type TabUpdate = Pick<Tab, 'url' | 'status'>;
export type GameLanguageSender = {
    id?: string;
    tab?: Tab;
    frameId?: number;
    url?: string;
    documentLifecycle?: string;
};
export type GameLanguageTabs = {
    get?(tabId: number): Promise<Tab | undefined>;
    query?(query: { windowId: number }): Promise<Tab[]>;
    sendMessage?(tabId: number, message: object, options: { frameId: number }): Promise<unknown>;
    onUpdated?: BrowserEvent<[number, TabUpdate, Tab]>;
    onActivated?: BrowserEvent<[{ windowId: number; tabId: number }]>;
    onCreated?: BrowserEvent<[Tab]>;
    onRemoved?: BrowserEvent<[number, { windowId: number }]>;
    onAttached?: BrowserEvent<[number, { newWindowId: number }]>;
    onDetached?: BrowserEvent<[number, { oldWindowId: number }]>;
    onReplaced?: BrowserEvent<[number, number]>;
};
export type GameLanguageExtensionApi = {
    runtime?: {
        id?: string;
        getURL?(path: string): string;
        sendMessage?(message: object): Promise<unknown>;
        onMessage?: BrowserEvent<[unknown, GameLanguageSender]>;
    };
    windows?: {
        getCurrent?(options: { populate: boolean }): Promise<{ id?: number; type?: string } | undefined>;
    };
    tabs?: GameLanguageTabs;
    devtools?: {
        inspectedWindow?: { tabId?: number };
        network?: { onNavigated?: BrowserEvent<[string]> };
    };
};
export type GameLanguageReply = { language: Language };
export const viewReadType = 'cor3-relay-game-language-view-read';
export const viewerReadType = 'cor3-relay-game-language-viewer-read';
const readDeadlineMs = 2000;
const popupReadyRetryMs = 400;

export function isTabId(id: unknown): id is number {
    return typeof id === 'number' && Number.isSafeInteger(id) && id >= 0;
}

export function isGameUrl(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    try {
        const url = new URL(value);
        return !url.username && !url.password &&
            (url.origin === 'https://cor3.gg' || url.origin === 'https://os.cor3.gg');
    } catch { return false; }
}

function isGameTab(tab: Tab | undefined): tab is Tab {
    return !!tab && isGameUrl(tab.url) && (!tab.pendingUrl || tab.pendingUrl === tab.url);
}

function readGameLanguage(value: unknown): Language | undefined {
    if (typeof value !== 'object' || value === null || !('language' in value)) return undefined;
    return localeRegistry.resolve(value.language);
}

export function isMessageType(message: unknown, type: string): boolean {
    return typeof message === 'object' && message !== null && 'type' in message && message.type === type;
}

export async function readLanguageFromGameTab(
    tabs: GameLanguageTabs,
    tabId: number,
    { ownerWindowId, waitForCompletion = false, allowCommittedLoading = false }: {
        ownerWindowId?: number | undefined;
        waitForCompletion?: boolean;
        allowCommittedLoading?: boolean;
    } = {},
): Promise<GameLanguageReply | undefined> {
    if (!tabs.get || !tabs.sendMessage) return undefined;
    let changed = false;
    let finished = false;
    let notifyCompletion: (() => void) | undefined;
    let cancelDeadline: (() => void) | undefined;
    const completion = new Promise<void>(resolve => { notifyCompletion = resolve; });
    const onUpdate = (id: number, change: TabUpdate) => {
        if (id !== tabId) return;
        if (change.status === 'loading' || change.url !== undefined) changed = true;
        if (changed || change.status === 'complete') notifyCompletion?.();
    };
    const active = () => !changed && !finished;
    // The popup may open as the committed game document is still loading.
    // Its top-frame listener is already available once the C3 panel appears.
    const canRead = (tab: Tab | undefined): tab is Tab =>
        isGameTab(tab) && (tab.status !== 'loading' || (allowCommittedLoading && !tab.pendingUrl));
    async function read() {
        let before = await tabs.get?.(tabId);
        if (!active() || !isGameTab(before)) return undefined;
        if (waitForCompletion && before.status === 'loading' && tabs.onUpdated) {
            await completion;
            if (!active()) return undefined;
            before = await tabs.get?.(tabId);
        }
        if (!active() || !canRead(before) || before.id !== tabId ||
            (ownerWindowId !== undefined && ownerWindowId !== before.windowId)) return undefined;
        const response = await tabs.sendMessage?.(tabId, { type: gameLanguageRead }, { frameId: 0 });
        const language = readGameLanguage(response);
        if (!language || !active()) return undefined;
        const after = await tabs.get?.(tabId);
        if (active() && canRead(after) && before.url === after.url &&
            before.id === after.id && before.windowId === after.windowId) return { language };
        return undefined;
    }
    tabs.onUpdated?.addListener(onUpdate);
    try {
        return await Promise.race([
            read(),
            new Promise<undefined>(resolve => {
                const timer = setTimeout(resolve, readDeadlineMs);
                cancelDeadline = () => clearTimeout(timer);
            }),
        ]);
    } catch {
        return undefined;
    } finally {
        finished = true;
        notifyCompletion?.();
        cancelDeadline?.();
        tabs.onUpdated?.removeListener?.(onUpdate);
    }
}

export function explicitGameLanguageSource(search: string): number | undefined {
    const values = new URLSearchParams(search).getAll('sourceTab');
    if (values.length !== 1 || !/^\d+$/.test(values[0]!)) return undefined;
    const id = Number(values[0]);
    return isTabId(id) ? id : undefined;
}

export function followGameLanguageInExtension(
    api: GameLanguageExtensionApi,
    location: Pick<Location, 'pathname' | 'search'>,
    publish: (language: Language) => void,
    onFirstRead?: () => void,
): { refresh(): void; dispose(): void } {
    const isPopup = location.pathname === '/popup.html';
    const isDevtools = location.pathname === '/devtools-panel.html';
    const isViewer = location.pathname === '/devtools-log-viewer.html';
    const viewerTab = isViewer ? explicitGameLanguageSource(location.search) : undefined;
    const followsWindow = isPopup || (isViewer && !new URLSearchParams(location.search).has('sourceTab'));
    const inspectedTab = () => api.devtools?.inspectedWindow?.tabId;
    const { tabs, runtime } = api;
    const owner = followsWindow ? Promise.resolve().then(async () => {
        const current = await api.windows?.getCurrent?.({ populate: false });
        return current?.type === 'normal' && isTabId(current.id) ? current.id : undefined;
    }).catch(() => undefined) : Promise.resolve(undefined);
    const unregister: Array<() => void> = [];
    let ownerWindowId: number | undefined;
    let currentTabId: number | undefined;
    let language: Language | undefined;
    let revision = 0;
    let pending = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;

    function report(next: Language) {
        if (language === next) return;
        language = next;
        publish(next);
    }

    function listen<Args extends unknown[]>(event: BrowserEvent<Args> | undefined, callback: (...args: Args) => void) {
        if (!event) return;
        event.addListener(callback);
        unregister.push(() => event.removeListener?.(callback));
    }

    async function selectTab(): Promise<number | undefined> {
        if (!followsWindow) {
            const tab = isDevtools ? inspectedTab() : viewerTab;
            return isTabId(tab) ? tab : undefined;
        }
        if (isPopup && location.search === '?mode=popout') {
            const result = await runtime?.sendMessage?.({type: 'relayDeskResolve'}) as
                { ok?: boolean; tab?: { tabId?: number; windowId?: number } } | undefined;
            if (!result?.ok || !isTabId(result.tab?.windowId) || !isTabId(result.tab?.tabId)) return undefined;
            ownerWindowId = result.tab.windowId;
            return result.tab.tabId;
        }
        ownerWindowId = await owner;
        if (ownerWindowId === undefined) return undefined;
        const candidates = (await tabs?.query?.({ windowId: ownerWindowId }) ?? []).filter(tab =>
            tab.windowId === ownerWindowId && isTabId(tab.id) && isGameUrl(tab.pendingUrl || tab.url));
        return candidates.find(tab => tab.active)?.id ?? (candidates.length === 1 ? candidates[0]?.id : undefined);
    }

    async function update(issued: number, retryOnce = true) {
        let result: unknown;
        let tabId: number | undefined;
        try {
            tabId = await selectTab();
            if (disposed || issued !== revision) return;
            if (tabId !== currentTabId) {
                currentTabId = tabId;
                report(localeRegistry.defaultId);
            }
            if (tabId !== undefined) {
                result = isDevtools || viewerTab !== undefined
                    ? await runtime?.sendMessage?.({ type: isDevtools ? viewReadType : viewerReadType, tabId }) :
                    tabs && await readLanguageFromGameTab(tabs, tabId, { ownerWindowId, allowCommittedLoading: isPopup });
                if (isDevtools && tabId !== inspectedTab() && issued === revision) {
                    refresh();
                    return;
                }
            }
        } catch { /* Keep the fallback available when a browser context closes mid-read. */ }
        if (disposed || issued !== revision) return;
        const locale = readGameLanguage(result);
        if (locale) {
            report(locale);
        } else if (isPopup && tabId !== undefined && retryOnce) {
            retryTimer = setTimeout(() => {
                retryTimer = undefined;
                if (!disposed && issued === revision) void update(issued, false);
            }, popupReadyRetryMs);
            return;
        } else if (!isPopup || tabId === undefined) {
            report(localeRegistry.defaultId);
        }
        // The initial English value is a fallback. Only a current read settles first paint.
        const notify = onFirstRead;
        onFirstRead = undefined;
        notify?.();
    }

    function refresh() {
        if (disposed) return;
        clearTimeout(retryTimer);
        retryTimer = undefined;
        revision++;
        if (pending) return;
        pending = true;
        queueMicrotask(() => {
            pending = false;
            if (!disposed) void update(revision);
        });
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        clearTimeout(retryTimer);
        for (const cleanup of unregister) cleanup();
    }

    report(localeRegistry.defaultId);
    if (!followsWindow && !isDevtools && viewerTab === undefined) return { refresh, dispose };
    listen(runtime?.onMessage, (message, sender) => {
        if (isMessageType(message, gameLanguageChanged) && runtime?.id && sender.id === runtime.id &&
            sender.frameId === 0 && isTabId(sender.tab?.id) &&
            sender.tab.id === (isDevtools ? inspectedTab() : currentTabId) &&
            (ownerWindowId === undefined || sender.tab.windowId === ownerWindowId) &&
            (!sender.documentLifecycle || sender.documentLifecycle === 'active') &&
            isGameUrl(sender.url) && isGameUrl(sender.tab.url)) refresh();
    });
    if (isDevtools) {
        listen(api.devtools?.network?.onNavigated, () => refresh());
    } else {
        listen(tabs?.onUpdated, (id, change, tab) => {
            const ownerGameTab = ownerWindowId !== undefined && tab.windowId === ownerWindowId &&
                (isGameUrl(tab.pendingUrl) || isGameUrl(tab.url));
            const navigating = change.status === 'loading' || change.url !== undefined;
            if (isPopup && id === currentTabId && navigating) report(localeRegistry.defaultId);
            if ((id === currentTabId || ownerGameTab) && (navigating || change.status === 'complete')) refresh();
        });
        listen(tabs?.onActivated, event => { if (event.windowId === ownerWindowId) refresh(); });
        listen(tabs?.onCreated, tab => {
            if (tab.windowId === ownerWindowId && isGameUrl(tab.pendingUrl || tab.url)) refresh();
        });
        listen(tabs?.onRemoved, (id, event) => {
            if (id === currentTabId || event.windowId === ownerWindowId) refresh();
        });
        listen(tabs?.onAttached, (id, event) => {
            if (id === currentTabId || event.newWindowId === ownerWindowId) refresh();
        });
        listen(tabs?.onDetached, (id, event) => {
            if (id === currentTabId || event.oldWindowId === ownerWindowId) refresh();
        });
        listen(tabs?.onReplaced, (_, removed) => { if (removed === currentTabId) refresh(); });
    }
    refresh();
    return { refresh, dispose };
}
