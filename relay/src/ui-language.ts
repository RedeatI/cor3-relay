import { uiCatalog } from './locales/index.ts';
import type { MessageValues } from './locales/catalog.ts';
import type { MessageId } from './locales/en.ts';
import { localeRegistry, type Language } from './locales/registry.ts';
import { followGameLanguageInPage, gameLanguageChanged, gameLanguageRead } from './game-ui-language.ts';
import { followGameLanguageInExtension, type GameLanguageExtensionApi } from './game-ui-language-view.ts';

const localizedAttributes = ['title', 'aria-label', 'placeholder', 'alt', 'aria-description'] as const;
type LocalizedAttribute = typeof localizedAttributes[number];
const ownedMessageKey = 'data-i18n-key';
const rawContent = 'script,style,code,[data-language-raw]';
const attributeKey = (attribute: LocalizedAttribute) => 'data-i18n-' + attribute + '-key';
const keyedAttributesByName = new Map(localizedAttributes.map(attribute => [attributeKey(attribute), attribute]));

const activityLabels = {
    operation: {
        'initial-fetch': 'c3.copy.reading-startup-data',
        'manual-market:roster-home': 'c3.copy.reading-core-expedition-roster',
        'manual-market:roster-usol': 'c3.copy.reading-usol-expedition-roster',
        'manual-market:COR3_REFRESH_ALL_MARKETS_SEQ': 'c3.copy.refreshing-markets-2',
        'auto-update-markets': 'c3.copy.refreshing-markets-2',
        'job-batch-refresh': 'c3.copy.refreshing-markets-2',
        'auto-jobs': 'c3.copy.market-batch',
        'auto-daily': 'c3.copy.daily-activity',
        'auto-send': 'c3.label.mercenary-expeditions',
        'auto-drone': 'c3.label.drone-expeditions',
        'page-equip': 'c3.copy.changing-loadout',
    },
    blocked: {
        'game-busy': 'c3.copy.waiting-for-the-timed-game-activity-to-end',
        'lease-expired': 'c3.copy.operation-timed-out-waiting-for-a-result',
        'equipment-unconfirmed': 'c3.copy.loadout-change-is-unconfirmed',
        'mercenary-launch-unconfirmed': 'c3.copy.mercenary-dispatch-is-unconfirmed-waiting-for-the-game-to-confirm-it',
    },
    solver: {
        SOLVER_CONNECTED: 'workflow.activity.solverConnected',
        SOLVER_STARTING: 'workflow.activity.solverConnecting',
        SOLVER_PAGE_LOADING: 'workflow.activity.solverConnecting',
        SOLVER_SCOPE_BUSY: 'workflow.activity.solverConnecting',
        SOLVER_PAUSED: 'c3.status.paused',
    },
    identity: {
        CENTER_CONNECTED: 'workflow.activity.identityConnected',
        CENTER_ACCOUNT_NOT_READY: 'binding.accountNotReady',
        CENTER_IDENTITY_SELECTOR_MISSING: 'binding.identityMissing',
        CENTER_IDENTITY_SELECTOR_MULTIPLE: 'binding.identityAmbiguous',
        CENTER_IDENTITY_HIDDEN: 'binding.identityHidden',
        CENTER_OTHER_WINDOW_BOUND: 'binding.otherWindowBound',
        CENTER_PROBE_TIMEOUT: 'binding.probeTimeout',
    },
} satisfies Record<string, Readonly<Record<string, MessageId>>>;

const unknownActivity: Record<keyof typeof activityLabels, MessageId> = {
    operation: 'workflow.activity.currentOperation',
    blocked: 'workflow.activity.verifyOperation',
    solver: 'c3.label.puzzle-permission-not-read',
    identity: 'c3.copy.account-binding-is-not-confirmed-yet',
};

