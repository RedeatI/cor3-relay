import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guidePurchase, reviewVisible, type GuideActions } from './loadout-market.ts';
import type { BuildRow } from './loadout-blueprints.ts';

// The map contains many nodes with the same faction icon. Only the adjacent name identifies a shop.
class View {
    parentElement?: View;
    children: View[] = [];
    isConnected = true;
    disabled = false;
    className = '';
    clicks = 0;
    onClick = () => {};
    name: string;
    textContent: string;
    tagName: string;
    src = '';
    constructor(name: string, text = '', tag = 'DIV') {
        this.name = name;
        this.textContent = text;
        this.tagName = tag;
    }
    add<T extends View>(child: T): T {
        this.children.push(child);
        child.parentElement = this;
        return child;
    }
    component(name: string, text = '', tag = 'DIV') { return this.add(new View(name, text, tag)); }
    button(name: string, text = '') { return this.add(new Button(name, text, 'BUTTON')); }
    get innerText(): string { return [this.textContent, ...this.children.map(c => c.innerText)].filter(Boolean).join('\n'); }
    getClientRects() { return [1]; }
    getAttribute(key: string) { return key === 'src' ? this.src : key === 'data-component-name' ? this.name : null; }
    matches(sel: string): boolean {
        return sel.split(',').some(part => part.trim() === '[data-component-name="' + this.name + '"]' ||
            part.trim().toUpperCase() === this.tagName || this.className.split(' ').some(c => c && '.' + c === part.trim()));
    }
    closest(sel: string): View | null { return this.matches(sel) ? this : this.parentElement?.closest(sel) ?? null; }
    querySelectorAll(sel: string): View[] {
        const [parent, child] = sel.split(' ');
        if (child) return this.querySelectorAll(parent!).flatMap(c => c.querySelectorAll(child));
        return this.children.flatMap(c => [...(c.matches(sel) ? [c] : []), ...c.querySelectorAll(sel)]);
    }
    querySelector(sel: string) { return this.querySelectorAll(sel)[0] ?? null; }
    scrollIntoView() {}
    click() { this.clicks++; this.onClick(); }
    addEventListener() {}
}
class Button extends View {}
class Search extends View {
    text = '';
    edits: string[] = [];
    onInput = () => {};
    get value() { return this.text; }
    set value(text: string) { this.text = text; }
    dispatchEvent(event: Event) {
        assert.equal(event.type,'input');
        this.edits.push(this.text);
        this.onInput();
        return true;
    }
}

