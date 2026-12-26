// Compact tools live in the existing settings drawer in all three views.
export {};
type Row = Record<string,unknown>;
type Store = {
    get(keys: string | readonly string[]): Promise<Row>;
    set(data: Row): Promise<unknown>;
    importPreferences(input: Row): Promise<{saved: boolean}>;
    onChanged: {addListener(f: (changes: Record<string,{newValue?: unknown}>) => void): void};
};
type Runtime = { sendMessage(m: Row): Promise<{ok:boolean}>; getManifest(): {version: string; version_name?: string} };
type Language = { message(key: string): string; setMessage(el: Element,k: string): void; onChanged(f: () => void): void };
type Transfer = {
    keys: readonly string[];
    serialize(v: unknown, version: string): {settings: Row};
    parse(text: string): Row;
    changes(next: Row, saved: Row): Row;
};
const env = globalThis as typeof globalThis & {
    chrome?: {runtime: Runtime}; browser?: {runtime: Runtime}; Cor3UiLanguage: Language; Cor3CenterStore: Store;
    Cor3CenterUi: {binding(): Promise<Row>; command(message:Row):Promise<unknown>; ready: Promise<Row | null>; onBound(f: () => void): void};
    Cor3PreferenceTransfer: Transfer; Cor3OwnedDefinitions(v: unknown): unknown[]; Cor3ActivityHistory: {clean(v: unknown): unknown[]};
};
const runtime = (env.chrome || env.browser)?.runtime;
const language = env.Cor3UiLanguage;
const store = env.Cor3CenterStore;
const data = env.Cor3PreferenceTransfer;
const tr = (key: string) => language.message(key);
const tool = (name: string) => 'popup.tools' + name;
const nameOf: Record<string,string> = {
    autoSendMerc:'c3.label.mercenary-expeditions',autoDrone:'c3.ops.drone',
    autoDailyHackEnabled:'popup.autoDailyHacking',autoCleanupFailedJobsEnabled:'popup.autoCleanupFailedJobs',
    autoUpdateMarkets:'popup.autoUpdateMarkets',autoFinishAllJobTypes:'popup.autoFinishAllJobTypes',
    autoRunMarketJobsEnabled:'c3.label.run-automatically-after-a-market-refresh',pageAutoReloadEnabled:'c3.label.automatically-reload-game-page',
    autoSellForExpeditionRewards:'c3.ops.autoSale',expeditionRewardSaleTiers:'popup.tier',expeditionRewardKeepRules:'c3.label.minimum-quantities-to-keep',
    expeditionRewardSalePriceLimits:tool('Limit'),relayPanelOrder:tool('Order'),enabled:'popup.automationQolToggles',paused:'c3.label.pause-drone',
    autoClaim:'popup.autoClaimRewards',autoDecide:'popup.autoResolveDecisions',decideWhenManual:'popup.decideWhenManual',
    decisionWeightsEnabled:'popup.customDecisionWeights',lootWeight:'c3.label.loot-weight',riskWeight:'c3.label.risk-weight',
    hasInsurance:'popup.addInsurance',autoChooseUsolFirst:'popup.usolMercenariesFirst',autoChooseMerc:'popup.cheapestMercenaryFirst',
    ignoreEliteMerc:'popup.ignoreEliteMercenaries',getRidOfVeterans:'popup.getRidOfVeterans',applyMercCostLimiter:'popup.applyCostLimit',
    pauseBelowCredits:'popup.keepCrAfterDispatch',smartBudgetEnabled:'popup.smartExpeditionBudget',checkIntervalMinutes:'c3.label.expedition-fallback-check-interval-minutes',
    maxMercCost:'popup.maxCost',minCredits:'c3.label.minimum-balance-after-dispatch-cr',goal:'c3.label.expedition-goal',
    autoChooseLocation:'popup.autoChooseMission',fullChargeOnly:'popup.launchOnlyWhenFullyCharged',repairEnabled:'popup.autoRepair',
    repairOnLowBattery:'c3.label.repair-when-battery-is-low',pauseOnRepairFail:'popup.pauseIfRepairFails',
    lowBatteryThreshold:'c3.label.repair-battery-threshold-pts',repairDurabilityThreshold:'c3.label.repair-durability-threshold-pts',
    repairTarget:'drone.repair.target',
};
function node<K extends keyof HTMLElementTagNameMap>(tag: K, key?: string) {
    const el = document.createElement(tag);
    if (key) language.setMessage(el,key);
    return el;
}
function button(key: string, run: () => void) {
    const btn = node('button',key);
    btn.type='button';
    btn.addEventListener('click',run);
    return btn;
}
function saveFile(name: string, value: unknown) {
    const link = node('a');
    const url = URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));
    link.download = 'cor3-relay-' + name + '.json';
    link.href = url;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url),30000);
}
const nav: Record<string,string> = {market:'relay.nav.market',expedition:'relay.nav.missions',inventory:'relay.nav.stock',loadout:'relay.nav.gear'};
const initial = Object.keys(nav);
function describe(patch: Row): string {
    const lines: string[] = [];
    const show = (v: unknown): string => typeof v === 'boolean' ? tr(v?'popup.on':'popup.off') : String(v);
    for (const [k,v] of Object.entries(patch)) {
        const title = tr(nameOf[k] || 'popup.'+k);
        if (Array.isArray(v)) {
            lines.push(title+' · '+(v.map(t => typeof t === 'object' ? t.name+' × '+t.quantity : nav[t] ? tr(nav[t]) : show(t)).join(', ') || '—'));
        } else if (v && typeof v === 'object') {
            const row = v as Row;
            if (k === 'expeditionRewardSalePriceLimits') lines.push(title+' · '+show(row.enabled)+' · '+row.unitCredits+' / '+row.stackCredits);
            else {
                lines.push(title);
                for (const [prop,value] of Object.entries(row)) lines.push('  '+tr(nameOf[prop] || prop)+' · '+show(value));
            }
        } else lines.push(title+' · '+show(v));
    }
    return lines.join('\n');
}
function mount(root: HTMLElement, api: Runtime) {
    const platform = api.getManifest();
    const version = platform.version_name || platform.version;
    const actions = node('div'), status = node('small'), preview = node('section');
    status.role = 'status';
    actions.className = 'tool-actions';
    const note = (id?: string) => { status.hidden=!id; if(id)language.setMessage(status,tool(id)); };
    preview.hidden = true;
    let accountReady = false;
    function action(label:string, work: () => Promise<void>) {
        const btn = button(tool(label),() => {
            if (btn.disabled || !accountReady) return;
            btn.disabled=true;
            note();
            void work().catch(()=>note('Retry')).finally(()=>{btn.disabled=!accountReady;});
        });
        btn.id='relay'+label;
        btn.disabled=!accountReady;
        actions.append(btn);
    }
    if (new URLSearchParams(location.search).get('mode') !== 'popout') action('Window',async()=>{
        const expectedBinding=await env.Cor3CenterUi.binding();
        const r=await api.sendMessage({type:'relayDeskOpen',expectedBinding});
        if (!r?.ok) note('Retry');
    });
    const input=node('input');
    input.type='file';
    input.accept='.json,application/json';
    input.hidden=true;
    action('Export',async()=>saveFile('settings',data.serialize(await store.get(data.keys),version)));
    action('Import',async()=>{preview.hidden=true;input.value='';input.click();});
    action('Items',async()=>{
        const {stashData} = await store.get('stashData');
        const items = stashData ? env.Cor3OwnedDefinitions(stashData) : [];
        if (!items.length) return note('Empty');
        saveFile('items',items);
    });
    action('Activity',async()=>{
        const totals=env.Cor3ActivityHistory.clean((await store.get('activityHistoryV1')).activityHistoryV1);
        if (!totals.length) return note('Empty');
        saveFile('activity',{version,zone:'Asia/Shanghai',totals});
    });
    const summary=node('pre');
    let staged: Row | undefined, previous: Row | undefined;
    const clear = () => { preview.hidden=true; staged=previous=undefined; summary.textContent=''; };
    const apply=button(tool('Apply'),()=>{
        if (!staged || apply.disabled) return;
        apply.disabled=true;
        void store.importPreferences({settings:staged,previous}).then(r=>{
            if(!r?.saved)throw Error();
            clear();
            location.reload();
        }).catch(()=>{clear();note('Retry');}).finally(()=>{apply.disabled=false;});
    });
    const cancel=button(tool('Cancel'),clear);
    preview.append(node('p',tool('Warn')),summary,apply,cancel);
    input.addEventListener('change',async()=>{
        const file=input.files?.[0];
        clear();
        if (!file) return;
        if (file.size>131072) return note('BadFile');
        try {
            const text=await file.text();
            const next=data.parse(text);
            let saved: Row;
            try { saved=await store.get(data.keys); } catch { return note('Retry'); }
            if (input.files?.[0]!==file) return;
            const delta=data.changes(next,saved);
            if (!Object.keys(delta).length) return note('NoChange');
            previous=data.serialize(saved,version).settings;
            staged=delta;
            summary.textContent=describe(delta);
            preview.hidden=false;
        } catch { note('BadFile'); }
    });
    const layout=node('details'), list=node('div');
    layout.className='tool-order';
    const panels: Record<string,Element|null> = {
        market:document.getElementById('marketsPanelSection'),expedition:document.getElementById('expModeTabs')?.closest('.section') || null,
        inventory:document.getElementById('inventoryPanelSection'),loadout:document.getElementById('refreshLoadoutBtn')?.closest('.section') || null,
    };
    const panel = (id: string) => panels[id]?.closest('.popout-card') || panels[id];
    let order=initial, dragging='', saving=false;
    function reorder(v: unknown) {
        const next=Array.isArray(v) && v.length===initial.length && initial.every(id=>v.includes(id)) ? v as string[] : initial;
        if (next.join() !== order.join() && initial.every(id=>panel(id)?.parentElement===panel(initial[0]!)?.parentElement && !!panel(id))) {
            const byPosition=initial.map(id=>panel(id)!).sort((a,b)=>a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
            const slots=byPosition.map(el=>{ const slot=document.createComment('panel'); el.replaceWith(slot);return slot; });
            next.forEach((id,i)=>slots[i]?.replaceWith(panel(id)!));
            const menu=document.querySelector('.relay-jump');
            for (const id of next) {
                const link=menu?.querySelector('[data-relay-jump="'+nav[id]+'"]');
                if(link)menu?.append(link);
            }
            window.dispatchEvent(new Event('resize'));
        }
        order=next;
        renderOrder();
    }
    async function persist(next: string[], focus?: string) {
        if(saving || !accountReady || next.join()===order.join())return;
        saving=true;
        try {
            await store.set({relayPanelOrder:next});
            reorder(next);
            if(focus)list.querySelector<HTMLElement>('[data-panel="'+focus+'"]')?.focus();
            note('Applied');
        } catch {note('Retry');} finally {saving=false;}
    }
    function move(id: string, target: number) {
        if(!order.includes(id)||target<0||target>=order.length)return;
        const next=order.filter(item=>item!==id);
        next.splice(target,0,id);
        void persist(next,id);
    }
    function renderOrder() {
        list.replaceChildren();
        order.forEach((id,i)=>{
            const item=node('div'), label=node('span',nav[id]);
            item.draggable=true;
            item.tabIndex=0;
            item.dataset.panel=id;
            item.addEventListener('dragstart',e=>{dragging=id;e.dataTransfer?.setData('text/plain',id);});
            item.addEventListener('dragend',()=>{dragging='';});
            item.addEventListener('dragover',e=>{if(dragging)e.preventDefault();});
            item.addEventListener('drop',e=>{e.preventDefault();move(dragging,i);dragging='';});
            item.addEventListener('keydown',e=>{
                if(!e.altKey||!['ArrowUp','ArrowDown'].includes(e.key))return;
                e.preventDefault();move(id,i+(e.key==='ArrowUp'?-1:1));
            });
            item.append(label);
            for (const delta of [-1,1]) {
                const dir=delta===-1?'Up':'Down',btn=node('button');
                btn.type='button';
                btn.textContent=delta===-1?'↑':'↓';
                btn.setAttribute('aria-label',tr(tool(dir))+' · '+tr(nav[id]!));
                btn.disabled=i+delta<0||i+delta>=order.length;
                btn.addEventListener('click',()=>move(id,i+delta));
                item.append(btn);
            }
            list.append(item);
        });
    }
    layout.hidden=true;
    layout.append(node('summary',tool('Order')),list,button(tool('Reset'),()=>void persist(initial)));
    const faq=node('details'), filter=node('input'), topics=node('div'), none=node('p',tool('NoResults'));
    filter.type='search';
    filter.autocomplete='off';
    const help=[
        ['relay.nav.home','Scope'],['relay.nav.market','Queue'],['relay.nav.missions','Exp'],['relay.nav.stock','Stock'],['popup.runtimeStatus','Log'],
    ] as const;
    function search(){
        const q=filter.value.trim().toLocaleLowerCase();
        filter.placeholder=tr(tool('Search'));
        filter.setAttribute('aria-label',filter.placeholder);
        topics.replaceChildren();
        for (const [name,slug] of help) {
            const body=tool('Help'+slug);
            if(q&&!(tr(name)+' '+tr(body)).toLocaleLowerCase().includes(q))continue;
            topics.append(node('strong',name),node('p',body));
        }
        none.hidden=topics.childElementCount>0;
    }
    filter.addEventListener('input',search);
    const link=node('a',tool('Community'));
    link.href='https://community.cor3.gg/';
    link.target='_blank';link.rel='noopener noreferrer';
    faq.append(node('summary',tool('Search')),filter,topics,none,link);
    root.append(actions,input,status,preview,layout,faq,node('small',tool('About')));
    language.onChanged(()=>{if(staged)summary.textContent=describe(staged);if(layout.open)renderOrder();if(faq.open)search();});
    faq.addEventListener('toggle',()=>{if(faq.open)search();});
    layout.addEventListener('toggle',()=>{if(layout.open)renderOrder();});
    function bindOptions(){
        const inputs = [...document.querySelectorAll<HTMLInputElement>('input[data-relay-option]')];
        const options = inputs.map(el=>el.dataset.relayOption!);
        let revision=0;
        const read=async()=>{
            const stamp=++revision;
            try {
                const saved=await store.get(options);
                if(stamp!==revision||!accountReady)return;
                for(const el of inputs){
                    el.checked=saved[el.dataset.relayOption!]===true;
                    el.indeterminate=false;
                    el.disabled=false;
                }
            } catch {
                if(stamp!==revision)return;
                for(const el of inputs){el.disabled=el.indeterminate=true;}
            }
        };
        for(const el of inputs)el.addEventListener('change',async()=>{
            const key=el.dataset.relayOption!;
            if(!accountReady||!key)return;
            el.disabled=true;
            try{
                const enabled=el.checked;
                await store.set({[key]:enabled});
                if(enabled&&key==='autoCleanupExpiredJobsEnabled')await env.Cor3CenterUi.command({action:'runAutoCleanupFailedJobs'});
            }catch{note('Retry');}
            await read();
        });
        store.onChanged.addListener(changes=>{if(options.some(key=>Object.hasOwn(changes,key)))void read();});
        void read();
    }
    function ready(){
        if(accountReady)return;
        accountReady=true;
        bindOptions();
        for(const btn of actions.querySelectorAll('button'))btn.disabled=false;
        layout.hidden=false;
        let updated=false;
        store.onChanged.addListener(changes=>{
            if (changes.relayPanelOrder){updated=true;reorder(changes.relayPanelOrder.newValue);}
        });
        void store.get('relayPanelOrder').then(d=>{if(!updated)reorder(d.relayPanelOrder);}).catch(()=>note('Retry'));
    }
    window.addEventListener('relay-desk-stale',()=>{
        accountReady=false;
        clear();
        input.value='';
        layout.hidden=true;
        for(const btn of actions.querySelectorAll('button'))btn.disabled=true;
    });
    note();
    void env.Cor3CenterUi.ready.then(scope=>{if(scope)ready();else env.Cor3CenterUi.onBound(ready);});
}
const body = document.getElementById('relayToolsBody');
if(body && runtime) mount(body,runtime);
