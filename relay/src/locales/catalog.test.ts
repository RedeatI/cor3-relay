import assert from 'node:assert/strict';
import test from 'node:test';
import { createCatalog, type MessageTemplate } from './catalog.ts';
import { createLocaleRegistry, localeRegistry, type LocaleMetadata } from './registry.ts';
import { uiCatalog } from './index.ts';

type TestLocale = 'en' | 'es' | 'es-419' | 'ar';
const locales = [
    { id: 'en', tag: 'en', formatTag: 'en-GB', direction: 'ltr', nativeName: 'English', shortLabel: 'EN', aliases: [] },
    { id: 'es', tag: 'es', formatTag: 'es-ES', direction: 'ltr', nativeName: 'Español', shortLabel: 'ES', aliases: [], fallback: 'en' },
    { id: 'es-419', tag: 'es-419', formatTag: 'es-MX', direction: 'ltr', nativeName: 'Español', shortLabel: 'LAT', aliases: ['es-MX'], fallback: 'es' },
    { id: 'ar', tag: 'ar', formatTag: 'ar-EG', direction: 'rtl', nativeName: 'العربية', shortLabel: 'AR', aliases: [], fallback: 'en' },
] as const satisfies readonly LocaleMetadata<TestLocale>[];
const registry = createLocaleRegistry<TestLocale>(locales, 'en');
const english: Record<'ready' | 'view' | 'items', MessageTemplate> = {
    ready: 'Ready',
    view: 'Viewing {name}',
    items: { count: 'count', forms: { one: '{count} item', other: '{count} items' } },
};

test('browser detection uses exact regional aliases before parent language and the default', () => {
    assert.equal(registry.detect(['sr-Latn', 'ES_mx']), 'es-419');
    assert.equal(registry.detect(['es-419-u-nu-latn', 'en-GB']), 'es-419');
    assert.equal(registry.detect(['es-AR']), 'es');
    assert.equal(registry.detect(['ar-EG']), 'ar');
    assert.equal(registry.detect(['unsupported', '***']), 'en');
    assert.equal(registry.resolve('es-MX'), undefined);
    assert.equal(registry.get('ar').direction, 'rtl');
});

test('partial packs use the fallback chain and the grammar of the selected template', () => {
    const catalog = createCatalog(registry, english, {
        es: { ready: 'Listo', view: 'Viendo {name}' },
        'es-419': { view: 'En pantalla: {name}' },
        ar: { items: { count: 'count', forms: { two: '{count} عنصران', other: '{count} عناصر' } } },
    });
    const name = 'FREEL_FF000001-0001 / ملف.eb52x {count}';
    assert.equal(catalog.format('es-419', 'view', { name }), 'En pantalla: ' + name);
    assert.equal(catalog.format('es-419', 'ready'), 'Listo');
    assert.equal(catalog.format('ar', 'view', { name }), 'Viewing ' + name);
    assert.equal(catalog.format('ar', 'items', { count: 2 }), new Intl.NumberFormat('ar-EG').format(2) + ' عنصران');
    assert.equal(catalog.format('es-419', 'items', { count: 1 }), '1 item');
});

test('catalog validation rejects placeholder drift, malformed source, unknown keys and ambiguous locales', () => {
    assert.throws(() => createCatalog(registry, english, { es: { view: 'Viendo {nombre}' } }), /Placeholder mismatch/);
    assert.throws(() => createCatalog(registry, { ...english, view: 'Viewing {name' }, {}), /Invalid message/);
    const stale = { ready: 'Listo', obsolete: 'Obsoleto' };
    assert.throws(() => createCatalog(registry, english, { es: stale }), /Unknown message/);
    assert.throws(() => createLocaleRegistry<TestLocale>([
        locales[0], { ...locales[1], fallback: 'es-419' }, locales[2],
    ], 'en'), /Invalid fallback chain/);
    assert.throws(() => createLocaleRegistry<TestLocale>([
        ...locales, { ...locales[0], id: 'en', tag: 'en-US' },
    ], 'en'), /Invalid locale registry/);
    assert.throws(() => createLocaleRegistry<TestLocale>([
        locales[0], { ...locales[1], aliases: ['en'] },
    ], 'en'), /Conflicting locale alias/);
    assert.throws(() => createLocaleRegistry<TestLocale>([
        { ...locales[0], extensionLocale: 'en' }, { ...locales[1], extensionLocale: 'en' },
    ], 'en'), /duplicate extension locale/);
    assert.equal(createLocaleRegistry<TestLocale>([
        ...locales.slice(0, 2), { ...locales[2]!, extensionLocale: 'es_419' },
    ], 'en').get('es-419').extensionLocale, 'es_419');
});

test('the seven game locales each use their own interface and numeric formatting', () => {
    const titles = { en: 'Tasks', ru: 'Задания', de: 'Aufträge', ja: '依頼', zh: '任务', fr: 'Missions', es: 'Tareas' };
    assert.deepEqual(localeRegistry.locales.map(locale => locale.id), Object.keys(titles));
    for (const { id } of localeRegistry.locales) assert.equal(uiCatalog.format(id, 'c3.tabs.tasks'), titles[id]);
    assert.deepEqual([1, 2, 5].map(count => uiCatalog.format('ru', 'popup.lootItemCount', { count })), [
        'Добыча (1 предмет)', 'Добыча (2 предмета)', 'Добыча (5 предметов)',
    ]);
    assert.equal(uiCatalog.format('ja', 'popup.lootItemCount', { count: 5 }), '戦利品（5個）');
    assert.equal(localeRegistry.detect(['it-IT']), 'en');
});
