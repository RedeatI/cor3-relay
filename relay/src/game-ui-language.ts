import { localeRegistry, type Language } from './locales/registry.ts';

export const gameLanguageRead = 'cor3-relay-game-language-read';
export const gameLanguageChanged = 'cor3-relay-game-language-changed';
const storageKey = 'i18nextLng';
const menuSelector = '#app [data-component-name="DesktopHeader"] :is([data-sentry-component="LanguageSelect"],[data-sentry-element="LanguageSelectStyled"])';
const titleSelector = '[data-component-name="TabBarSelectTitle"]';
const selectedSelector = '[data-component-name="TabBarSelectPopup"] [data-component-name="TabBarSelectItem"].isSelected';
const labels = {
    en: { titles: ['Language'], options: ['English'] },
    ru: { titles: ['Язык'], options: ['Русский'] },
    de: { titles: ['Sprache'], options: ['Deutsch'] },
    ja: { titles: ['言語'], options: ['日本語'] },
    zh: { titles: ['语言', '語言'], options: ['中国人', '中文', '简体中文', '繁體中文'] },
    fr: { titles: ['Langue'], options: ['Français'] },
    es: { titles: ['Idioma'], options: ['Español'] },
} satisfies Record<Language, { titles: string[]; options: string[] }>;
function labelLookup(field: 'titles' | 'options') {
    return new Map(localeRegistry.locales.flatMap(({ id }) => labels[id][field].map(label => [label, id] as const)));
}

// The worker imports the message names without needing the game menu labels.
const titles = /* @__PURE__ */ labelLookup('titles');
const options = /* @__PURE__ */ labelLookup('options');

export function readGameLanguage(menu: Element | null, readCache: () => string | null): Language | undefined {
    const selected = menu?.querySelectorAll(selectedSelector);
    if (selected?.length === 1) {
        const locale = options.get(selected[0]?.textContent?.trim() ?? '');
        if (locale) return locale;
    }
    const locale = titles.get(menu?.querySelector(titleSelector)?.textContent?.trim() ?? '');
    if (locale) return locale;

    try {
        const value = readCache();
        if (value) return localeRegistry.matchTag(value);
    } catch { /* Storage can be unavailable in an isolated page. */ }
    return undefined;
}

export function followGameLanguageInPage(
    doc: Document,
    page: Pick<Window, 'localStorage' | 'addEventListener' | 'removeEventListener'>,
    publish: (language: Language) => void,
) {
    const readCache = () => page.localStorage.getItem(storageKey);
    const findMenu = () => doc.querySelector(menuSelector);
    let menu: Element | null | undefined;
    let last: Language | undefined;
    let closed = false;
    const observer = typeof MutationObserver === 'function' ? new MutationObserver(refresh) : null;
    function refresh() {
        if (closed) return;
        const current = findMenu();
        if (current !== menu) {
            menu = current;
            observer?.disconnect();
            if (menu) {
                observer?.observe(menu, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
                for (let ancestor = menu.parentElement; ancestor; ancestor = ancestor.parentElement) {
                    observer?.observe(ancestor, { childList: true });
                }
            } else if (doc.documentElement) {
                observer?.observe(doc.documentElement, { childList: true, subtree: true });
            }
        }
        const locale = readGameLanguage(menu, readCache);
        if (locale === last) return;
        last = locale;
        publish(locale ?? localeRegistry.defaultId);
    }
    const onStorage = (event: StorageEvent) => {
        if (event.key === storageKey || event.key === null) refresh();
    };
    // DevTools does not receive tab completion events directly. A long page load
    // can finish after its first locale read expired, even if the menu stayed the same.
    const onLoad = (event: Event) => {
        if (closed || !event.isTrusted) return;
        page.removeEventListener('load', onLoad);
        last = readGameLanguage(findMenu(), readCache);
        publish(last ?? localeRegistry.defaultId);
    };
    page.addEventListener('storage', onStorage);
    if (doc.readyState !== 'complete') page.addEventListener('load', onLoad);
    refresh();
    return {
        read: () => readGameLanguage(findMenu(), readCache) ?? localeRegistry.defaultId,
        refresh,
        dispose() {
            if (closed) return;
            closed = true;
            observer?.disconnect();
            page.removeEventListener('storage', onStorage);
            page.removeEventListener('load', onLoad);
        },
    };
}
