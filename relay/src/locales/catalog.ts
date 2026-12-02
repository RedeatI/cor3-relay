import type { createLocaleRegistry } from './registry.ts';

type PluralCategory = ReturnType<Intl.PluralRules['select']>;
type PluralTemplate = {
    readonly count: string;
    readonly forms: Readonly<Partial<Record<PluralCategory, string>> & { other: string }>;
};
export type MessageTemplate = string | PluralTemplate;
export type MessageValues = Readonly<Record<string, string | number>>;
type Pack<Key extends string> = Readonly<Partial<Record<Key, MessageTemplate>>>;
const placeholder = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;
const variable = /^[a-zA-Z][a-zA-Z0-9_]*$/;
const categories = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);

function signature(entry: MessageTemplate): string {
    const parameters = new Set<string>();
    const templates = typeof entry === 'string' ? [entry] : Object.entries(entry.forms).map(([category, template]) => {
        if (!categories.has(category)) throw new Error(`Invalid plural category: ${category}`);
        return template;
    });
    if (typeof entry !== 'string') {
        if (!variable.test(entry.count) || !Object.hasOwn(entry.forms, 'other')) throw new Error('Invalid plural template');
        parameters.add(entry.count);
    }
    for (const text of templates) {
        if (typeof text !== 'string' || !text.trim() || /[{}]/.test(text.replace(placeholder, ''))) {
            throw new Error('Invalid message or placeholder');
        }
        for (const match of text.matchAll(placeholder)) parameters.add(match[1]!);
    }
    return [...parameters].sort().join(',');
}

export function createCatalog<Id extends string, Key extends string>(
    registry: ReturnType<typeof createLocaleRegistry<Id>>,
    base: Readonly<Record<Key, MessageTemplate>>,
    translations: Readonly<Partial<Record<NoInfer<Id>, Pack<NoInfer<Key>>>>>,
) {
    const keys = Object.keys(base) as Key[];
    const signatures = new Map(keys.map(key => [key, signature(base[key])]));
    for (const id of Object.keys(translations)) {
        const locale = registry.resolve(id);
        const pack = locale && translations[locale];
        if (!pack || locale === registry.defaultId) throw new Error(`Unexpected translation pack: ${id}`);
        for (const key of Object.keys(pack) as Key[]) {
            if (!signatures.has(key)) throw new Error(`Unknown message: ${id}/${key}`);
            if (signature(pack[key]!) !== signatures.get(key)) throw new Error(`Placeholder mismatch: ${id}/${key}`);
        }
    }
    const plurals = new Map<Id, Intl.PluralRules>();
    const numbers = new Map<Id, Intl.NumberFormat>();
    return Object.freeze({
        has: (key: string): key is Key => Object.hasOwn(base, key),
        format(id: Id, key: Key, values: MessageValues = {}): string {
            if (!Object.hasOwn(base, key)) return key;
            let entry = base[key], sourceLocale = registry.defaultId;
            for (const candidate of registry.chain(id)) {
                const pack = translations[candidate];
                if (!pack || !Object.hasOwn(pack, key)) continue;
                entry = pack[key]!;
                sourceLocale = candidate;
                break;
            }
            function plural(template: PluralTemplate): string {
                const count = Object.hasOwn(values, template.count) ? values[template.count] : undefined;
                if (typeof count !== 'number' || !Number.isFinite(count)) return template.forms.other;
                let rules = plurals.get(sourceLocale);
                if (!rules) {
                    rules = new Intl.PluralRules(registry.get(sourceLocale).formatTag);
                    plurals.set(sourceLocale, rules);
                }
                return template.forms[rules.select(count)] ?? template.forms.other;
            }
            const text = typeof entry === 'string' ? entry : plural(entry);
            return text.replace(placeholder, (original: string, name: string) => {
                if (!Object.hasOwn(values, name)) return original;
                const value = values[name];
                if (typeof value === 'string') return value;
                if (typeof value !== 'number' || !Number.isFinite(value)) return original;
                let formatter = numbers.get(id);
                if (!formatter) {
                    formatter = new Intl.NumberFormat(registry.get(id).formatTag);
                    numbers.set(id, formatter);
                }
                return formatter.format(value);
            });
        },
    });
}
