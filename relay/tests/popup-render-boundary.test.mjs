import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { popupLanguageFixture } from './popup-language-fixture.mjs';

const read = file => readFileSync(new URL('../extension/' + file, import.meta.url), 'utf8');
const popup = read('popup.js');
const source = (text, first, last) => {
    const start = text.indexOf(first);
    const end = text.indexOf(last, start + first.length);
    assert.ok(start >= 0 && end > start);
    return text.slice(start, end);
};

test('toolbar consumes the shared locale, key formatter and change subscription without account or DOM translation setup', () => {
    let selected='zh-CN',subscribed;
    const calls=[];
    const context=vm.createContext({Cor3UiLanguage:{
        locale:()=>({formatTag:selected}),
        message:(key,values)=>{calls.push({key,values});return selected==='zh-CN' ? `更新于 ${values.minutes} 分钟前` : `Updated ${values.minutes}m ago`;},
        onChanged:callback=>{subscribed=callback;},
    }});
    vm.runInContext(source(popup, '  // src/popup/i18n.js', '  // src/popup/state.js')
        + source(popup, '  function formatTimeAgo(', '  function renderLastUpdated('), context);
    assert.equal(context.translateErrorText('Task failed for FREEL_FF000001-0001'),'Task failed for FREEL_FF000001-0001');
    assert.equal(context.popupLocaleTag(),'zh-CN');
    const callback=()=>{};
    context.onLangChange(callback);
    assert.equal(subscribed,callback);
    assert.equal(context.formatTimeAgo(Date.now()-15*60_000),'更新于 15 分钟前');
    assert.equal(calls[0].key,'popup.updatedMinutesAgo');
    assert.equal(calls[0].values.minutes,15);
    selected='en-US';
    assert.equal(context.popupLocaleTag(),'en-US');
    assert.equal(context.formatTimeAgo(Date.now()-15*60_000),'Updated 15m ago');
});

test('drone receipt text localizes after switching language and ignores superseded or foreign document acknowledgements', async () => {
    let language = 'en', resolveBinding;
    const notices = [];
    const context = vm.createContext({
        Cor3UiLanguage: { message: key => language + '/' + key },
        Cor3CenterUi: { pinnedBinding: () => new Promise(resolve => { resolveBinding = resolve; }) },
        droneWarning: { style: {}, set textContent(text){notices.push(text);} },
        document: {}, autoDroneToggle: null, autoDroneRepairToggle: null,
        renderDrone() {}, renderDroneActive() {},
    });
    vm.runInContext(
        source(popup, '  // src/popup/i18n.js', '  // src/popup/state.js') +
        'let currentLaunchReceipt = null;' +
        source(popup, '  var _droneSettings =', '  function readActiveDroneMissionId('),
        context
    );
    await context.applyDroneWarning('Outcome unconfirmed');
    assert.match(notices.at(-1), /en\/popup.droneOutcomeUnconfirmed/);
    const foreign = context.applyDroneWarning({code:'drone-launch-confirmed',documentId:'older',at:1,missionId:'flight'});
    resolveBinding({documentId:'current'});
    await foreign;
    assert.equal(notices.at(-1),'');
    const foreignTimeout = context.applyDroneWarning({code:'drone-outcome-unconfirmed',documentId:'older',at:1});
    resolveBinding({documentId:'current'});
    await foreignTimeout;
    assert.equal(notices.at(-1),'');
    const currentTimeout = context.applyDroneWarning({code:'drone-outcome-unconfirmed',documentId:'current',at:1});
    resolveBinding({documentId:'current'});
    await currentTimeout;
    assert.match(notices.at(-1), /en\/popup.droneOutcomeUnconfirmed/);
    const superseded = context.applyDroneWarning({code:'drone-launch-confirmed',documentId:'current',at:1,missionId:'flight'});
    await context.applyDroneWarning({code:'drone-rate-limited'});
    resolveBinding({documentId:'current'});
    await superseded;
    assert.match(notices.at(-1), /en\/popup.droneRateLimited/);
    const current = context.applyDroneWarning({code:'drone-launch-confirmed',documentId:'current',at:1,missionId:'flight'});
    resolveBinding({documentId:'current'});
    await current;
    assert.equal(notices.at(-1),'en/popup.droneLaunchConfirmedRefreshing');
    language='fr';
    context.applySettingsToUi({paused:true});
    assert.match(notices.at(-1), /fr\/popup.droneLaunchConfirmedRefreshing fr\/popup.dronePausedResume/);
});

test('already rendered empty market hints follow the game locale on the same DOM nodes', () => {
    const document = { createElement(tag) {
        return {
            tag, nodeType: 1, textContent: '', children: [],
            get childNodes() { return this.children; },
            closest: () => null,
            getAttribute: () => null,
            appendChild(node) { this.children.push(node); },
        };
    } };
    const context = vm.createContext({ document });
    vm.runInContext(read('ui-language.js'), context);
    const language = context.Cor3UiLanguageFactory.create();
    context.Cor3UiLanguage = language;
    vm.runInContext(source(popup, '  // src/popup/i18n.js', '  // src/popup/state.js')
        + source(popup, '  function _noData(', '  function _clearEl('), context);
    const banner = context._noData(
        ['popup.noMarketDataAvailable', 'No market data available.'],
        ['popup.makeSureYouHaveTheCor3GgTab', 'Make sure you have the cor3.gg tab open.'],
    );
    language.observe(banner);
    const [empty, newline, hint] = banner.children;
    assert.equal(newline.tag, 'br');
    assert.equal(empty.textContent, 'No market data available.');
    assert.equal(hint.textContent, 'Make sure you have the cor3.gg tab open.');
    language.useGameLanguage('fr');
    assert.equal(empty.textContent, 'Aucune donnée de marché disponible.');
    assert.equal(hint.textContent, 'Vérifiez que l’onglet cor3.gg est ouvert.');
    assert.deepEqual(banner.children, [empty, newline, hint]);
});

function popupFixture(data, render, locale = 'en-GB', lookup = () => null) {
    const node = { querySelector: lookup, querySelectorAll: () => [], classList: { add() {} }, addEventListener() {}, focus() {} };
    const context = vm.createContext({
        ...popupLanguageFixture(),
        popupLocaleTag: () => locale,
        URL,
        node,
        data,
        zoomList: {},
        t: en => en,
        document: { getElementById: id => id.startsWith('cleanup') ? null : node },
    });
    vm.runInContext(read('loadout-details.js'), context);
    vm.runInContext(read('job-batch.js'), context);
    vm.runInContext(
        source(popup, '  function _clearEl(', '  function _setTrustedMarkup(')
            + 'function _setTrustedMarkup(store, markup) { store.markup = markup; }'
            + render,
        context,
    );
    return node.markup;
}

const renderMarketFixture = source(popup, '  function marketJobRows(', '  function renderMarket(')
    + '\nrenderMarketInto(node, data, "Market-1", "home");';