const logLabels: Readonly<Record<string, MessageId>> = {
    'read.loading': 'runtime.event.read.loading',
    'read.ok': 'runtime.event.read.ok',
    'read.blocked': 'runtime.event.read.blocked',
    'read.partial': 'runtime.event.read.partial',
    'read.cancelled': 'runtime.event.read.cancelled',
    'read.unavailable': 'runtime.event.read.unavailable',
    'daily.session.ready': 'runtime.event.daily.session.ready',
    'daily.session.wait': 'runtime.event.daily.session.wait',
    'daily.session.retry': 'runtime.event.daily.session.retry',
    'daily.schedule.next': 'runtime.event.daily.schedule.next',
    'daily.schedule.retry': 'runtime.event.daily.schedule.retry',
    'daily.schedule.skip': 'runtime.event.daily.schedule.skip',
    'daily.lock.busy': 'runtime.event.daily.lock.busy',
    'daily.toggle.disable': 'runtime.event.daily.toggle.disable',
    'daily.auto.skip': 'runtime.event.daily.auto.skip',
    'daily.auto.inject': 'runtime.event.daily.auto.inject',
    'stash.sort.unconfirmed': 'popup.sortUnknown',
    'market.auto.idle': 'c3.copy.waiting-for-new-tasks-from-any-market',
    'market.auto.off': 'c3.copy.automatic-batches-are-off',
    'market.auto.waiting': 'c3.copy.waiting-for-the-timed-activity-or-current-task',
    'market.auto.submitted': 'c3.copy.the-refreshed-batch-is-queued',
    'market.auto.empty': 'c3.copy.no-pending-tasks-in-this-refresh',
    'market.auto.review': 'c3.copy.operation-result-needs-verification',
    'market.auto.admitting': 'c3.copy.starting-tasks',
    'market.auto.legacy-loop': 'c3.copy.continuous-jobs-are-already-enabled-no-duplicate-batch-was-started',
    'market.auto.waiting-permission': 'c3.copy.waiting-for-page-permission-to-read-automatically',
    'expedition-mail.read-started': 'runtime.event.expeditionMailReadStarted',
    'expedition-mail.claim-sent': 'runtime.event.expeditionMailClaimSent',
    'expedition-mail.claim-not-sent': 'runtime.event.expeditionMailClaimNotSent',
    'expedition-mail.claim-send-unconfirmed': 'runtime.event.expeditionMailClaimSendUnconfirmed',
    'expedition-mail.claim-confirmed': 'runtime.event.expeditionMailClaimConfirmed',
    'expedition-mail.claim-rejected': 'runtime.event.expeditionMailClaimRejected',
    'expedition-mail.claim-reply-unmatched': 'runtime.event.expeditionMailClaimReplyUnmatched',
    'expedition-mail.sale-no-candidate': 'runtime.event.expeditionMailSaleNoCandidate',
    'expedition-mail.claim-unconfirmed': 'c3.copy.expedition-reward-claim-is-unconfirmed',
    'expedition-mail.capacity': 'c3.copy.storage-is-full-expedition-rewards-are-still-in-the-mail',
    'expedition-mail.stash-fallback': 'runtime.event.expeditionMailStashFallback',
    'expedition-mail.sorting': 'runtime.event.expeditionMailSorting',
    'expedition-mail.sort-recovered': 'runtime.event.expeditionMailSortRecovered',
    'expedition-mail.read-unconfirmed': 'runtime.event.expeditionMailReadUnconfirmed',
    'queue.queued': 'runtime.event.queued',
    'queue.started': 'runtime.event.started',
    'queue.finished': 'runtime.event.finished',
    'queue.cancelled': 'runtime.event.cancelled',
    'queue.timeout': 'c3.copy.operation-timed-out-waiting-for-a-result',
    'jobs.wait.minigame': 'c3.copy.a-timed-puzzle-is-active-market-tasks-are-waiting',
    'jobs.start.failed': 'c3.copy.task-engine-not-ready-the-batch-did-not-start-check-status',
};

