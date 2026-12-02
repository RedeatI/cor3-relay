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
type ViewPage = Partial<Pick<Window, 'opener'>>;
export type GameLanguageReply = { language: Language };
export const viewReadType = 'cor3-relay-game-language-view-read';
const readDeadlineMs = 2000;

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
    { ownerWindowId, waitForCompletion = false }: { ownerWindowId?: number | undefined; waitForCompletion?: boolean } = {},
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
    async function read() {
        let before = await tabs.get?.(tabId);
        if (!active() || !isGameTab(before)) return undefined;
        if (waitForCompletion && before.status === 'loading' && tabs.onUpdated) {
            await completion;
            if (!active()) return undefined;
            before = await tabs.get?.(tabId);
        }
        if (!active() || !isGameTab(before) || before.status === 'loading' || before.id !== tabId ||
            (ownerWindowId !== undefined && ownerWindowId !== before.windowId)) return undefined;
        const response = await tabs.sendMessage?.(tabId, { type: gameLanguageRead }, { frameId: 0 });
        const language = readGameLanguage(response);
        if (!language || !active()) return undefined;
        const after = await tabs.get?.(tabId);
        if (active() && isGameTab(after) && after.status !== 'loading' && before.url === after.url &&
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

function logViewerTab(api: GameLanguageExtensionApi, location: Pick<Location, 'search'>, page: ViewPage) {
    try {
        const panelUrl = api.runtime?.getURL?.('devtools-panel.html');
        if (!panelUrl || page.opener?.location.href !== panelUrl) return undefined;
        const raw = new URLSearchParams(location.search).get('sourceTab');
        if (!raw || !/^\d+$/.test(raw)) return undefined;
        const tabId = Number(raw);
        return isTabId(tabId) && page.opener.chrome?.devtools?.inspectedWindow?.tabId === tabId ? tabId : undefined;
    } catch { return undefined; }
}

export function followGameLanguageInExtension(
    api: GameLanguageExtensionApi,
    location: Pick<Location, 'pathname' | 'search'>,
    publish: (language: Language) => void,
    page: ViewPage = globalThis as ViewPage,
): { refresh(): void; dispose(): void } {
    const isPopup = location.pathname === '/popup.html';
    const isDevtools = location.pathname === '/devtools-panel.html';
    const viewerTab = location.pathname === '/devtools-log-viewer.html' ? logViewerTab(api, location, page) : undefined;
    const inspectedTab = () => api.devtools?.inspectedWindow?.tabId;
    const { tabs, runtime } = api;
    const owner = isPopup ? Promise.resolve().then(async () => {
        const current = await api.windows?.getCurrent?.({ populate: false });
        return current?.type === 'normal' && isTabId(current.id) ? current.id : undefined;
    }).catch(() => undefined) : Promise.resolve(undefined);
    const unregister: Array<() => void> = [];
    let ownerWindowId: number | undefined;
    let currentTabId: number | undefined;
    let language: Language | undefined;
    let revision = 0;
    let pending = false;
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
        if (!isPopup) {
            const tab = isDevtools ? inspectedTab() : viewerTab;
            return isTabId(tab) ? tab : undefined;
        }
        ownerWindowId = await owner;
        if (ownerWindowId === undefined) return undefined;
        const candidates = (await tabs?.query?.({ windowId: ownerWindowId }) ?? []).filter(tab =>
            tab.windowId === ownerWindowId && isTabId(tab.id) && isGameUrl(tab.pendingUrl || tab.url));
        return candidates.find(tab => tab.active)?.id ?? (candidates.length === 1 ? candidates[0]?.id : undefined);
    }

    async function update(issued: number) {
        let result: unknown;
        try {
            const tabId = await selectTab();
            if (disposed || issued !== revision) return;
            if (tabId !== currentTabId) {
                currentTabId = tabId;
                report(localeRegistry.defaultId);
            }
            if (tabId !== undefined) {
                result = isDevtools ? await runtime?.sendMessage?.({ type: viewReadType, tabId }) :
                    tabs && await readLanguageFromGameTab(tabs, tabId, { ownerWindowId });
                if (isDevtools && tabId !== inspectedTab() && issued === revision) {
                    refresh();
                    return;
                }
            }
        } catch { /* Keep the fallback available when a browser context closes mid-read. */ }
        if (!disposed && issued === revision) report(readGameLanguage(result) ?? localeRegistry.defaultId);
    }

    function refresh() {
        if (disposed) return;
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
        for (const cleanup of unregister) cleanup();
    }

    report(localeRegistry.defaultId);
    if (!isPopup && !isDevtools && !isTabId(viewerTab)) return { refresh, dispose };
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
            if ((id === currentTabId || ownerGameTab) &&
                (change.status === 'loading' || change.status === 'complete' || change.url !== undefined)) refresh();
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