test('market item details encode cached text and restrict image sources', () => {
    const render = source(popup, '  function showMarketInfoPopup(', '  function renderMarketInto(')
        + '\nshowMarketInfoPopup(data);';
    const details = {
        name: 'Series <A "B"> & tools',
        description: "Owner's notes",
        specs: { '<testKey>': 'Range < 42' },
        image: 'https://cdn.cor3.gg/assets/catalog.png?temporary=1',
    };
    const markup = popupFixture({ category: 'TOOLS', details }, render);
    assert.ok(markup.includes('SERIES &lt;A &quot;B&quot;&gt; &amp; TOOLS'));
    assert.ok(markup.includes('Owner&#39;s notes'));
    assert.ok(markup.includes('Range &lt; 42'));
    assert.ok(markup.includes('src="https://cdn.cor3.gg/assets/catalog.png"'));
    assert.doesNotMatch(markup, /temporary=|<A\s/);
    assert.doesNotMatch(popupFixture({ category: 'TOOLS', details: { ...details, image: 'https://assets.example/catalog.png' } }, render), /<img/);
});

test('market rows encode reserved category data, item IDs and cached job names', () => {
    const markup = popupFixture({
        market: {},
        lots: [{ category: '__proto__', id: 'lot "1"', details: { name: 'Tools <A> & spare' } }],
        jobs: [{ name: 'Inspection <A>', relatedServers: [{ serverName: "Team's locker" }] }],
    }, renderMarketFixture);
    assert.ok(markup.includes('home_mitem_lot &quot;1&quot;'));
    assert.ok(markup.includes('Tools &lt;A&gt; &amp; spare'));
    assert.ok(markup.includes('Inspection &lt;A&gt;'));
    assert.ok(markup.includes('Team&#39;s locker'));
});