export function create(initialGameLanguage?: Language) {
    let language = localeRegistry.resolve(initialGameLanguage) ?? localeRegistry.defaultId;
    let disposed = false;
    const listeners = new Set<(language: Language) => void>();
    const roots = new Map<Node, MutationObserver | null>();
    type KeyedMessage = { id: MessageId; values: MessageValues };
    const keyedText = new WeakMap<Element, KeyedMessage>();
    const keyedAttributes = new WeakMap<Element, Map<LocalizedAttribute, KeyedMessage>>();
    const message = (id: MessageId, values?: MessageValues) => uiCatalog.format(language, id, values);
    function logText(
        code: unknown,
        fallback: string,
        target = language,
        mailCounts?: { pending?: unknown; eligible?: unknown },
        includeUnknownCode = false,
    ): string {
        // Older pages reuse one event code for several outcomes. Keep unknown messages intact.
        if (code === 'read.loading' && fallback === 'READ_RESUMED') return uiCatalog.format(target, 'runtime.event.read.resumed');
        if (typeof code === 'string' && code.startsWith('read.')) {
            if (fallback === 'MARKET_DATA_TIMEOUT') return uiCatalog.format(target, 'runtime.event.read.marketTimeout');
            if (fallback === 'MERC_DATA_TIMEOUT') return uiCatalog.format(target, 'runtime.event.read.mercTimeout');
        }
        if (code === 'daily.auto.api') {
            if (fallback === 'Daily claim state parsed') return uiCatalog.format(target, 'runtime.event.daily.checked');
            if (fallback?.startsWith('Daily claim API failed')) return uiCatalog.format(target, 'runtime.event.daily.session.retry');
        }
        if (code === 'daily.auto.token') {
            if (fallback === 'No bearer token yet') return uiCatalog.format(target, 'runtime.event.daily.session.wait');
            if (fallback?.startsWith('Current page session found')) return uiCatalog.format(target, 'runtime.event.daily.checking');
        }
        if (code === 'daily.auto.start') {
            if (fallback === 'Daily hack start already in progress') return uiCatalog.format(target, 'runtime.event.daily.starting');
            if (fallback === 'Skipped: autoDailyHackEnabled is off') return uiCatalog.format(target, 'runtime.event.daily.toggle.disable');
            if (fallback === 'Skipped: Helper-Only Mode is enabled') return uiCatalog.format(target, 'runtime.event.daily.assist');
        }
        if (code === 'market.heartbeat.gap') {
            const seconds = /^后台检查间隔 ([0-9]+) 秒，已恢复$/.exec(fallback)?.[1];
            if (seconds) return uiCatalog.format(target, 'runtime.event.heartbeat', { seconds });
        }
        if (code === 'expedition-mail.state') {
            const parts = [uiCatalog.format(target, 'runtime.event.expeditionMailState')];
            const counts = [
                ['runtime.event.expeditionMailPending', mailCounts?.pending],
                ['runtime.event.expeditionMailEligible', mailCounts?.eligible],
            ] as const;
            for (const [label, count] of counts) {
                if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) {
                    parts.push(uiCatalog.format(target, label, { count }));
                }
            }
            return parts.join(' · ');
        }
        if (typeof code === 'string' && Object.hasOwn(logLabels, code)) return uiCatalog.format(target, logLabels[code]!);
        const key = typeof code === 'string' && /^[a-z][a-z0-9.-]{0,63}$/.test(code) ? code : '';
        if (typeof fallback !== 'string' || !fallback.trim()) return key;
        return includeUnknownCode && key && key !== fallback ? key + ' ' + fallback : fallback;
    }
    function activity(kind: keyof typeof activityLabels, code: unknown): string {
        const labels: Readonly<Record<string, MessageId>> = activityLabels[kind];
        return message(typeof code === 'string' && Object.hasOwn(labels, code) ? labels[code]! : unknownActivity[kind]);
    }
    const publish = (next: Language) => {
        if (disposed || next === language) return;
        language = next;
        for (const root of [...roots.keys()]) walk(root);
        for (const fn of listeners) { try { fn(language); } catch { /* One UI must not block the others. */ } }
    };
    function localizeAttribute(element: Element, attribute: LocalizedAttribute): void {
        const keyed = keyedAttributes.get(element)?.get(attribute);
        const id = keyed?.id ?? element.getAttribute(attributeKey(attribute));
        if (id && uiCatalog.has(id)) {
            const result = message(id, keyed?.values);
            if (element.getAttribute(attribute) !== result) element.setAttribute(attribute, result);
        }
    }
    function renderLabel(element: Element): boolean {
        const keyed = keyedText.get(element);
        const id = keyed?.id ?? element.getAttribute(ownedMessageKey);
        if (id && uiCatalog.has(id) && !element.children?.length) {
            const result = message(id, keyed?.values);
            if (element.textContent !== result) element.textContent = result;
            return true;
        }
        return false;
    }
    function applyLocale(root: Element): void {
        const { tag, direction } = localeRegistry.get(language);
        if (root.getAttribute('lang') !== tag) root.setAttribute('lang', tag);
        if (root.getAttribute('dir') !== direction) root.setAttribute('dir', direction);
    }
    function walk(node: Node): void {
        if (node.nodeType === 3) return;
        if (node.nodeType === 1) {
            const element = node as Element;
            if (element.closest(rawContent)) return;
            const keyed = renderLabel(element);
            for (const attribute of localizedAttributes) localizeAttribute(element, attribute);
            if (element.shadowRoot) observe(element.shadowRoot);
            if (keyed) return;
        }
        if (node.nodeType === 9) applyLocale((node as Document).documentElement);
        if (node.nodeType === 11 && 'host' in node) applyLocale((node as ShadowRoot).host);
        for (const child of node.childNodes) walk(child);
    }
    function observe(root: Node): void {
        if (disposed || !root || roots.has(root) || !root.childNodes) return;
        roots.set(root, null);
        walk(root);
        if (typeof MutationObserver !== 'function') return;
        const updateAttribute = (element: Element, name: string) => {
            if (element.closest(rawContent)) return;
            if (name === ownedMessageKey) renderLabel(element);
            else {
                const attribute = keyedAttributesByName.get(name);
                if (attribute) localizeAttribute(element, attribute);
            }
        };
        const observer = new MutationObserver(records => {
            if (records.length === 1) {
                const record = records[0]!;
                if (record.type === 'childList') {
                    for (const child of record.addedNodes) if (root.contains(child)) walk(child);
                } else if (root.contains(record.target)) {
                    if (record.attributeName) updateAttribute(record.target as Element, record.attributeName);
                }
                return;
            }

            const added = new Set<Node>();
            const attributes = new Map<Element, Set<string>>();
            for (const record of records) {
                if (record.type === 'childList') {
                    for (const child of record.addedNodes) added.add(child);
                } else if (record.attributeName) {
                    const element = record.target as Element;
                    const names = attributes.get(element) ?? new Set<string>();
                    names.add(record.attributeName);
                    attributes.set(element, names);
                }
            }
            const covered = (node: Node | null) => {
                for (let ancestor = node; ancestor && ancestor !== root; ancestor = ancestor.parentNode) {
                    if (added.has(ancestor)) return true;
                }
                return false;
            };
            for (const node of added) if (root.contains(node) && !covered(node.parentNode)) walk(node);
            for (const [element, names] of attributes) {
                if (root.contains(element) && !covered(element)) {
                    for (const name of names) updateAttribute(element, name);
                }
            }
        });
        observer.observe(root, {
            subtree: true, childList: true, attributes: true,
            attributeFilter: [ownedMessageKey, ...keyedAttributesByName.keys()],
        });
        roots.set(root, observer);
    }
    return Object.freeze({
        get: () => language, observe, message, activity, logText,
        locale: () => localeRegistry.get(language),
        useGameLanguage(value: unknown) {
            publish(localeRegistry.resolve(value) ?? localeRegistry.defaultId);
        },
        setText(node: Element, source: string) {
            keyedText.delete(node);
            if (node.hasAttribute?.(ownedMessageKey)) node.removeAttribute(ownedMessageKey);
            if (node.textContent !== source) node.textContent = source;
        },
        setMessage(node: Element, id: MessageId, values: MessageValues = {}) {
            if (!uiCatalog.has(id) || node.children?.length) return;
            keyedText.set(node, { id, values: { ...values } });
            renderLabel(node);
        },
        setMessageAttribute(node: Element, attribute: LocalizedAttribute, id: MessageId, values: MessageValues = {}) {
            if (!localizedAttributes.includes(attribute) || !uiCatalog.has(id)) return;
            let fields = keyedAttributes.get(node);
            if (!fields) keyedAttributes.set(node, fields = new Map());
            fields.set(attribute, { id, values: { ...values } });
            localizeAttribute(node, attribute);
        },
        setRawAttribute(node: Element, attribute: LocalizedAttribute, value: string | null) {
            if (!localizedAttributes.includes(attribute)) return;
            keyedAttributes.get(node)?.delete(attribute);
            const marker = attributeKey(attribute);
            if (node.hasAttribute?.(marker)) node.removeAttribute(marker);
            if (value === null) node.removeAttribute(attribute);
            else if (node.getAttribute(attribute) !== value) node.setAttribute(attribute, value);
        },
        onChanged(fn: (language: Language) => void) { listeners.add(fn); return () => listeners.delete(fn); },
        dispose() {
            if (disposed) return;
            disposed = true;
            for (const observer of roots.values()) observer?.disconnect();
            roots.clear();
            listeners.clear();
        },
    });
}

