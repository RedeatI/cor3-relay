export interface LocaleMetadata<Id extends string = string> {
    readonly id: Id;
    readonly tag: string;
    readonly formatTag: string;
    readonly direction: 'ltr' | 'rtl';
    readonly nativeName: string;
    readonly shortLabel: string;
    readonly aliases: readonly string[];
    readonly extensionLocale?: string;
    readonly fallback?: Id;
}

function browserTag(value: string): string | undefined {
    try {
        return new Intl.Locale(value.trim().replaceAll('_', '-')).baseName.toLowerCase();
    } catch {
        return undefined;
    }
}

export function createLocaleRegistry<Id extends string>(entries: readonly LocaleMetadata<Id>[], defaultId: Id) {
    const locales = Object.freeze(entries.map(entry => Object.freeze({ ...entry, aliases: Object.freeze([...entry.aliases]) })));
    const byId = new Map(locales.map(entry => [entry.id, entry]));
    if (byId.size !== locales.length || !byId.has(defaultId) || byId.get(defaultId)?.fallback) {
        throw new Error('Invalid locale registry or default language');
    }
    const detection = new Map<string, Id>();
    const extensionLocales = new Set<string>();
    for (const entry of locales) {
        if (!entry.nativeName.trim() || !entry.shortLabel.trim() || !browserTag(entry.formatTag) ||
            (entry.direction !== 'ltr' && entry.direction !== 'rtl')) {
            throw new Error(`Invalid locale metadata: ${entry.id}`);
        }
        if (entry.extensionLocale) {
            if (!/^[a-z]{2,3}(?:_(?:[A-Z]{2}|[0-9]{3}))?$/.test(entry.extensionLocale) || extensionLocales.has(entry.extensionLocale)) {
                throw new Error(`Invalid or duplicate extension locale: ${entry.id}`);
            }
            extensionLocales.add(entry.extensionLocale);
        }
        for (const alias of [entry.id, entry.tag, ...entry.aliases]) {
            const normalized = browserTag(alias);
            if (!normalized) throw new Error(`Invalid locale tag: ${alias}`);
            const owner = detection.get(normalized);
            if (owner && owner !== entry.id) throw new Error(`Conflicting locale alias: ${alias}`);
            detection.set(normalized, entry.id);
        }
    }
    const chains = new Map<Id, readonly Id[]>();
    for (const entry of locales) {
        const chain: Id[] = [];
        let current = entry.id;
        while (true) {
            const metadata = byId.get(current);
            if (!metadata || chain.includes(current)) throw new Error(`Invalid fallback chain: ${entry.id}`);
            chain.push(current);
            if (current === defaultId) break;
            current = metadata.fallback ?? defaultId;
        }
        chains.set(entry.id, Object.freeze(chain));
    }
    function matchTag(value: string): Id | undefined {
        let tag = browserTag(value);
        while (tag) {
            const match = detection.get(tag);
            if (match) return match;
            const limit = tag.lastIndexOf('-');
            tag = limit < 0 ? undefined : tag.slice(0, limit);
        }
        return undefined;
    }
    return Object.freeze({
        locales,
        defaultId,
        get: (id: Id) => byId.get(id) ?? byId.get(defaultId)!,
        resolve(value: unknown): Id | undefined {
            return typeof value === 'string' && byId.has(value as Id) ? value as Id : undefined;
        },
        matchTag,
        detect(languages: readonly string[]): Id {
            for (const language of languages) {
                const match = matchTag(language);
                if (match) return match;
            }
            return defaultId;
        },
        chain: (id: Id) => chains.get(id) ?? chains.get(defaultId)!,
    });
}

const entries = [
    { id: 'en', tag: 'en', formatTag: 'en-GB', direction: 'ltr', nativeName: 'English', shortLabel: 'EN', aliases: [], extensionLocale: 'en' },
    { id: 'ru', tag: 'ru', formatTag: 'ru-RU', direction: 'ltr', nativeName: 'Русский', shortLabel: 'RU', aliases: [], extensionLocale: 'ru', fallback: 'en' },
    { id: 'de', tag: 'de', formatTag: 'de-DE', direction: 'ltr', nativeName: 'Deutsch', shortLabel: 'DE', aliases: [], extensionLocale: 'de', fallback: 'en' },
    { id: 'ja', tag: 'ja', formatTag: 'ja-JP', direction: 'ltr', nativeName: '日本語', shortLabel: 'JA', aliases: [], extensionLocale: 'ja', fallback: 'en' },
    { id: 'zh', tag: 'zh-CN', formatTag: 'zh-CN', direction: 'ltr', nativeName: '简体中文', shortLabel: 'CN', aliases: [], extensionLocale: 'zh_CN', fallback: 'en' },
    { id: 'fr', tag: 'fr', formatTag: 'fr-FR', direction: 'ltr', nativeName: 'Français', shortLabel: 'FR', aliases: [], extensionLocale: 'fr', fallback: 'en' },
    { id: 'es', tag: 'es', formatTag: 'es-ES', direction: 'ltr', nativeName: 'Español', shortLabel: 'ES', aliases: [], extensionLocale: 'es', fallback: 'en' },
] as const satisfies readonly LocaleMetadata[];

export type Language = typeof entries[number]['id'];
export const localeRegistry = createLocaleRegistry<Language>(entries, 'en');