test('market popup separates a large job history and loads it only when opened', () => {
    const rows = {};
    const more = { hidden: true, addEventListener(type, listener) { this[type] = listener; } };
    const history = {
        open: false,
        querySelector: selector => selector === '.market-job-history-rows' ? rows : more,
        addEventListener(type, listener) { this[type] = listener; },
    };
    let lookupCount = 0;
    const data = {
        market: { id: 'core' },
        jobs: [{ id: 'open', name: 'File Decryption' }, { id: 'accepted', name: 'File Decryption' }],
        recentJobs: [
            { id: 'accepted', name: 'File Decryption', status: 'TAKEN' },
            { id: 'ready', name: 'File Decryption', status: 'TAKEN', canComplete: true, expiresAt: '2000-01-01' },
            ...Array.from({ length: 82 }, (_, id) => ({ id: 'history-' + id, name: 'Old decryption', status: 'FAILED' })),
        ],
    };
    const markup = popupFixture(data, renderMarketFixture, 'en-GB', selector =>
        selector === '.market-job-history' && ++lookupCount > 1 ? history : null);
    assert.match(markup, /Current jobs<\/span> \(3\)/);
    assert.match(markup, /Job history<\/span> \(82\)/);
    assert.match(markup, />Accepted</);
    assert.match(markup, />Ready to turn in</);
    assert.equal((markup.match(/>File Decryption</g) || []).length, 3);
    assert.doesNotMatch(markup, /Old decryption|IN PROGRESS/);
    assert.equal(rows.markup, undefined);

    history.open = true;
    history.toggle();
    assert.equal((rows.markup.match(/>Old decryption</g) || []).length, 15);
    assert.equal(more.hidden, false);
    for (let i = 0; i < 5; i++) more.click();
    assert.equal((rows.markup.match(/>Old decryption</g) || []).length, 82);
    assert.equal(more.hidden, true);

    const expanded = {...history, querySelectorAll: () => ({ length: 30 })};
    let renders = 0;
    const refreshed = popupFixture(data, renderMarketFixture, 'en-GB', selector =>
        selector === '.market-job-history' ? (++renders === 1 ? expanded : history) : null);
    assert.match(refreshed, /market-job-history" open data-relay-restored/);
    assert.equal((rows.markup.match(/>Old decryption</g) || []).length, 30);
    more.click();
    assert.equal((rows.markup.match(/>Old decryption</g) || []).length, 45);
});

test('market category labels support live translation and leave unknown groups as escaped game text', () => {
    const lots = ['HARDWARE', 'Software', 'ACCESS', '<new>'].map((category, id) => ({id, category, details: {}}));
    const markup = popupFixture({market: {}, lots}, renderMarketFixture);
    for (const name of ['Hardware', 'Software', 'Access']) {
        assert.ok(markup.includes('data-i18n-key="popup.category' + name + '">' + name + '</div>'));
    }
    assert.ok(markup.includes('class="market-category-title">&lt;new&gt;</div>'));
});

test('market jobs honor explicit outcomes, deadlines and market identity without editing the cached rows', () => {
    const context = vm.createContext({});
    vm.runInContext(read('job-batch.js'), context);
    vm.runInContext(source(popup, '  function marketJobRows(', '  function marketJobTable('), context);
    const data = {
        market: { id: 'core' },
        jobs: [
            { id: 'old-copy' }, { id: 'finished', isCompleted: true },
            { id: 'valid', deadline: '2026-12-09' }, { id: 'valid' },
        ],
        recentJobs: [
            { id: 'old-copy', status: 'FAILED' },
            { id: 'expired', status: 'TAKEN', expiresAt: '2026-12-07' },
            { id: 'foreign', marketId: 'other', status: 'TAKEN' },
        ],
    };
    const before = JSON.stringify(data);
    const { current, history } = context.marketJobRows(data, Date.parse('2026-12-08'));
    assert.deepEqual(Array.from(current, row => [row.job.id, row.status]), [['valid', 'available']]);
    assert.deepEqual(Array.from(history, row => [row.job.id, row.status]), [
        ['old-copy', 'failed'], ['expired', 'expired'], ['finished', 'completed'],
    ]);
    assert.equal(JSON.stringify(data), before);
});

test('market currencies use the game locale instead of the browser default', () => {
    const render = renderMarketFixture;
    const data = { market: {}, userCredits: 1234567, reputation: {
        level: 3, progress: 4999, requiredReputation: 5000, isLevelLocked: true, isMaxLevel: false,
    } };
    assert.match(popupFixture(data, render, 'de-DE'), /1\.234\.567/);
    assert.ok(popupFixture(data, render, 'fr-FR').includes(new Intl.NumberFormat('fr-FR').format(data.userCredits)));
    const markup = popupFixture(data, render, 'de-DE');
    assert.match(markup, /data-i18n-key="popup.marketReputationProgress"[^>]*>Progress<\/span> 4\.999 \/ 5\.000/);
    assert.match(markup, /data-i18n-title-key="c3.market.levelRestriction"/);
    assert.doesNotMatch(markup, /market-rank-locked|market-rank-max/);
    data.reputation.progress = 5000;
    assert.match(popupFixture(data, render), /market-rank-locked/);
    data.reputation.isMaxLevel = true;
    assert.match(popupFixture(data, render), /market-rank-max/);
    assert.doesNotMatch(popupFixture(data, render), /market-rank-locked|levelRestriction/);
    data.reputation = { level: 3, progress: null, requiredReputation: 5000, isLevelLocked: true };
    assert.doesNotMatch(popupFixture(data, render), /market-rank-locked|market-rep-fill|NaN/);
});

function marketPreviewFixture(language) {
    class Element {
        constructor(tag, text = '') {
            this.tag = tag;
            this.text = text;
            this.children = [];
            this.dataset = {};
            const classes = new Set();
            this.classList = { add: key => classes.add(key), remove: key => classes.delete(key), contains: key => classes.has(key) };
        }
        get isConnected() { return this.root || !!this.parent?.isConnected; }
        get textContent() { return this.text + this.children.map(child => child.textContent).join(''); }
        set textContent(value) { this.replaceChildren(); this.text = value; }
        focus() { this.focused = (this.focused || 0) + 1; }
        appendChild(child) { child.parent = this; this.children.push(child); }
        append(...children) { children.forEach(child => this.appendChild(child)); }
        insertBefore(child) { this.appendChild(child); }
        replaceChildren(...children) {
            this.children.forEach(child => { child.parent = null; });
            this.children = [];
            this.append(...children);
        }
        setAttribute() {}
        querySelector() { return null; }
        addEventListener() {}
    }
    const popupNode = new Element('div');
    popupNode.root = true;
    const closeButton = new Element('button');
    popupNode.querySelector = selector => selector === '.market-info-close' ? closeButton : null;
    const overlay = new Element('div');
    const reads = [], pending = [];
    const context = vm.createContext({
        ...popupLanguageFixture(() => language), URL, Node:Element, zoomList:{},
        t:(en,zh) => language === 'zh' ? zh : en,
        document: {
            getElementById: id => id === 'marketInfoPopup' ? popupNode : overlay,
            createElement: tag => new Element(tag),
            createTextNode: text => new Element('#text', text),
        },
        Cor3CenterStore: { get: keys => new Promise(resolve => reads.push({ keys, resolve })) },
        observeCenterRead: promise => pending.push(promise),
    });
    vm.runInContext(read('loadout-details.js'), context);
    vm.runInContext(
        source(popup, '  function _h(', '  function _setTrustedMarkup(')
        + 'function _setTrustedMarkup(node, markup) { node.replaceChildren(); node.markup = markup; }'
        + source(popup, '  async function showMarketFitPreview(', '  function renderMarketInto('), context,
    );
    return { popupNode, closeButton, overlay, reads, pending, open: context.showMarketInfoPopup };
}

test('market INFO opens a localized resource preview from one scoped cache read', async () => {
    const lot={category:'SOFTWARE',details:{name:'Editor',specs:[],consuming:{cpu_cores:[0, 1, 2]}}};
    const loadoutData={resources:{supply:{cpu_cores:6},demand:{cpu_cores:2}}};
    for (const [locale, title, label] of [['zh','配装预览','CPU 核心数'],['en','Loadout preview','CPU cores']]) {
        const {popupNode,reads,pending,open}=marketPreviewFixture(locale);
        open(lot);
        assert.equal(reads.length,1);
        assert.deepEqual([...reads[0].keys],['loadoutData','loadoutUpdatedAt','loadoutError']);
        reads[0].resolve({loadoutData,loadoutUpdatedAt:Date.now()});
        await pending[0];
        assert.match(popupNode.textContent,new RegExp(title));
        assert.match(popupNode.textContent,new RegExp(label));
        assert.match(popupNode.textContent,locale==='zh'?/配装缓存时间/:/Loadout cached at/);
        assert.match(popupNode.textContent,/1–24/);
        assert.equal(popupNode.children[0].children[1].dataset.fit,'within');
    }
});

test('a late loadout read never paints a different market item', async () => {
    const { popupNode, reads, pending, open }=marketPreviewFixture('en');
    open({category:'SOFTWARE',details:{name:'Editor',specs:[],consuming:{cpu_cores:[1,2]}}});
    open({category:'ACCESS',details:{serverName:'Market'}});
    reads[0].resolve(null);
    await pending[0];
    assert.equal(reads.length,1);
    assert.equal(popupNode.textContent,'');
});

test('market details accept keyboard close, retain focus in the dialog, and ignore closed preview replies',async()=>{
    const {popupNode,closeButton,overlay,reads,pending,open}=marketPreviewFixture('en');
    let returned=0,prevented=0;
    const trigger={isConnected:true,focus(){returned++;}};
    const software={category:'SOFTWARE',details:{name:'Editor',specs:[],consuming:{cpu_cores:[1,2]}}};
    open(software,trigger);
    assert.equal(closeButton.focused,1);
    popupNode.onkeydown({key:'Tab',preventDefault(){prevented++;}});
    assert.equal(closeButton.focused,2);
    popupNode.onkeydown({key:'Escape',preventDefault(){prevented++;},stopPropagation(){}});
    assert.equal(prevented,2);
    assert.equal(returned,1);
    assert.equal(overlay.onclick,null);
    assert.equal(popupNode.classList.contains('open'),false);
    reads[0].resolve(null);
    await pending[0];
    assert.doesNotMatch(popupNode.textContent,/Could not verify/);
    open(software,trigger);
    reads[1].resolve(null);
    await pending[1];
    assert.match(popupNode.textContent,/Could not verify the loadout cache/);
    closeButton.onclick();
    assert.equal(returned,2);
});

test('closing market details after a market refresh restores focus to the same market region',()=>{
    const {popupNode,open}=marketPreviewFixture('en');
    const trigger={isConnected:true,focus:()=>assert.fail('replaced trigger should not receive focus')};
    const marketRegion={isConnected:true,focus(){this.focused=true;}};
    open({category:'ACCESS',details:{serverName:'Market'}},trigger,marketRegion);
    trigger.isConnected=false;
    popupNode.onkeydown({key:'Escape',preventDefault(){},stopPropagation(){}});
    assert.equal(marketRegion.tabIndex,-1);
    assert.equal(marketRegion.focused,true);
});

for (const file of ['devtools-panel.js', 'devtools-log-viewer.js']) {
    test(file + ' keeps metadata and unknown log levels as text', () => {
        const context = vm.createContext({
            document: {
                createElement: tag => ({ tag, append(...children) { this.children = children; } }),
            },
        });
        vm.runInContext(source(read(file), '  const knownLogLevels', '  function stripSioPrefix(')
            + '\nconst level = {}; setLogLevel(level, \'Custom <Level>\');'
            + '\nconst warning = {}; setLogLevel(warning, "warn");'
            + '\nthis.result = [level, warning, metadata("Category", "Notes & guidelines", true)];', context);
        const [level, warning, category] = context.result;
        assert.equal(level.className, 'log-level info');
        assert.equal(level.textContent, 'CUSTOM <LEVEL>');
        assert.equal(warning.className, 'log-level warn');
        assert.equal(category.children[1].textContent, 'Notes & guidelines');
    });
}

function errorFixture(legacy, {withRedactor = true, unavailable = false} = {}) {
    const storage = {cor3_errors: legacy};
    const warnings = [];
    const context = vm.createContext({
        ...popupLanguageFixture(),
        Cor3CenterStore: {
            get: async () => {
                if (unavailable) throw Error('Bearer fixture-storage-secret');
                return {...storage};
            },
            appendError: async entry => {
                if (unavailable) throw Error('Bearer fixture-storage-secret');
                storage.cor3_errors = [...context.Cor3RunLog.errorRows(storage.cor3_errors).slice(-199), entry];
            },
        },
        console: {
            log: (...args) => warnings.push(...args.map(String)),
            warn: (...args) => warnings.push(...args.map(String)),
        },
    });
    if (withRedactor) vm.runInContext(read('run-log.js'), context);
    vm.runInContext(read('errors.js'), context);
    return {storage, warnings, context};
}

test('error storage scrubs legacy rows and new error details together', async () => {
    const f = errorFixture([{message: 'Bearer fixture-legacy-secret', context: {password: 'fixture-old-password'}}]);
    await vm.runInContext(
        "cor3LogError('fixture', new Error('request failed: token=fixture-new-secret'), {action:'cacheRead', clientSecret:'fixture-context-secret'})",
        f.context,
    );
    const stored = JSON.stringify(f.storage.cor3_errors);
    assert.doesNotMatch(stored, /fixture-(?:legacy|old|new|context)/);
    assert.match(stored, /request failed/);
    assert.match(stored, /cacheRead/);
    assert.equal(f.storage.cor3_errors.length, 2);
    assert.equal(f.storage.cor3_errors[1].source, 'fixture');
});

test('errors remain bounded and malformed historical values leave room for recent diagnostics', async () => {
    const f = errorFixture({unexpected: true});
    await vm.runInContext("cor3LogError('fixture', 'diagnostic kept')", f.context);
    assert.equal(f.storage.cor3_errors[0]?.message, 'diagnostic kept');
    f.storage.cor3_errors = Array.from({length: 210}, (_, index) => ({message: String(index)}));
    const rows = await vm.runInContext("cor3GetErrors()", f.context);
    assert.equal(rows.length, 200);
    assert.equal(rows[0].message, '10');
    assert.equal(rows.at(-1).message, '209');
});

test('popup error export uses the same scrubber on old storage and IndexedDB errors', async () => {
    const f = errorFixture([]);
    const code = source(popup, '      const mergedErrors', '      const payload');
    for (const indexed of [false, true]) {
        f.context.idbErrorLogs = indexed ? [{message: 'known failure; token=fixture-db-secret'}] : [];
        f.context.storageData = {cor3_errors: [{message: 'known failure; token=fixture-fallback-secret'}]};
        const rows = await vm.runInContext('(async()=>{' + code + 'return mergedErrors;})()', f.context);
        assert.equal(rows.length, 1);
        assert.match(rows[0].message, /known failure/);
        assert.doesNotMatch(rows[0].message, /fixture-/);
    }
});

test('a missing redactor or failed storage never passes raw errors to storage or console', async () => {
    for (const opts of [{withRedactor: false}, {unavailable: true}]) {
        const f = errorFixture([], opts);
        await vm.runInContext("cor3LogError('fixture', 'Bearer fixture-recent-secret')", f.context);
        assert.equal(f.storage.cor3_errors.length, 0);
        assert.doesNotMatch(f.warnings.join(' '), /fixture-/);
    }
});

function copyFixture({stored={}, indexed, execute, withRedactor=true}={}){
    const f=errorFixture([], {withRedactor});
    let click, copied;
    const button={dataset:{},addEventListener(_event,fn){click=fn;}};
    Object.assign(f.context,{
        copyAllLogsBtn:button,
        Cor3CenterStore:{get:async()=>stored},
        getCor3Tab:async()=>({id:1}),
        Cor3CenterUi:{execute:execute|| (async()=>[{result:indexed}])},
        chrome:{runtime:{getManifest:()=>({version:'fixture'})}},
        navigator:{clipboard:{writeText:async value=>{copied=value;}}},
        TextEncoder,
        setTimeout:()=>1,
        clearTimeout:()=>{},
    });
    vm.runInContext(source(popup,'  copyAllLogsBtn.addEventListener','  autoJobsStartBtn.addEventListener'),f.context);
    return { ...f, click:()=>click(), copied:()=>copied, payload:()=>JSON.parse(copied.replace(/^```json\n|\n```$/g,'')) };
}

test('toolbar all-log export scrubs every stored and IndexedDB category before copying',async()=>{
    const f=copyFixture({
        stored:{autoJobsDebugLogs:[null,{timestamp:'old',msg:'legacy token=fixture-stored-private'}],valuableDebugLogs:{notAnArray:true}},
        indexed:{
            ws:[{timestamp:'bad',direction:'received',message:'42["fixture",{"access_token":"fixture-ws-private"}]'}],
            autoValuable:[{message:'Cookie: fixture-value-private'}],
            errors:[{message:'error token=fixture-error-private'}],
            pageConsole:[{message:'Authorization: Bearer fixture-page-private'}],
            extConsole:[{message:'sid=fixture-ext-private sensitive'}],
        },
    });
    await f.click();
    assert.ok(f.copied());
    assert.doesNotMatch(f.copied(), /fixture-.*?-private/);
    const p=f.payload();
    assert.equal(p.autoJobSolverLogs.length,1);
    assert.match(p.autoJobSolverLogs[0].message,/legacy/);
    assert.equal(p.autoValuableSellerLogs.length,1);
    assert.equal(p.extensionErrors.length,1);
    assert.equal(p.wsLogs.length,1);
    assert.equal(p.pageConsoleLogs.length,1);
    assert.equal(p.extensionConsoleLogs.length,1);
});
test('toolbar export falls back on a blocked database and closes a late-open connection',async()=>{
    let closed=0;
    const f=copyFixture({
        stored:{autoJobsDebugLogs:[{msg:'stored diagnostics',timestamp:'invalid legacy date'}]},
        execute:async({func})=>[{result:await func()}],
    });
    f.context.indexedDB={
        open(){
            const request={};
            queueMicrotask(()=>{
                request.onblocked();
                request.result={close:()=>{closed++;}};
                request.onsuccess();
            });
            return request;
        },
    };
    await f.click();
    assert.equal(closed,1);
    assert.equal(f.payload().autoJobSolverLogs[0].message,'stored diagnostics');
    assert.deepEqual(f.payload().wsLogs,[]);
});

test('toolbar clipboard data preserves the newest rows and honors the actual UTF-8 limit',async()=>{
    const ws=Array.from({length:1800},(_,i)=>({
        message:'界'.repeat(2100)+' index '+i,
        timestamp:'malformed timestamp',
        direction:'received',
    }));
    const f=copyFixture({indexed:{ws}});
    await f.click();
    assert.ok(f.copied());
    assert.ok(new TextEncoder().encode(f.copied()).byteLength<=10*1024*1024);
    const kept=f.payload().wsLogs;
    assert.ok(kept.length<ws.length);
    assert.ok(kept.at(-1).message.endsWith(' index 1799'));
});

test('toolbar export never copies raw stored or indexed logs when its scrubber is unavailable',async()=>{
    const f=copyFixture({stored:{autoJobsDebugLogs:[{msg:'private fixture',timestamp:'old'}]},withRedactor:false});
    await f.click();
    assert.equal(f.copied(),undefined);
});

test('market expansion detects an unread cache without depending on the selected language',()=>{
 const popup=read('popup.js');
 const source=popup.slice(popup.indexOf('  function wireMarketToggle('),popup.indexOf('  wireMarketToggle("coreMarketToggle"'));
 const disclosure=()=>{
  const classes=new Set();
  return {classList:{contains:name=>classes.has(name),toggle(name){if(classes.has(name))classes.delete(name);else classes.add(name);}},
   addEventListener(_type,callback){this.activate=callback;}};
 };
 const toggle=disclosure(),body=disclosure(),container={innerText:'暂无市场缓存。',state:'missing',
  querySelector(selector){return selector==='[data-market-cache-missing]'&&this.state==='missing'?{}:null;}};
 const nodes={toggle,body,container};
 const context=vm.createContext({document:{getElementById:id=>nodes[id]}});
 vm.runInContext(source,context);
 let reads=0;
 context.wireMarketToggle('toggle','body','container',()=>reads++);
 toggle.activate();
 assert.equal(reads,1);
 toggle.activate();
 assert.equal(reads,1);
 container.innerText='No market data cached. Use Refresh to read it.';
 toggle.activate();
 assert.equal(reads,2);
 toggle.activate();
 container.state='available';
 toggle.activate();
 assert.equal(reads,2);
});

function clockNode({ className = '', id = '', textContent = '' } = {}, ...children) {
    let text = textContent;
    return {
        className, id, children, style: {}, dataset: {}, replacements: 0, writes: 0,
        get firstChild() { return this.children[0] ?? null; },
        get textContent() { return text || this.children.map(child => typeof child === 'string' ? child : child.textContent).join(''); },
        set textContent(value) { this.writes++; text = String(value); this.children = []; },
        appendChild(child) { this.children.push(child); },
        append(...children) { this.children.push(...children); },
        replaceChildren(...next) { this.replacements++; text = ''; this.children = next; },
        addEventListener(_event, handler) { this.handler = handler; },
    };
}
const findClockNode = (node, matches) => {
    if (typeof node !== 'object' || !node) return null;
    if (matches(node)) return node;
    for (const child of node.children) {
        const match = findClockNode(child, matches);
        if (match) return match;
    }
    return null;
};

test('market outage and maintenance descriptions use the active copy and keep server names literal', () => {
    const context = vm.createContext({
        ...popupLanguageFixture(() => 'zh'),
        Date: class extends Date { static now() { return Date.parse('2026-12-02T10:00:00Z'); } },
        _h: (_tag, fields, ...children) => clockNode(fields ?? {}, ...children),
    });
    vm.runInContext(source(popup, '  function marketUnavailableWarning(', '  function renderDarkMarket('), context);
    const output = context.marketUnavailableWarning('D4RK', '2026-12-02T10:09:01Z', '<RM7>');
    assert.equal(output.className, 'warning-banner');
    assert.match(output.textContent, /暂时无法连接 D4RK 市场服务器。 <RM7> · 维护中（约剩 10 分钟）/);
    assert.doesNotMatch(context.marketUnavailableWarning('SOYUZ').textContent, /维护/);
});

function specialistFixture(language) {
    const deferred = [];
    const element = clockNode();
    const context = vm.createContext({
        ...popupLanguageFixture(language),
        specialistTimerInfo: element, specialistClock: null, specialistReadRevision: 0,
        Date: class extends Date { static now() { return Date.parse('2026-12-02T10:00:00Z'); } },
        Cor3CenterStore: { get: keys => new Promise(resolve => deferred.push({ keys, resolve })) },
        document: { getElementById: id => findClockNode(element, node => node.id === id) },
        _h: (_tag, fields, ...children) => clockNode(fields ?? {}, ...children),
    });
    vm.runInContext(source(popup, '  function setClockText(', '  function formatTimeRemaining(')
        + source(popup, '  function clearSpecialistCard(', '  function renderInventory('), context);
    return { context, element, deferred, read: () => context.loadSpecialistTimers(),
        at: (offset = 0) => Date.parse('2026-12-02T10:00:00Z') + offset };
}

const specialistSnapshot = (isGrace, overrides = {}) => ({ specialists: [{
    specialistType: 'ENGINEER',
    temporary: [{ owned: true, expiresAt: '2026-12-02T10:05:00Z', gracePeriodEndAt: '2026-12-02T10:10:00Z',
        bonusSlots: 2, status: isGrace ? 'IN_GRACE' : 'ACTIVE', prices: [{ id: 'fixture-price', credits: 10 }], ...overrides }],
}] });

test('the first rental renewal label uses the current language and formats its price', async () => {
    const f = specialistFixture(() => 'zh');
    const pending = f.read();
    const prices = [{ id: 'fixture-price', credits: 12345 }];
    f.deferred[0].resolve({ specialistsData: specialistSnapshot(true, { prices }) });
    await new Promise(resolve => setImmediate(resolve));
    f.deferred[1].resolve({ stashData: { maxCapacity: 10, currentUsage: 12 } });
    await pending;
    const button = findClockNode(f.element.firstChild, node => node.id === 'stashExtendBtn');
    assert.equal(button.textContent, '续租（💰12,345）');
    assert.match(f.element.textContent, /租用栏位：2/);
});

test('specialist countdown reuses one card and the same button through 60 ticks', async () => {
    const f = specialistFixture();
    const pending = f.read();
    f.deferred[0].resolve({ specialistsData: specialistSnapshot(true) });
    await new Promise(resolve => setImmediate(resolve));
    f.deferred[1].resolve({ stashData: { maxCapacity: 10, currentUsage: 12 } });
    await pending;
    const card = f.element.firstChild;
    const button = findClockNode(card, node => node.id === 'stashExtendBtn');
    assert.ok(button);
    button.disabled = true;
    button.textContent = 'Extending...';
    for (let i = 1; i <= 60; i++) f.context.specialistClock(f.at(i * 1000));
    assert.equal(f.element.replacements, 1);
    assert.equal(f.element.firstChild, card);
    assert.equal(findClockNode(card, node => node.id === button.id), button);
    assert.equal(button.disabled, true);
    assert.equal(button.textContent, 'Extending...');
    assert.match(card.textContent, /Left time0h 9m 0s/);
    f.context.specialistClock(f.at(600000));
    assert.match(card.textContent, /Left timeExpired/);
    assert.equal(f.context.specialistClock, null);
    assert.equal(f.element.replacements, 1);
});

test('late specialist grace data cannot restore a superseded card or replace the active expiry clock', async () => {
    const f = specialistFixture();
    const old = f.read();
    f.deferred[0].resolve({ specialistsData: specialistSnapshot(true) });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.deferred[1].keys, 'stashData');
    const newest = f.read();
    f.deferred[2].resolve({ specialistsData: specialistSnapshot(false) });
    await newest;
    f.deferred[1].resolve({ stashData: { maxCapacity: 10, currentUsage: 12 } });
    await old;
    assert.match(f.element.textContent, /Expires in: 0h 5m 0s/);
    assert.doesNotMatch(f.element.textContent, /THE RENT HAS ENDED/);
    assert.equal(f.element.replacements, 1);
});