type Runtime = ReturnType<typeof create>;
export function bindDocument(language: Runtime, document: Document): void {
    language.observe(document);
}
type GameReadListener = (message: { type?: string } | null, sender: { id?: string; tab?: unknown; url?: string }, respond: (response: { language: Language }) => void) => void;
type BrowserApi = GameLanguageExtensionApi & {
    runtime?: {
        id?: string;
        onMessage?: { addListener(listener: GameReadListener): void; removeListener(listener: GameReadListener): void };
        sendMessage?: (message: { type: string }) => Promise<unknown>;
    };
};
const host = globalThis as typeof globalThis & { chrome?: BrowserApi; browser?: BrowserApi; Cor3UiLanguage?: Runtime; Cor3UiLanguageFactory?: object };
host.Cor3UiLanguageFactory = Object.freeze({ create, bindDocument });
const api = host.browser ?? host.chrome;
if (api && typeof window !== 'undefined' && typeof document !== 'undefined' && !host.Cor3UiLanguage) {
    const language = create();
    host.Cor3UiLanguage = language;
    let source: { refresh(): void; dispose(): void } | undefined;
    if (/^(chrome|moz)-extension:$/.test(location.protocol)) {
        const popup = location.pathname === '/popup.html' ? document.documentElement : null;
        let awaitingLocale = !!popup;
        let deadline: ReturnType<typeof setTimeout> | undefined;
        function reveal() {
            if (!awaitingLocale) return;
            awaitingLocale = false;
            clearTimeout(deadline);
            popup?.removeAttribute('data-awaiting-locale');
        }
        popup?.setAttribute('data-awaiting-locale', '');
        source = followGameLanguageInExtension(api, location, language.useGameLanguage, popup ? reveal : undefined);
        const mount = () => {
            bindDocument(language, document);
            // Slow or sleeping game tabs should never hold up access to the extension.
            if (awaitingLocale) deadline = setTimeout(reveal, 520);
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
        else mount();
    } else if (window.top === window && (location.origin === 'https://cor3.gg' || location.origin === 'https://os.cor3.gg')) {
        const game = followGameLanguageInPage(document, window, value => {
            language.useGameLanguage(value);
            try {
                void api.runtime?.sendMessage?.({ type: gameLanguageChanged })?.catch(() => {});
            } catch { /* The extension may have been reloaded. */ }
        });
        const views = ['popup.html', 'devtools-log-viewer.html'].map(path => api.runtime?.getURL?.(path));
        const onRead: GameReadListener = (message, sender, respond) => {
            if (message?.type !== gameLanguageRead || !api.runtime?.id || sender.id !== api.runtime.id) return;
            const senderPage = sender.url?.split(/[?#]/, 1)[0];
            if (sender.tab && (!senderPage || !views.includes(senderPage))) return;
            respond({ language: game.read() });
        };
        api.runtime?.onMessage?.addListener(onRead);
        source = {
            refresh: game.refresh,
            dispose() {
                api.runtime?.onMessage?.removeListener(onRead);
                game.dispose();
            },
        };
    }
    const restore = (event: PageTransitionEvent) => {
        if (event.isTrusted && event.persisted) source?.refresh();
    };
    const release = (event: PageTransitionEvent) => {
        if (!event.isTrusted || event.persisted) return;
        source?.dispose();
        language.dispose();
        globalThis.removeEventListener?.('pageshow', restore);
        globalThis.removeEventListener?.('pagehide', release);
    };
    globalThis.addEventListener?.('pageshow', restore);
    globalThis.addEventListener?.('pagehide', release);
}
