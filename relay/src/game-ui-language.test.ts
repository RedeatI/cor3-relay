import assert from 'node:assert/strict';
import test from 'node:test';
import { followGameLanguageInPage, readGameLanguage } from './game-ui-language.ts';

function menu(title: string, selected: string[] = [], parentElement?: object): Element {
    return {
        parentElement,
        querySelector: () => ({ textContent: title }),
        querySelectorAll: () => selected.map(textContent => ({ textContent })),
    } as unknown as Element;
}

test('the selected game locale and localized title take precedence over the saved game locale', () => {
    const unread = () => assert.fail('The active game menu should be sufficient');
    const languages = [
        ['en', 'Language', 'English'], ['ru', 'Язык', 'Русский'], ['de', 'Sprache', 'Deutsch'],
        ['ja', '言語', '日本語'], ['zh', '语言', '中国人'], ['fr', 'Langue', 'Français'], ['es', 'Idioma', 'Español'],
    ] as const;
    for (const [id, title, option] of languages) {
        assert.equal(readGameLanguage(menu(id === 'en' ? '语言' : 'Language', [' ' + option + ' ']), unread), id);
        assert.equal(readGameLanguage(menu(title), unread), id);
    }
    assert.equal(readGameLanguage(menu('語言', ['繁體中文']), unread), 'zh');
    assert.equal(readGameLanguage(menu('Language', ['English', '中国人']), unread), 'en');
});

test('game cache is used during loading, with English fallback for unsupported or unreadable values', () => {
    const tags = [
        ['en', 'en-GB'], ['ru', 'ru-RU'], ['de', 'de-AT'], ['ja', 'ja'], ['zh', 'zh-CN'], ['zh', 'zh_Hans'],
        ['fr', ' fr-CA '], ['es', 'es_419'],
    ] as const;
    for (const [id, tag] of tags) assert.equal(readGameLanguage(null, () => tag), id);
    assert.equal(readGameLanguage(null, () => 'it-IT'), undefined);
    assert.equal(readGameLanguage(null, () => 'zh arbitrary'), undefined);
    assert.equal(readGameLanguage(null, () => { throw Error('Storage is unavailable'); }), undefined);
});

test('the page observer discovers and rebinds the menu, only publishing meaningful changes', (t) => {
    const updates: string[] = [];
    const watched = new Map<object, object>();
    const events = new Map<string, (event: { key?: string; isTrusted?: boolean }) => void>();
    const html = { lang: 'de' }, parent = { parentElement: html };
    let emit = () => {};
    let storage: string | null = null;
    let current: Element | null = null;
    let reads = 0;
    class FakeObserver {
        constructor(callback: () => void) { emit = callback; }
        observe(node: object, options: object) { watched.set(node, options); }
        disconnect() { watched.clear(); }
    }
    const previousObserver = globalThis.MutationObserver;
    globalThis.MutationObserver = FakeObserver as unknown as typeof MutationObserver;
    t.after(() => {
        if (previousObserver) globalThis.MutationObserver = previousObserver;
        else Reflect.deleteProperty(globalThis, 'MutationObserver');
    });
    const doc = {
        documentElement: html,
        querySelector(selector: string) {
            assert.match(selector, /^#app .*DesktopHeader.*LanguageSelect/);
            return current;
        },
    } as unknown as Document;
    const page = {
        localStorage: { getItem(key: string) { assert.equal(key, 'i18nextLng'); reads++; return storage; } },
        addEventListener: (event: string, handler: (event: { key?: string; isTrusted?: boolean }) => void) => events.set(event, handler),
        removeEventListener: (event: string) => events.delete(event),
    } as unknown as Window;
    const binding = followGameLanguageInPage(doc, page, language => updates.push(language));
    assert.equal(binding.read(), 'en');
    assert.deepEqual(watched.get(html), { childList: true, subtree: true });
    const before = reads;
    events.get('storage')?.({ key: 'locale' });
    assert.equal(reads, before);
    storage = 'zh';
    events.get('storage')?.({ key: 'i18nextLng' });
    assert.deepEqual(updates, ['zh']);
    current = menu('Language', [], parent);
    emit();
    assert.deepEqual(updates, ['zh', 'en']);
    assert.deepEqual(watched.get(parent), { childList: true });
    assert.deepEqual(watched.get(html), { childList: true });
    assert.deepEqual(watched.get(current), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
    emit();
    assert.deepEqual(updates, ['zh', 'en']);
    const oldMenu = current;
    current = menu('Language', ['中国人'], parent);
    emit();
    assert.deepEqual(updates, ['zh', 'en', 'zh']);
    assert.equal(watched.has(oldMenu), false);
    current = menu('Langue', [], parent);
    emit();
    assert.deepEqual(updates, ['zh', 'en', 'zh', 'fr']);
    events.get('load')?.({ isTrusted: false });
    assert.deepEqual(updates, ['zh', 'en', 'zh', 'fr']);
    events.get('load')?.({ isTrusted: true });
    assert.deepEqual(updates, ['zh', 'en', 'zh', 'fr', 'fr']);
    assert.equal(events.has('load'), false);
    storage = 'it';
    current = menu('Lingua', ['Italiano'], parent);
    emit();
    assert.equal(binding.read(), 'en');
    assert.deepEqual(updates, ['zh', 'en', 'zh', 'fr', 'fr', 'en']);
    binding.dispose();
    assert.deepEqual([...watched], []);
    assert.deepEqual([...events], []);
    current = menu('Sprache');
    emit();
    assert.deepEqual(updates, ['zh', 'en', 'zh', 'fr', 'fr', 'en']);
});