function scenario(market: BuildRow['market'] = 'usol') {
    const row: BuildRow = { market, name: '8Pro Series 1870', slot: 'cpu', state: 'ready', reference: 61320,
        price: 61320, balance: 123456, lotId: 'cpu-1', levelNow: 2, level: 2 };
    const doc = Object.assign(new View('document'), { visibilityState: 'visible' });
    const map = new View('Application-NETWORK_MAP');
    const launch = doc.component('TabBarItem-NETWORK_MAP');
    launch.onClick = () => { doc.add(map); };
    const panel = map.component('ServerInfoPanel');
    const heading = panel.component('title', 'Home Server', 'SPAN');
    const actions = panel.component('ActionsRow');
    const open = market === 'home' ? actions.button('market', '市场') : actions.component('MarketIconButton').button('market');
    const login = actions.button('login', '登录');
    const disconnect = actions.button('disconnect', '断开所有服务器');
    const layer = map.component('NodesLayer');
    const node = (title: string) => {
        const box = layer.component('node');
        const icon = box.component('icon');
        icon.className = 'network-map-server-icon selected';
        icon.component('faction', 'USOL', 'SPAN').className = 'network-map-server-icon-name';
        box.component('label').component('name', title, 'SPAN');
        icon.onClick = () => { heading.textContent = title; };
        return icon;
    };
    const other = node('URM7-M2');
    const targets = { home: node('Home Server'), dark: node('D4RK RM7CE'), soyuz: node('SRM7-M'), usol: node('URM7-M') };
    const shop = new View('Application-MARKET');
    const logo = shop.component('MarketHeaderLogo').component('img', '', 'IMG');
    logo.src = '/' + (market === 'home' ? 'core' : market) + '_faction.png';
    const account = shop.component('MarketHeaderAccount');
    account.component('CrBadgeWrapper', 'CR123,456');
    account.component('MarketHeaderAccountRep', '3.0 CRL');
    const card = shop.component('LotCard');
    const title = card.component('LotCardTitle', row.name, 'SPAN');
    card.component('LotCardSubType', 'CPU');
    const price = card.component('LotCardPrice', 'CR61,320');
    card.component('RepBadgeValue', '2.0');
    const cart = card.button('LotCardCartButton');
    card.component('LotCardAvailable', '剩余 1');
    const pane = new View('ItemSideout');
    pane.component('ItemSideoutItemTitle', row.name);
    const footer = pane.component('ItemSideoutBuyFooter');
    footer.component('ItemSideoutCrRow', 'CR 61,320');
    footer.component('RepBadgeValue', '2');
    footer.component('ItemSideoutAvailable', '剩余 1');
    const buy = footer.button('ItemSideoutBuyButton');
    title.onClick = () => { shop.add(pane); };
    open.onClick = () => { doc.add(shop); };
    const abort = new AbortController();
    const hooks: GuideActions = { valid: () => true, verify: async () => true, signal: abort.signal,
        confirmed() { assert.fail('navigation cannot confirm'); } };
    const run = async (after?:(visible:()=>boolean)=>void) => {
        const originals = new Map<string, PropertyDescriptor | undefined>();
        const ticks: (() => void)[] = [];
        const globals = {
            document: doc, HTMLButtonElement: Button, HTMLInputElement: Search, HTMLElement: View,
            getComputedStyle: () => ({visibility: 'visible', pointerEvents: 'auto'}),
            setTimeout: (cb: () => void, ms: number) => { if (ms < 10000) queueMicrotask(() => { ticks.shift()?.(); cb(); }); },
        };
        try {
            for (const [key, value] of Object.entries(globals)) {
                originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
                Object.defineProperty(globalThis, key, {value, configurable: true});
            }
            ticks.push(...delays);
            const result=await guidePurchase(row, hooks);
            after?.(()=>reviewVisible(row));
            return result;
        } finally {
            for (const [key, descriptor] of originals) {
                if (descriptor) Object.defineProperty(globalThis, key, descriptor);
                else Reflect.deleteProperty(globalThis, key);
            }
            for (const forbidden of [buy, cart, disconnect, login, other]) assert.equal(forbidden.clicks, 0, forbidden.name);
        }
    };
    const delays: (() => void)[] = [];
    return { doc, launch, map, panel, heading, node, targets, open, shop, logo, title, pane, price, hooks, abort, delays, run };
}

for (const key of ['home', 'dark', 'soyuz', 'usol'] as const) {
    test('Go to item selects the exact ' + key + ' server from HOME and stops at review', async () => {
        const s = scenario(key);
        assert.equal(await s.run(), 'review');
        assert.equal(s.launch.clicks, 1);
        assert.equal(s.targets[key].clicks, key === 'home' ? 0 : 1);
        assert.equal(s.open.clicks, 1);
        assert.equal(s.title.clicks, 1);
    });
}

test('an existing non-home selection cannot send the user to the wrong shop', async () => {
    const s = scenario();
    s.doc.add(s.map);
    s.heading.textContent = 'D4RK RM7CE';
    s.targets.usol.onClick = () => { s.open.disabled = true; };
    s.delays.push(() => { s.heading.textContent = 'URM7-M'; }, () => { s.open.disabled = false; });
    assert.equal(await s.run(), 'review');
    assert.equal(s.launch.clicks, 0);
    assert.equal(s.targets.usol.clicks, 1);
    assert.equal(s.open.clicks, 1);
});

test('a duplicate destination or a scope change cannot trigger the HOME action', async () => {
    for (const mode of ['duplicate', 'scope', 'manual']) {
        const s = scenario();
        if (mode === 'duplicate') s.node('URM7-M');
        else s.targets.usol.onClick = () => {
            if (mode === 'scope') s.abort.abort();
            else s.heading.textContent = 'SRM7-M';
        };
        assert.notEqual(await s.run(), 'review');
        assert.equal(s.open.clicks, 0);
        assert.equal(s.targets.usol.clicks, mode === 'duplicate' ? 0 : 1);
    }
});

