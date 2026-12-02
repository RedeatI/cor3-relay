import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { popupLanguageFixture } from './popup-language-fixture.mjs';

const source = readFileSync(new URL('../extension/popup.js', import.meta.url), 'utf8');
const versionUi = source.slice(
    source.indexOf('  // src/popup/fork-config.js'),
    source.indexOf('  async function displayVersionInfo('),
);
const latestUrl = 'https://api.github.com/repos/RedeatI/cor3-relay/releases/latest';
const release = {
    tag_name: 'v2.3.8-relay',
    draft: false,
    prerelease: false,
    html_url: 'https://example.invalid/untrusted-url',
};

function ok(payload = release) {
    return { ok: true, status: 200, json: async () => payload };
}

function fixture(installed, fetchRelease, inChinese = false, versionName) {
    const calls = [];
    const errors = [];
    let languageChanged;
    const button = {
        disabled: false,
        addEventListener(type, handler) {
            assert.equal(type, 'click');
            this.click = handler;
        },
    };
    const result = {
        style: {},
        textContent: '',
        children: [],
        setAttribute(name, value) { this[name] = value; },
        replaceChildren(...nodes) {
            this.children = nodes;
            this.textContent = nodes.map(node => node.textContent).join('');
        },
    };
    vm.runInNewContext(versionUi, {
        AbortSignal,
        chrome: { runtime: { getManifest: () => ({ version: installed, version_name: versionName }) } },
        document: {
            getElementById: id => ({ checkUpdateBtn: button, updateResult: result })[id],
            createTextNode: textContent => ({ textContent }),
            createElement: tagName => ({ tagName, textContent: '' }),
        },
        ...popupLanguageFixture(() => inChinese ? 'zh' : 'en'),
        onLangChange: callback => { languageChanged = callback; },
        cor3LogError: (_scope, error) => errors.push(error),
        fetch: (url, options) => {
            calls.push({ url, options });
            return fetchRelease();
        },
    });
    return {
        button, result, calls, errors,
        changeLanguage(isChinese) {
            inChinese = isChinese;
            languageChanged();
        },
    };
}

test('update check reads the latest published Relay release and renders a same-repo link', async () => {
    const f = fixture('2.3.4', async () => ok());
    await f.button.click();
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].url, latestUrl);
    assert.equal(f.calls[0].options.credentials, 'omit');
    assert.ok(f.calls[0].options.signal instanceof AbortSignal);
    assert.equal(f.result.role, 'status');
    assert.match(f.result.textContent, /Update available.*Installed v2\.3\.4 \/ Public v2\.3\.8/);
    const link = f.result.children.find(node => node.tagName === 'a');
    assert.equal(link.href, 'https://github.com/RedeatI/cor3-relay/releases/tag/v2.3.8-relay');
    assert.equal(link.rel, 'noopener noreferrer');
    assert.equal(f.button.disabled, false);
});

test('the local preview newer than the public release differs from an equal release', async () => {
    const newer = fixture('2.3.12', async () => ok(), true);
    await newer.button.click();
    assert.match(newer.result.textContent, /已安装版本高于公开发行版.*已安装 v2\.3\.12 \/ 公开版 v2\.3\.8/);
    const equal = fixture('2.3.8', async () => ok());
    await equal.button.click();
    assert.match(equal.result.textContent, /Installed version matches the public release/);
});

test('the beta display name is preserved and the equal-number stable release is offered as an update', async () => {
    const olderPublic = fixture('2.4.0', async () => ok(), false, '2.4-beta');
    await olderPublic.button.click();
    assert.match(olderPublic.result.textContent, /Installed version is newer.*Installed v2\.4-beta \/ Public v2\.3\.8/);
    const stable = fixture('2.4.0', async () => ok({ ...release, tag_name: 'v2.4.0-relay' }), false, '2.4-beta');
    await stable.button.click();
    assert.match(stable.result.textContent, /Update available.*Installed v2\.4-beta \/ Public v2\.4\.0/);
    const stableWithBrowserRevision = fixture('2.4.1.1', async () => ok({ ...release, tag_name: 'v2.4.0-relay' }), false, '2.4.0');
    await stableWithBrowserRevision.button.click();
    assert.match(stableWithBrowserRevision.result.textContent, /Installed version matches the public release/);
});

test('changing locale translates the result without repeating the network request', async () => {
    const f = fixture('2.3.8', async () => ok());
    await f.button.click();
    f.changeLanguage(true);
    assert.match(f.result.textContent, /已安装版本与公开发行版一致/);
    assert.equal(f.result.children.find(node => node.tagName === 'a').textContent, '查看公开发行版');
    assert.equal(f.calls.length, 1);
});

test('failed or invalid responses never show a successful check', async () => {
    const failures = [
        async () => { throw new DOMException('timeout', 'TimeoutError'); },
        async () => ({ ok: false, status: 503 }),
        async () => ok({ ...release, tag_name: 'v2.3.8-relay/other' }),
        async () => ok({ ...release, prerelease: true }),
        async () => ok({ ...release, draft: true }),
    ];
    for (const fetchRelease of failures) {
        const f = fixture('2.3.12', fetchRelease);
        await f.button.click();
        assert.match(f.result.textContent, /Could not verify the public release/);
        assert.ok(!f.result.children.some(node => node.tagName === 'a'));
        assert.equal(f.errors.length, 1);
        assert.equal(f.button.disabled, false);
    }
});

test('a pending check suppresses duplicate clicks and allows retry after throttling', async () => {
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    const f = fixture('2.3.12', () => pending, true);
    const check = f.button.click();
    assert.equal(f.button.disabled, true);
    assert.match(f.result.textContent, /正在检查 GitHub 发行版/);
    await f.button.click();
    assert.equal(f.calls.length, 1);
    finish({ ok: false, status: 429 });
    await check;
    assert.match(f.result.textContent, /GitHub 暂时拒绝更新查询/);
    assert.equal(f.button.disabled, false);
    await f.button.click();
    assert.equal(f.calls.length, 2);
});