test('Daily cached display gets the rewards in one read and ignores superseded reward replies', async () => {
    const pendingReads = [];
    const context = vm.createContext({
        ...popupLanguageFixture(), state: {}, dailyTimerLine: clockNode(), dailyClaimed: clockNode(), dailyStreak: clockNode(),
        dailyDifficulty: clockNode(), dailyStreakBonus: clockNode(),
        Cor3CenterStore: { get: keys => new Promise(resolve => pendingReads.push({ keys, resolve })) },
    });
    vm.runInContext(source(popup, '  function setClockText(', '  function formatTimeRemaining(')
        + source(popup, '  function formatDailyCountdown(', '  async function fetchDailyOps(')
        + source(popup, '  async function loadCachedDailyOps(', '  function initDailyOps('), context);
    const old = context.displayDailyOpsData({ currentStreak: 1, hasClaimedToday: false });
    assert.equal(context.dailyStreakBonus.textContent, '--');
    const latest = context.loadCachedDailyOps();
    assert.deepEqual(Array.from(pendingReads[1].keys), ['dailyOpsData', 'dailyOpsError', 'dailyRewardsData']);
    pendingReads[1].resolve({ dailyOpsData: { currentStreak: 3, difficulty: 5 },
        dailyRewardsData: [null, { day: 2, amount: 250 }, { day: 5, amount: 500 }] });
    await latest;
    assert.equal(pendingReads.length, 2);
    pendingReads[0].resolve({ dailyRewardsData: [{ day: 1, amount: 100 }] });
    await old;
    assert.equal(context.dailyStreak.textContent, '3');
    assert.equal(context.dailyStreakBonus.textContent, '2.50');
    assert.equal(context.dailyClaimed.textContent, '--');
    assert.equal(context.dailyDifficulty.textContent, '--');
    await context.displayDailyOpsData({ difficulty: 'NORMAL' }, []);
    assert.equal(context.dailyDifficulty.textContent, 'Normal');
    await context.displayDailyOpsData({ difficulty: 'New Mode' }, []);
    assert.equal(context.dailyDifficulty.textContent, 'New Mode');
});

