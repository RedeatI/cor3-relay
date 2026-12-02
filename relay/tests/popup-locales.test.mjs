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

test('the settings drawer label follows both its open state and live game language', () => {
    const sandbox = vm.createContext({});
    vm.runInContext(read('ui-language.js'), sandbox);
    const language = sandbox.Cor3UiLanguageFactory.create('en');
    const attrs = new Map([['data-i18n-key', 'popup.showToggles']]);
    let click;
    const button = {
        nodeType: 1, children: [], childNodes: [], textContent: '',
        closest: () => null,
        getAttribute: key => attrs.get(key),
        setAttribute: (key, value) => attrs.set(key, value),
        addEventListener: (event, listener) => {
            assert.equal(event, 'click');
            click = listener;
        },
    };
    const drawer = { style: { display: 'none' } };
    Object.assign(sandbox, {
        togglesShowMoreBtn: button,
        togglesBody: drawer,
        setPopupMessage: (element, key, values) => language.setMessage(element, key, values),
    });
    language.observe(button);
    const popup = read('popup.js');
    vm.runInContext(popup.slice(popup.indexOf('  function initTogglesShowMore'), popup.indexOf('  function initSettingsLoad')), sandbox);
    sandbox.initTogglesShowMore();
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    click();
    for (const locale of ['de', 'ja', 'en']) {
        language.useGameLanguage(locale);
        assert.equal(button.textContent, language.message('popup.hideToggles'));
        assert.equal(button.getAttribute('aria-expanded'), 'true');
        assert.equal(drawer.style.display, '');
    }
    click();
    language.useGameLanguage('fr');
    assert.equal(button.textContent, language.message('popup.showToggles'));
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    assert.equal(drawer.style.display, 'none');
    language.dispose();
});

test('daily check repaint reformats the cached date and drops hidden or expired schedules', () => {
    const sandbox = vm.createContext({});
    vm.runInContext(read('ui-language.js'), sandbox);
    const language = sandbox.Cor3UiLanguageFactory.create('en');
    const schedule = {
        nodeType: 1, children: [], childNodes: [], style: {}, textContent: '',
        closest: () => null, getAttribute: () => null,
    };
    const toggle = { checked: true };
    let now = Date.UTC(2026, 11, 2, 1, 30);
    const nextCheckAt = now + 15 * 60_000;
    Object.assign(sandbox, {
        Date: class extends Date { static now() { return now; } },
        popupLanguage: language,
        dailyHackSchedule: schedule,
        autoDailyHackToggle: toggle,
        popupLocaleTag: () => language.locale().formatTag,
        setPopupMessage: (element, key, values) => language.setMessage(element, key, values),
        onLangChange: fn => language.onChanged(fn),
    });
    language.observe(schedule);
    const popup = read('popup.js');
    vm.runInContext(popup.slice(popup.indexOf('  let dailyHackScheduleValue'), popup.indexOf('  function updateBackgroundStatus')), sandbox);
    sandbox.renderDailyHackSchedule(nextCheckAt);
    for (const locale of ['en', 'zh', 'fr', 'de', 'es', 'ja', 'ru', 'en']) {
        language.useGameLanguage(locale);
        const time = new Date(nextCheckAt).toLocaleString(language.locale().formatTag);
        assert.equal(schedule.style.display, 'block');
        assert.ok(schedule.textContent.includes(time));
        assert.equal(schedule.textContent, language.message('popup.nextAutoCheck', { time }));
    }
    sandbox.renderDailyHackSchedule('checking');
    language.useGameLanguage('fr');
    assert.equal(schedule.textContent, language.message('popup.checking'));
    assert.equal(schedule.style.display, 'block');
    sandbox.renderDailyHackSchedule(nextCheckAt);
    now = nextCheckAt;
    language.useGameLanguage('en');
    assert.equal(schedule.style.display, 'none');
    assert.equal(schedule.textContent, '');
    now -= 60_000;
    toggle.checked = false;
    sandbox.renderDailyHackSchedule(nextCheckAt);
    language.useGameLanguage('zh');
    assert.equal(schedule.style.display, 'none');
    assert.equal(schedule.textContent, '');
    language.dispose();
});