test('a slow or wrong market, a changed price and an occupied detail panel never open the wrong item', async () => {
    for (const mode of ['slow', 'wrong', 'price', 'occupied']) {
        const s = scenario();
        if (mode === 'slow') {
            s.open.onClick = () => {};
            s.delays.push(() => { s.doc.add(s.shop); });
        } else if (mode === 'wrong') s.logo.src = '/core_faction.png';
        else if (mode === 'price') s.price.textContent = 'CR 81,320';
        else s.shop.component('ItemSideout').component('ItemSideoutItemTitle', 'Another CPU');
        assert.equal((await s.run()) === 'review', mode === 'slow', mode);
        assert.equal(s.open.clicks, 1);
        assert.equal(s.title.clicks, mode === 'slow' ? 1 : 0);
    }
});

test('reuse a verified detail without clicking again and preserve an unconfirmed draft', async () => {
    const live = scenario();
    live.doc.add(live.shop);
    live.shop.add(live.pane);
    assert.equal(await live.run(), 'review');
    assert.equal(live.title.clicks, 0);
    assert.equal(live.launch.clicks, 0);
    for (const dirty of [false, true]) {
        const s = scenario();
        const previous = s.doc.component('Application-MARKET');
        previous.component('MarketHeaderLogo').component('img', '', 'IMG').src = '/core_faction.png';
        previous.component('MarketHome').component('LotCard');
        const close = previous.component('close-app-btn');
        close.onClick = () => { s.doc.children = s.doc.children.filter(el => el !== previous); };
        if (dirty) previous.component('ItemSideout');
        assert.equal(await s.run(), dirty ? 'switchMarket' : 'review');
        assert.equal(close.clicks, dirty ? 0 : 1);
        assert.equal(s.open.clicks, dirty ? 0 : 1);
    }
});

test('do not retry a disabled shop, an ambiguous icon or an unverified action', async () => {
    for (const reason of ['disabled', 'ambiguous', 'changed']) {
        const s = scenario();
        if (reason === 'disabled') s.open.disabled = true;
        if (reason === 'ambiguous') s.open.parentElement!.button('second shop');
        if (reason === 'changed') s.hooks.verify = async () => false;
        assert.notEqual(await s.run(), 'review');
        assert.equal(s.open.clicks, 0);
        assert.equal(s.title.clicks, 0);
    }
});

test('USOL can redraw its shop icon during the account read without invalidating a live offer', async () => {
    for (const mode of ['same', 'different', 'disabled', 'ambiguous', 'aborted', 'interrupted']) {
        const s = scenario();
        const icon = s.open.parentElement!;
        const replacement = new Button('shop', '', 'BUTTON');
        replacement.parentElement = icon;
        replacement.onClick = s.open.onClick;
        let checks = 0;
        s.hooks.verify = async () => {
            if (++checks === 1) {
                icon.children = [replacement];
                if (mode === 'different') s.heading.textContent = 'SRM7-M';
                if (mode === 'disabled') replacement.disabled = true;
                if (mode === 'ambiguous') icon.button('second');
                if (mode === 'aborted') s.abort.abort();
                if (mode === 'interrupted') s.doc.add(s.shop);
            }
            return true;
        };
        const result = await s.run();
        assert.equal(result === 'review', mode === 'same', mode);
        assert.equal(s.open.clicks, 0);
        assert.equal(replacement.clicks, mode === 'same' ? 1 : 0);
        assert.notEqual(result, 'changed', mode);
    }
});

test('redrawing a matching card during verification still checks its current details', async () => {
    for (const mode of ['same','repriced','competing','occupied']) {
        const s = scenario();
        s.doc.add(s.shop);
        const card = s.title.parentElement!;
        const newTitle = new View('LotCardTitle',s.title.textContent,'SPAN');
        newTitle.parentElement = card;
        newTitle.onClick = s.title.onClick;
        s.hooks.verify = async () => {
            card.children = card.children.map(child => child === s.title ? newTitle : child);
            if (mode === 'repriced') s.price.textContent = 'CR 70,000';
            if (mode === 'competing') card.component('LotCardTitle',s.title.textContent,'SPAN');
            if (mode === 'occupied') s.shop.component('ItemSideout');
            return true;
        };
        assert.equal((await s.run()) === 'review',mode === 'same',mode);
        assert.equal(s.title.clicks,0);
        assert.equal(newTitle.clicks,mode === 'same' ? 1 : 0);
    }
});