test('hidden popup ticks do no countdown work; visible and pinned timers share one reading per deadline', () => {
    const deadline = '2026-12-02T11:00:00Z';
    const active = clockNode(), pinned = clockNode(), collapsed = clockNode(), past = clockNode();
    active.closest = pinned.closest = past.closest = () => null;
    collapsed.closest = () => ({});
    let formats = 0, searches = 0, daily = 0, specialist = 0;
    const container = node => ({ closest: node.closest, querySelector: () => { searches++; return node; } });
    const context = vm.createContext({
        state: { coreNextJobsResetAt: deadline, bmiNextJobsResetAt: deadline, expeditionEndTimes: { x: deadline } },
        marketContainer2: container(active), darkMarketContainer2: container(collapsed),
        soyuzMarketContainer2: null, usolMarketContainer2: null,
        document: { hidden: true, querySelectorAll: selector => selector === '.exp-timer' ? [past] : [],
            getElementById: id => id === 'pinnedCoreJobsValue' ? pinned : null },
        inventorySectionBody: { classList: { contains: () => false } },
        ...popupLanguageFixture(), updateDailyTimer: () => { daily++; },
        specialistClock: () => { specialist++; },
        expeditionRetryClock: null,
        formatDailyCountdown: () => '--:--:--',
        formatTimeRemaining: value => { formats++; assert.equal(value, deadline); return '1h:0m:0s'; },
    });
    past.dataset.expId = 'x';
    vm.runInContext(source(popup, '  function setClockText(', '  function formatTimeRemaining(')
        + source(popup, '  function updatePinnedTimerValues(', '  async function sendAutoRefreshToContent(')
        + source(popup, '  function updatePopupCountdowns(', '\n  setInterval'), context);
    context.updatePopupCountdowns();
    assert.deepEqual([formats, searches, daily, specialist], [0, 0, 0, 0]);
    context.document.hidden = false;
    context.updatePopupCountdowns();
    assert.deepEqual([formats, searches, daily, specialist], [1, 1, 1, 0]);
    assert.equal(active.writes + pinned.writes + past.writes, 3);
    assert.equal(collapsed.writes, 0);
    context.updatePopupCountdowns();
    assert.equal(active.writes + pinned.writes + past.writes, 3);
    context.updatePopupCountdowns(true);
    assert.equal(collapsed.writes, 1, 'language changes refresh collapsed clocks immediately');
    context.updatePopupCountdowns();
    assert.equal(collapsed.writes, 1, 'regular ticks still skip collapsed clocks');
});

