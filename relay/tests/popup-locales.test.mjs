import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = name => readFileSync(new URL('../extension/' + name, import.meta.url), 'utf8');
const files = ['popup.html', 'popup.js', 'expedition-popup.js'];
const input = files.map(read).join('\n');
const keys = new Set([...input.matchAll(/["'](popup\.[A-Za-z][\w.]*)["']/g)].map(match => match[1]));
for (const filename of ['popup.js', 'popup.css']) keys.delete(filename);

test('toolbar static and composed messages resolve in both supported languages', () => {
    const sandbox = vm.createContext({});
    vm.runInContext(read('ui-language.js'), sandbox);
    assert.ok(keys.size > 400);
    for (const locale of ['en', 'zh']) {
        const language = sandbox.Cor3UiLanguageFactory.create(locale);
        assert.equal(language.get(), locale);
        for (const key of keys) assert.notEqual(language.message(key), key, `${locale} ${key}`);
        const detail = 'FREEL_FF000001-0001 / config.ab52p';
        assert.ok(language.message('popup.masterSaveUnconfirmed', { detail }).includes(detail));
        assert.ok(language.message('popup.jobsResetRemaining', { remaining: '01:23:45' }).includes('01:23:45'));
        language.dispose();
    }
});

test('toolbar uses only catalog markup and keeps the installed version literal', () => {
    assert.doesNotMatch(input, /data-i18n-(?:title-)?(?:en|zh)=/);
    assert.doesNotMatch(read('popup.js'), /\b(?:STATIC_ZH|ERROR_ZH|PHRASE_ZH|ERROR_PHRASES_ZH)\b|(?<![.\w])t\(/);
    assert.match(read('popup.html'), /id="centerVersion" data-language-raw>COR3 Relay · /);
    assert.doesNotMatch(read('popup.html'), /uiLanguage(?:Label|Settings|Notice)|data-ui-language/);
});