test('a dropped node click can retry once, never a cart or confirmation', async () => {
    const s = scenario();
    s.targets.usol.onClick = () => { if (s.targets.usol.clicks === 2) s.heading.textContent = 'URM7-M'; };
    assert.equal(await s.run(), 'review');
    assert.equal(s.targets.usol.clicks, 2);
    assert.equal(s.open.clicks, 1);
    assert.equal(s.title.clicks, 1);
});

test('a busy to ready transition during verification rechecks the live icon only on the same server', async () => {
    for(const reason of ['same','switched','quote']){
        const s=scenario();
        let reads=0;
        s.hooks.verify=async()=>{
            if(++reads===1)s.open.disabled=true;
            return reads===1||reason!=='quote';
        };
        s.delays.push(()=>{
            s.open.disabled=false;
            if(reason==='switched')s.heading.textContent='SRM7-M';
        });
        assert.equal((await s.run())==='review',reason==='same',reason);
        assert.equal(s.open.clicks,reason==='same'?1:0);
    }
});

test('a cancelled game review is no longer a prompt to confirm when reopening C3',async()=>{
    const s=scenario();
    assert.equal(await s.run(visible=>{
        assert.equal(visible(),true);
        s.shop.children=s.shop.children.filter(c=>c!==s.pane);
        assert.equal(visible(),false);
    }),'review');
});

test('map search fallback keeps existing input, clears only its own text and respects a new selection', async () => {
    for(const mode of ['ready','occupied','edit','switched']){
        const s=scenario();
        s.targets.usol.onClick=()=>{};
        const field=s.map.component('MapServerSearchField');
        const input=new Search('MapServerSearchInput','','INPUT');
        field.onClick=()=>{field.add(input);};
        if(mode==='occupied'){field.add(input);input.value='existing';}
        input.onInput=()=>{
            if(input.value!=='URM7-M')return;
            if(mode==='edit')input.value='another search';
            else s.heading.textContent=mode==='switched'?'SRM7-M':input.value;
        };
        assert.equal((await s.run())==='review',mode==='ready',mode);
        assert.equal(s.targets.usol.clicks,1);
        assert.equal(s.open.clicks,mode==='ready'?1:0);
        if(mode==='ready')assert.deepEqual(input.edits,['URM7-M','']);
        if(mode==='occupied')assert.deepEqual(input.edits,[]);
        if(mode==='edit')assert.equal(input.value,'another search');
    }
});

test('only the named public shop can connect once and delayed completion must reveal its own market icon', async () => {
    for (const mode of ['ready', 'slow', 'private', 'offline', 'unexpected', 'switched']) {
        const s = scenario();
        const bar = s.panel.querySelector('[data-component-name="ActionsRow"]')!;
        const connected = bar.children;
        bar.children = [];
        const kind = s.panel.component('type', mode === 'private' ? 'Private 服务器' : 'Public 服务器');
        s.panel.children.splice(s.panel.children.indexOf(kind), 1);
        s.panel.children.splice(1, 0, kind);
        s.panel.component('PanelStatusRowStatusValue', mode === 'offline' ? 'offline' : 'online');
        const button = bar.button('connect', mode === 'unexpected' ? '断开连接' : '连接');
        button.onClick = () => {
            if (mode === 'switched') s.heading.textContent = 'SRM7-M';
            if (mode === 'ready') { bar.children = connected; s.open.disabled = true; }
        };
        s.delays.push(() => { s.open.disabled = false; });
        const result = await s.run();
        assert.equal(button.clicks, ['ready','slow','switched'].includes(mode) ? 1 : 0, mode);
        assert.equal(s.open.clicks, mode === 'ready' ? 1 : 0, mode);
        assert.equal(result === 'review', mode === 'ready', mode);
        if (mode === 'slow') assert.equal(result, 'connectionPending');
    }
});
