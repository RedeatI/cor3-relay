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

export function create(initialGameLanguage?: Language) {
    let language = localeRegistry.resolve(initialGameLanguage) ?? localeRegistry.defaultId;
    let disposed = false;
    const listeners = new Set<(language: Language) => void>();
    const roots = new Map<Node, MutationObserver | null>();
    type KeyedMessage = { id: MessageId; values: MessageValues };
    const keyedText = new WeakMap<Element, KeyedMessage>();
    const keyedAttributes = new WeakMap<Element, Map<LocalizedAttribute, KeyedMessage>>();
    const message = (id: MessageId, values?: MessageValues) => uiCatalog.format(language, id, values);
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
        get: () => language, observe, message,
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
        source = followGameLanguageInExtension(api, location, language.useGameLanguage);
        const mount = () => bindDocument(language, document);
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