function expeditionWarningFixture() {
    const roster = clockNode(), reads = [], writes = [], intervals = [];
    const events = new Map(), changed = new Set();
    const clockStart = Date.parse('2026-12-02T10:00:00Z');
    let storage = {}, pending, now = clockStart;
    roster.after = sibling => { roster.sibling = sibling; };
    roster.hasChildNodes = () => !!roster.firstChild;
    const doc = {
        hidden: false,
        getElementById: id => id === 'expeditionInfoContainer' ? roster : null,
        addEventListener: (event, callback) => events.set(event, callback),
    };
    const context = vm.createContext({
        document: doc,
        Date: class extends Date { static now() { return now; } },
        Cor3CenterStore: {
            get(key, callback) {
                reads.push(key);
                const result = pending && key === 'expeditionLaunchError' ? pending : Promise.resolve(storage);
                if (callback) result.then(callback);
                return result;
            },
            remove: key => writes.push(key),
            onChanged: { addListener: callback => changed.add(callback) },
        },
        ...popupLanguageFixture(), translateErrorText: text => text,
        _h: (_tag, fields, ...children) => clockNode(fields ?? {}, ...children),
        _clearEl: element => element.replaceChildren(),
        _noData: ([id, fallback]) => clockNode({ textContent: context.popupMessage(id, undefined, fallback) }),
        setInterval: callback => intervals.push(callback),
        observeCenterRead: promise => promise,
        loadCachedDailyOps() {}, loadArchivedExpeditions() {}, onLangChange() {}, refreshAllTimestamps() {},
        cachedRefreshNotices: new Map(),
    });
    context.updatePopupCountdowns = () => vm.runInContext('expeditionRetryClock?.(Date.now())', context);
    vm.runInContext(source(popup, '  // src/popup/expeditions.js', '  const cachedRefreshFlights')
        + source(popup, '  document.addEventListener("visibilitychange", () => {', '  // src/popup/index.js'), context);
    return {
        roster, intervals, writes, clockStart,
        reads: () => reads.filter(key => key === 'expeditionLaunchError').length,
        visibility(hidden) { doc.hidden = hidden; events.get('visibilitychange')(); },
        tick(offset) { now = clockStart + offset; if (!doc.hidden) context.updatePopupCountdowns(); },
        emit(changes) { for (const callback of changed) callback(changes, 'local'); },
        cache(values) { storage = values; },
        hold() {
            let resolve, reject;
            pending = new Promise((yes, no) => { resolve = yes; reject = no; });
            return { resolve, reject };
        }
    };
}

