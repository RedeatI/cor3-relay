// Detached panels are pinned to a verified game document. A copied URL carries no authority.
export {};
type Binding = { windowId: number; tabId: number; epoch: number; documentId: string; accountId: string; url: string };
type Tab = { id?: number; windowId: number; url?: string };
type Sender = { id?: string; tab?: Tab; url?: string; frameId?: number; documentLifecycle?: string };
type Ticket = Pick<Binding, 'windowId' | 'tabId' | 'documentId' | 'epoch'> & { deskId: number; deskTab: number };
type Api = {
    runtime: { id: string; getURL(path: string): string; onMessage: {
        addListener(handler: (message: { type?: string; expectedBinding?: Binding }, sender: Sender, send: (v: unknown) => void) => boolean | void): void
    }};
    storage: { session: { get(key: string): Promise<Record<string, Ticket>>; set(v: Record<string, Ticket>): Promise<void>; remove(key: string): Promise<void> } };
    tabs: { get(id: number): Promise<Tab>; query(o: { windowId: number }): Promise<Tab[]>; update(id: number, opts: { url: string }): Promise<Tab>;
        onRemoved: { addListener(fn: (id: number) => void): void } };
    windows: { get(id: number): Promise<{ type: string }>; create(o: { url: string; width: number; height: number; type: string }): Promise<{id?: number}>;
        update(id: number, o: { focused: boolean }): Promise<unknown>; remove(id: number): Promise<void> };
};
type Center = { resolve(): Promise<Binding | null>; isCurrent(b: Binding): boolean };
const host = globalThis as typeof globalThis & { chrome?: Api; browser?: Api; Cor3CenterBinding?: Center };
const api = host.chrome || host.browser;
const same = (b: Binding, t: Ticket) => b.windowId === t.windowId && b.tabId === t.tabId &&
    b.epoch === t.epoch && b.documentId === t.documentId;
const key = 'relayDeskWindowV1';
if (api?.storage?.session && api.tabs?.onRemoved && typeof api.windows?.create === 'function') {
    const base = api.runtime.getURL('popup.html');
    const url = base + '?mode=popout';
    const trusted = (s: Sender) => s.id === api.runtime.id && (s.frameId === undefined || s.frameId === 0) &&
        (!s.documentLifecycle || s.documentLifecycle === 'active');
    const ticket = async () => (await api.storage.session.get(key))[key];
    async function resolve(s: Sender) {
        if (!trusted(s) || s.url !== url || !s.tab || (s.tab.url && s.tab.url !== url)) return null;
        const t = await ticket();
        if (!t || t.deskTab !== s.tab.id || t.deskId !== s.tab.windowId || (await api!.windows.get(t.deskId)).type !== 'popup') return null;
        const b = await host.Cor3CenterBinding?.resolve();
        return b && same(b, t) ? b : null;
    }
    async function verify(s: Sender, source: number) {
        try { return (await resolve(s))?.windowId === source; } catch { return false; }
    }
    Object.assign(globalThis, { Cor3DeskWindow: Object.freeze({verify}) });
    let launching = false;
    async function open(s: Sender, b?: Binding) {
        if (launching || !trusted(s) || (s.url !== base && s.url !== base + '?mode=sidepanel') ||
            !b || (s.tab && s.tab.windowId !== b.windowId) || !host.Cor3CenterBinding?.isCurrent(b)) return false;
        launching = true;
        let created: number | undefined;
        try {
            const current = await host.Cor3CenterBinding.resolve();
            if (!current || !host.Cor3CenterBinding.isCurrent(b)) return false;
            const old = await ticket();
            if (old && same(b, old)) {
                const tab = await api!.tabs.get(old.deskTab).catch(() => null);
                if (tab?.url === url && tab.windowId === old.deskId && (await api!.windows.get(old.deskId)).type === 'popup') {
                    await api!.windows.update(old.deskId, { focused: true });
                    return true;
                }
            }
            created = (await api!.windows.create({ url: 'about:blank', type: 'popup', width: 488, height: 770 })).id;
            if (created === undefined) return false;
            const [tab] = await api!.tabs.query({windowId: created});
            if (tab?.id === undefined || (tab.url && tab.url !== 'about:blank') || !host.Cor3CenterBinding.isCurrent(b)) return false;
            const t = { deskId: created, deskTab: tab.id, windowId: b.windowId, tabId: b.tabId, epoch: b.epoch, documentId: b.documentId };
            await api!.storage.session.set({[key]: t});
            if (!host.Cor3CenterBinding.isCurrent(b)) return false;
            await api!.tabs.update(tab.id, {url});
            created = undefined;
            return true;
        } finally {
            if (created !== undefined) {
                const tabs = await api!.tabs.query({windowId: created}).catch(() => []);
                if (tabs.length === 1 && tabs[0]?.url === 'about:blank') await api!.windows.remove(created).catch(() => {});
            }
            launching = false;
        }
    }
    api.runtime.onMessage.addListener((m, s, reply) => {
        if (m?.type !== 'relayDeskOpen' && m?.type !== 'relayDeskResolve') return;
        const operation = m.type === 'relayDeskOpen' ? open(s, m.expectedBinding).then(ok => ({ok}))
            : resolve(s).then(tab => ({ok: !!tab, tab}));
        operation.then(reply, () => reply({ok:false}));
        return true;
    });
    api.tabs.onRemoved.addListener(id => {
        void ticket().then(t => { if (!launching && t && (t.deskTab === id || t.tabId === id)) return api.storage.session.remove(key); }).catch(() => {});
    });
}
