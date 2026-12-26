import type {BuildRow} from './loadout-blueprints.ts';

const selector=(name:string)=>'[data-component-name="'+name+'"]';
const shown=(el:HTMLElement)=>el.isConnected&&el.getClientRects().length>0&&
    !el.closest('[hidden],[inert],[aria-hidden=true]')&&getComputedStyle(el).visibility==='visible';
const visible=(root:ParentNode,name:string)=>Array.from(root.querySelectorAll<HTMLElement>(selector(name))).filter(shown);
function unique(root:ParentNode,name:string){
    const all=visible(root,name);
    return all.length===1?all[0]!:null;
}
const label=(text:unknown)=>typeof text==='string'?text.trim().toLowerCase().replace(/\s+/g,' '):'';
const nodeText=(el:HTMLElement|null)=>el?.textContent?.trim()??'';
const enabled=(el:HTMLElement|null):el is HTMLButtonElement=>el instanceof HTMLButtonElement&&!el.disabled&&
    el.getAttribute('aria-disabled')!=='true'&&!el.matches(':disabled')&&getComputedStyle(el).pointerEvents!=='none';
const gameWindow=()=>unique(document,'Application-MARKET');
const pause=()=>new Promise<void>(resolve=>setTimeout(resolve,180));
async function until<T>(read:()=>T|null,valid:()=>boolean,ms=3600) {
    const end=Date.now()+ms;
    for(let i=0;i<24&&valid()&&Date.now()<=end;i++){
        const value=read();
        if(value)return value;
        await pause();
    }
    return null;
}
export function parseCredits(text:string){
    const amount=text.trim().match(/^CR\s*(\d{1,3}(?:[,\u00a0\u202f ]\d{3})+|\d+)$/i)?.[1];
    if(!amount)return null;
    const n=Number(amount.replace(/[,\s]/g,''));
    return Number.isSafeInteger(n)?n:null;
}
function level(text:string) {
    const m=/^(\d{1,2})(?:[.,]\d+)?(?:\s*CRL)?$/i.exec(text);
    return m?Number(m[1]):null;
}
function sameMarket(market:HTMLElement,row:BuildRow){
    const url=unique(market,'MarketHeaderLogo')?.querySelector('img')?.getAttribute('src')??'';
    const name=url.split(/[?#]/)[0]?.split('/').pop()?.toLowerCase()??'';
    const markets={home:['core','cor3'],dark:['dark','d4rk','bmi','bmi-zen'],soyuz:['soyuz'],usol:['usol']};
    return markets[row.market].some(key=>name.startsWith(key+'_')||name.startsWith(key+'.')||name.startsWith(key+'-'));
}
function wallet(market:HTMLElement,row:BuildRow){
    const account=unique(market,'MarketHeaderAccount');
    if(!account||!sameMarket(market,row))return false;
    const credits=parseCredits(nodeText(unique(account,'CrBadgeWrapper')));
    const rep=level(nodeText(unique(account,'MarketHeaderAccountRep')));
    return rep!==null&&row.levelNow!==undefined&&rep>=row.levelNow&&credits!==null&&row.price!==undefined&&credits>=row.price;
}
function stock(text:string){
    // Only accept one positive integer count. A red lock, sold-out label or timer cannot qualify.
    const raw=label(text);
    const match=raw.match(/^(?:available|in stock|left|remaining|剩余|剩餘|库存|庫存|还剩|可用|可購買|残り|在庫|disponible(?:s)?|restant(?:s)?|disponibilidad|restante(?:s)?|verfügbar|vorrätig|übrig|bestand|осталось|доступно|в наличии)?\s*[：:]?\s*(\d{1,6})\s*(?:available|remaining|in stock|left|disponibles?|restants?|restantes?|verfügbar|übrig|шт\.?|个|件|個)?$/u);
    return !!match&&Number(match[1])>0;
}
function cardFor(market:HTMLElement,row:BuildRow){
    const names=visible(market,'LotCardTitle').filter(el=>label(el.textContent)===label(row.name));
    return names.length===1?names[0]!:null;
}
function canOpen(title:HTMLElement,market:HTMLElement,row:BuildRow){
    const card=title.closest<HTMLElement>(selector('LotCard'));
    if(!card||title.tagName!=='SPAN'||title.closest('a,button,[role=button]')||row.state!=='ready'||!row.lotId||!wallet(market,row))return false;
    const type=label(nodeText(unique(card,'LotCardSubType')));
    if(row.slot!=='software'&&type!==row.slot)return false;
    const price=parseCredits(nodeText(unique(card,'LotCardPrice')));
    const rep=level(nodeText(unique(card,'RepBadgeValue')));
    return price===row.price&&rep===row.levelNow&&enabled(unique(card,'LotCardCartButton'))&&
        stock(nodeText(unique(card,'LotCardAvailable')));
}
function confirmButton(market:HTMLElement,row:BuildRow) {
    const pane=unique(market,'ItemSideout');
    const title=cardFor(market,row);
    if(!title||!canOpen(title,market,row)||!pane||label(nodeText(unique(pane,'ItemSideoutItemTitle')))!==label(row.name))return null;
    const footer=unique(pane,'ItemSideoutBuyFooter');
    if(!footer||parseCredits(nodeText(unique(footer,'ItemSideoutCrRow')))!==row.price||
        level(nodeText(unique(footer,'RepBadgeValue')))!==row.levelNow||!stock(nodeText(unique(footer,'ItemSideoutAvailable'))))return null;
    const button=unique(footer,'ItemSideoutBuyButton');
    return enabled(button)?button:null;
}
export type Navigation='visit'|'review'|'changed'|'busy'|'opened';
export interface GuideActions{
    valid:()=>boolean;
    verify:()=>Promise<boolean>;
    observing?:()=>boolean;
    confirmed:(balance?:number)=>void;
    signal:AbortSignal;
}
const observing=new WeakMap<HTMLButtonElement,()=>void>();
// Retry opening an unchanged, read-only control once. Never repeat a game confirmation.
async function openOnceMore<T extends HTMLElement>(read:()=>T|null,valid:()=>boolean,canRetry:()=>boolean,click:()=>void,actions:GuideActions){
    const first=await until(read,valid);
    if(first||!valid()||!canRetry()||!await actions.verify()||!valid()||!canRetry())return first??read();
    if(!read())click();
    return until(read,valid);
}
// Use the game's visible navigation and product title only. A person confirms in the game's own dialog.
// No connection changes, transactions, directional keys, or assumptions about a purchase socket event.
export async function guidePurchase(row:BuildRow,actions:GuideActions):Promise<Navigation>{
    const valid=()=>!actions.signal.aborted&&document.visibilityState==='visible'&&actions.valid();
    if(!valid()||row.state!=='ready'||!row.lotId)return 'changed';
    let market=gameWindow();
    if(!market){
        let map=unique(document,'Application-NETWORK_MAP');
        if(!map){
            const icon=unique(document,'TabBarItem-NETWORK_MAP');
            if(!icon||visible(document,'Application-MARKET').length)return 'visit';
            icon.click();
            map=await openOnceMore(()=>unique(document,'Application-NETWORK_MAP'),valid,
                ()=>!document.querySelector(selector('Application-NETWORK_MAP'))&&!gameWindow()&&unique(document,'TabBarItem-NETWORK_MAP')===icon,
                ()=>icon.click(),actions);
        }
        if(!map||!valid())return 'visit';
        const labels=/^(市场|市場|Market|Mercado|Marché|Markt|Рынок|マーケット|マーケットプレイス|取引所)$/iu;
        const controls=[...map.querySelectorAll<HTMLElement>(selector('ActionsRow')+' button')].filter(btn=>
            shown(btn)&&enabled(btn)&&labels.test(nodeText(btn)));
        const home=/^Home Server$/im.test(map.innerText.split(/\r?\n/).slice(0,5).join('\n'));
        if(controls.length!==1||home!==(row.market==='home'))return 'visit';
        controls[0]!.click();
        const button=controls[0]!,selection=map.innerText.split('\n').slice(0,5).join(' ');
        market=await openOnceMore(()=>{const win=gameWindow();return win&&unique(win,'MarketHeaderAccount')?win:null;},valid,
            ()=>!document.querySelector(selector('Application-MARKET'))&&map===unique(document,'Application-NETWORK_MAP')&&
                map!.innerText.split('\n').slice(0,5).join(' ')===selection&&shown(button)&&enabled(button)&&labels.test(nodeText(button)),
            ()=>button.click(),actions);
    }
    if(!market||!valid()||!sameMarket(market,row))return 'visit';
    const host=market;
    const current=()=>valid()&&gameWindow()===host&&sameMarket(host,row);
    if(visible(host,'ItemSideout').length)return 'busy';
    const field=unique(host,'MarketHeaderSearch')?.querySelector('input');
    if(field&&field.value&&label(field.value)!==label(row.name))return 'busy';
    let item=cardFor(host,row);
    if(!item&&field instanceof HTMLInputElement&&!field.disabled&&!field.readOnly&&shown(field)&&!field.value){
        const write=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
        if(!write)return 'visit';
        write.call(field,row.name);
        field.dispatchEvent(new Event('input',{bubbles:true}));
        item=await openOnceMore(()=>cardFor(host,row),current,()=>!visible(host,'ItemSideout').length&&
            shown(field)&&!field.disabled&&!field.readOnly&&field.value===row.name,()=>field.dispatchEvent(new Event('input',{bubbles:true})),actions);
    }
    if(!item||!current())return 'visit';
    item.scrollIntoView({block:'nearest',inline:'nearest'});
    if(!canOpen(item,host,row)||!await actions.verify()||!current()||visible(host,'ItemSideout').length||
        cardFor(host,row)!==item||!canOpen(item,host,row))return 'changed';
    item.click();
    const buy=await openOnceMore(()=>confirmButton(host,row),current,()=>!host.querySelector(selector('ItemSideout'))&&
        cardFor(host,row)===item&&canOpen(item!,host,row),()=>item!.click(),actions);
    if(!buy||!current()||!await actions.verify()||!current()||confirmButton(host,row)!==buy)return 'changed';
    // Watching one visible native confirmation belongs to the document, independent of C3 being open.
    observing.get(buy)?.();
    const abort=new AbortController();
    const stop=()=>{abort.abort();observing.delete(buy);clearTimeout(timer);};
    const timer=setTimeout(stop,120000);
    observing.set(buy,stop);
    buy.addEventListener('click',event=>{
        if(!event.isTrusted)return;
        const matched=(actions.observing?.()??current())&&gameWindow()===host&&confirmButton(host,row)===buy;
        stop();
        if(matched){
            const account=unique(host,'MarketHeaderAccount');
            const balance=account&&parseCredits(nodeText(unique(account,'CrBadgeWrapper')));
            actions.confirmed(balance??undefined);
        }
    },{signal:abort.signal,capture:true});
    return 'review';
}