test('toolbar expedition warnings survive roster redraws and count down locally to the authoritative deadline', async () => {
    const f = expeditionWarningFixture();
    const flush = () => new Promise(resolve => setImmediate(resolve));
    await flush();
    const warning = f.roster.sibling;
    const marker = { error: 'Insufficient credits', timestamp: f.clockStart, retryAt: f.clockStart + 180000, retryAfter: 180 };
    f.emit({ expeditionLaunchError: { newValue: marker } });
    const banner = warning.firstChild;
    assert.match(banner.textContent, /Insufficient creditsRetrying in 3 minutes/);
    for (let i = 0; i < 10; i++) {
        f.emit({ expeditionsData: { newValue: [] } });
        await flush();
    }
    assert.equal(f.roster.firstChild.textContent, 'No active expeditions.');
    assert.equal(f.intervals.length, 0);
    for (let i = 1; i < 60; i++) f.tick(i * 1000);
    assert.equal(warning.firstChild, banner);
    assert.equal(banner.children[2].writes, 1);
    f.tick(60000);
    assert.equal(warning.firstChild, banner);
    assert.match(banner.textContent, /Retrying in 2 minutes/);
    f.tick(180000);
    for (let i = 181; i <= 600; i++) f.tick(i * 1000);
    assert.equal(warning.firstChild, null);
    assert.equal(f.reads(), 1);
    assert.deepEqual(f.writes, []);
});

test('toolbar warning notifications supersede pending reads and the foreground rechecks account-scoped data', async () => {
    const f = expeditionWarningFixture();
    const flush = () => new Promise(resolve => setImmediate(resolve));
    await flush();
    const warning = f.roster.sibling;
    const read = f.hold();
    f.visibility(false);
    const persistent = { error: 'Requires review', noRetry: true };
    f.emit({ expeditionLaunchError: { newValue: persistent } });
    read.resolve({ expeditionLaunchError: { error: 'Outdated', noRetry: true } });
    await flush();
    assert.match(warning.textContent, /Requires review/);
    assert.doesNotMatch(warning.textContent, /Outdated/);

    f.visibility(true);
    f.emit({ expeditionLaunchError: { newValue: { error: 'While hidden', noRetry: true } } });
    assert.equal(warning.firstChild, null);
    assert.equal(f.reads(), 2);
    const fresh = f.hold();
    f.visibility(false);
    fresh.resolve({ expeditionLaunchError: { error: 'Legacy delay', timestamp: f.clockStart } });
    await flush();
    assert.match(warning.textContent, /Legacy delayRetrying in 2 minutes/);
    const failed = f.hold();
    f.visibility(false);
    failed.reject(Error('CENTER_UI_REOPEN_REQUIRED'));
    await flush();
    assert.equal(warning.firstChild, null);
    assert.deepEqual(f.writes, []);
});

function toolbarLoadoutFixture() {
    const listeners = {}, reads = [], renders = [], timers = new Map();
    let nextTimer = 0;
    const control = name => ({addEventListener: (_type,fn) => listeners[name]=fn});
    const context = vm.createContext({
        ...popupLanguageFixture(), Cor3RunLog:{diagnosticMessage:String},
        loadoutError:{style:{}}, loadoutSwCount:{textContent:''},
        loadoutHwContainer:{replaceChildren(){}}, loadoutOverviewContainer:{replaceChildren(){}},
        loadoutSwContainer:{replaceChildren(){}}, _noData(){}, renderLoadoutHardware(){}, renderLoadoutOverview(){},
        renderLoadoutSoftware(data){renders.push(data);context.loadoutSwCount.textContent='(1/1)';},
        refreshLoadoutBtn:control('refresh'),loadoutSwSort:control('sort'),loadoutSwSearch:control('search'),
        Cor3CenterStore:{get:()=>new Promise(resolve=>reads.push(resolve)),onChanged:{addListener:fn=>listeners.storage=fn}},
        refreshAllTimestamps(){},
        clearTimeout:id=>timers.delete(id),setTimeout:fn=>{timers.set(++nextTimer,fn);return nextTimer;}
    });
    vm.runInContext(source(popup,'  var cachedLoadoutData = null;','  loadoutHwToggle.addEventListener')+
        source(popup,'  function showLoadoutError(','  observeCenterRead(loadLoadout());\r\n  initLoadoutStorageListener();'.replace('\r\n',popup.includes('\r\n')?'\r\n':'\n'))+
        'initLoadoutStorageListener();',context);
    return {context,listeners,reads,renders,timers};
}

test('a cleared toolbar loadout cannot restore a prior software list through the filter or a delayed read',async()=>{
    const f=toolbarLoadoutFixture(),old={name:'prior loadout'},newer={name:'new cached loadout'};
    f.context.renderLoadout(old);
    const stale=f.context.loadLoadout();
    f.listeners.storage({loadoutData:{newValue:newer}},'local');
    f.reads[0]({loadoutData:old});
    await stale;
    assert.deepEqual(f.renders,[old,newer]);
    f.listeners.storage({loadoutData:{newValue:null}},'local');
    f.listeners.sort();f.listeners.search();
    assert.deepEqual(f.renders,[old,newer]);
    assert.equal(f.context.loadoutSwCount.textContent,'');
});

test('loadout errors keep their own revision and an older dismissal cannot hide the latest notice',async()=>{
    const f=toolbarLoadoutFixture(),fresh={name:'first hardware read'};
    f.context.showLoadoutError('Previous notice');
    const originalTimer=f.timers.keys().next().value;
    const pending=f.context.loadLoadout();
    f.listeners.storage({loadoutError:{newValue:{message:'New scoped notice'}}},'local');
    f.reads[0]({loadoutData:fresh,loadoutError:{message:'Outdated cached notice'}});
    await pending;
    assert.deepEqual(f.renders,[fresh]);
    assert.match(f.context.loadoutError.textContent,/game reported a loadout error/);
    assert.equal(f.context.loadoutError.title,'New scoped notice');
    assert.equal(f.context.loadoutError.style.display,'block');
    assert.equal(f.timers.size,1);
    assert.equal(f.timers.has(originalTimer),false);
    f.listeners.storage({loadoutError:{newValue:null}},'local');
    assert.equal(f.context.loadoutError.textContent,'');
    assert.equal(f.context.loadoutError.style.display,'none');
    assert.equal(f.timers.size,0);
});


function toolbarDroneFixture(pinnedTimers = {}) {
    const reads = [], writes = [], pending = [], timestamps = [];
    const droneActiveContainer = clockNode(), pinnedTimersContainer = clockNode();
    const state = { pinnedTimers, autoRefresh: {}, expeditionEndTimes: {} };
    const context = vm.createContext({
        state, droneActiveContainer, pinnedTimersContainer, pinnedTimersSection: clockNode(),
        personalDroneContainer: null, personalDroneLastUpdated2: 'drone', droneActiveLastUpdated: 'mission',
        Cor3CenterStore: {
            get(keys) { reads.push(keys); return new Promise(resolve => pending.push(resolve)); },
            async set(data) { writes.push(structuredClone(data)); }
        },
        observeCenterRead: result => result,
        popupMessage: (_key, _values, fallback) => fallback,
        _clearEl: node => node.replaceChildren(),
        _noData: ([_key, fallback]) => clockNode({ textContent: fallback }),
        _h: (_tag, fields, ...children) => Object.assign(clockNode(fields ?? {}, ...children.filter(Boolean)), {
            querySelectorAll: () => [],
        }),
        setClockText: (node, text) => { node.textContent = text; },
        formatTimeRemaining: String,
        renderLastUpdated: (node, timestamp) => timestamps.push([node, timestamp]),
    });
    vm.runInContext('let pinnedTimerRevision = 0;'
        + source(popup, '  async function savePinnedState()', '  function updatePinButtons()')
        + source(popup, '  function renderPinnedTimers()', '  function updatePinnedTimerValues(')
        + source(popup, '  var _droneData = null;', '  var _droneArchivedLoaded = false;')
        + source(popup, '  function readActiveDroneMissionId(', '  function renderDroneArchived(')
        + source(popup, '  async function loadDrone()', '  function requestDrone('), context);
    return { context, state, droneActiveContainer, pinnedTimersContainer, reads, writes, pending, timestamps };
}

test('toolbar drone details and timestamp must belong to the confirmed active mission', async () => {
    const f = toolbarDroneFixture(), read = () => f.context.loadDrone();
    const obsolete = read(), pending = read();
    const current = { id: 'current', status: 'RUNNING', location: { name: 'Current route' }, endTime: 200 };
    const prior = { id: 'prior', status: 'RUNNING', location: { name: 'Prior route' }, endTime: 100 };
    f.pending[1]({ droneData: { activeMissionId: 'current' }, droneMissionData: prior, droneMissionUpdatedAt: 10 });
    await pending;
    assert.equal(f.droneActiveContainer.textContent, 'Current drone mission details are unconfirmed.');
    assert.deepEqual(f.timestamps.at(-1), ['mission', null]);
    f.pending[0]({ droneData: { activeMissionId: 'prior' }, droneMissionData: prior });
    await obsolete;
    assert.equal(f.droneActiveContainer.textContent, 'Current drone mission details are unconfirmed.');
    assert.deepEqual(f.state.expeditionEndTimes, {});

    const confirmed = read();
    f.pending[2]({ droneData: { activeMission: { id: 'current' } }, droneMissionData: current, droneMissionUpdatedAt: 20 });
    await confirmed;
    assert.match(f.droneActiveContainer.textContent, /Current route/);
    assert.deepEqual(f.timestamps.at(-1), ['mission', 20]);

    const contradiction = read();
    f.pending[3]({ droneData: { activeMissionId: 'prior', activeMission: { id: 'current' } }, droneMissionData: current });
    await contradiction;
    assert.equal(f.droneActiveContainer.textContent, 'Current drone mission details are unconfirmed.');

    const idle = read();
    f.pending[4]({ droneData: { activeMissionId: null }, droneMissionData: prior });
    await idle;
    assert.equal(f.droneActiveContainer.textContent, 'No active drone mission.');
});

test('toolbar shows a confirmed launch while cached options still report an older mission', async () => {
    const f = toolbarDroneFixture();
    vm.runInContext('currentLaunchReceipt = {missionId:"new-flight"};', f.context);
    const read = f.context.loadDrone();
    f.pending[0]({droneData:{activeMissionId:'old-flight'},droneMissionData:{id:'old-flight',status:'RUNNING',location:{name:'Old route'}},droneMissionUpdatedAt:30});
    await read;
    assert.match(f.droneActiveContainer.textContent,/Game confirmed the drone launch/);
    assert.doesNotMatch(f.droneActiveContainer.textContent,/Old route/);
    assert.deepEqual(f.timestamps.at(-1),['mission',null]);
});

test('toolbar preserves saved pins when cache is incomplete, unrelated or superseded', async () => {
    const f = toolbarDroneFixture({ exp_current: true });
    const flush = () => new Promise(resolve => setImmediate(resolve));
    const render = () => f.context.renderPinnedTimers();
    render();
    f.pending[0]({});
    await flush();
    assert.deepEqual(f.state.pinnedTimers, { exp_current: true });
    assert.deepEqual(f.writes, []);

    render();
    f.pending[1]({
        expeditionsData: [], droneData: { activeMissionId: 'current' },
        droneMissionData: { id: 'prior', status: 'RUNNING', endTime: 100 },
    });
    await flush();
    assert.deepEqual(f.writes, []);
    assert.deepEqual(f.state.expeditionEndTimes, {});

    render();
    await f.context.savePinnedState();
    f.pending[2]({ expeditionsData: [], droneData: { activeMissionId: null } });
    await flush();
    assert.equal(f.state.pinnedTimers.exp_current, true);
    assert.equal(f.writes.length, 1);

    render();
    f.pending[3]({ expeditionsData: [], droneData: { activeMissionId: null } });
    await flush();
    assert.deepEqual(f.state.pinnedTimers, {});
    assert.deepEqual(f.writes.at(-1), { pinnedTimers: {} });
    assert.equal(f.reads.length, 4);
    assert.equal(f.pinnedTimersContainer.children.length, 0);
});
