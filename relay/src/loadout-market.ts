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
    for(let i=0;i<=Math.ceil(ms/180)&&valid()&&Date.now()<=end;i++){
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
export const marketServer = {home:'Home Server', dark:'D4RK RM7CE', soyuz:'SRM7-M', usol:'URM7-M'} as const;
export type Navigation='visit'|'review'|'changed'|'busy'|'notFound'|'unavailable'|'switchMarket'|'connectionPending';
export interface GuideActions{
    valid:()=>boolean;
    verify:()=>Promise<boolean>;
    progress?:(step:'routing'|'connecting'|'locating')=>void;
    observing?:()=>boolean;
    confirmed:(balance?:number)=>void;
    signal:AbortSignal;
}
const observing=new WeakMap<HTMLButtonElement,()=>void>();
// A native Cancel click can close C3 before the game removes the item drawer.
// Check the actual pending review when C3 next opens, without a background poll.
export function reviewVisible(row:BuildRow){
    const market=gameWindow();
    const buy=market&&confirmButton(market,row);
    return !!buy&&observing.has(buy);
}
// Retry opening an unchanged, read-only control once. Never repeat a game confirmation.
async function openOnceMore<T extends HTMLElement>(read:()=>T|null,valid:()=>boolean,canRetry:()=>boolean,click:()=>void,actions:GuideActions){
    const first=await until(read,valid);
    if(first||!valid()||!canRetry()||!await actions.verify()||!valid()||!canRetry())return first??read();
    if(!read())click();
    return until(read,valid);
}

const networkMap=()=>unique(document,'Application-NETWORK_MAP');
const marketPresent=()=>!!document.querySelector(selector('Application-MARKET'));
const panelName=(map:HTMLElement)=>label(unique(map,'ServerInfoPanel')?.innerText.split(/\r?\n/,1)[0]);
const marketLabels=/^(市场|市場|Market|Mercado|Marché|Markt|Рынок|マーケット|マーケットプレイス|取引所)$/iu;
function mapNode(map:HTMLElement,destination:string){
    const layer=unique(map,'NodesLayer');
    if(!layer)return null;
    // The icon flags connected servers, not the selected one. Faction names also repeat on the map.
    const matches:HTMLElement[]=[];
    for(const node of layer.children){
        const name=[...node.querySelectorAll('span')].find(el=>label(el.textContent)===destination&&
            !el.closest('.network-map-server-icon')&&shown(el));
        if(!name)continue;
        const icons=[...node.querySelectorAll<HTMLElement>('.network-map-server-icon')].filter(shown);
        if(icons.length!==1)return null;
        matches.push(icons[0]!);
    }
    const icon=matches[0];
    return matches.length===1&&icon?.tagName==='DIV'&&!icon.closest('a,button,[role=button]')&&
        getComputedStyle(icon).pointerEvents!=='none'?icon:null;
}
function marketAction(map:HTMLElement,destination:string){
    const panel=unique(map,'ServerInfoPanel');
    if(!panel||panelName(map)!==destination)return null;
    const bar=unique(panel,'ActionsRow');
    if(!bar)return null;
    // HOME has a text button. On public servers the shop icon sits next to Login and Disconnect.
    const controls=[...bar.querySelectorAll('button')].filter(btn=>shown(btn)&&enabled(btn)&&
        (marketLabels.test(nodeText(btn))||(!nodeText(btn)&&btn.closest(selector('MarketIconButton')))));
    return controls.length===1?controls[0]!:null;
}

// A disconnected public market replaces the shop icon with one in-game Connect button.
// Match just that game panel. Login, disconnect, other servers and connection prompts are never targets.
function publicShopConnect(map:HTMLElement,destination:string){
    if(destination===label(marketServer.home)||panelName(map)!==destination)return null;
    const panel=unique(map,'ServerInfoPanel');
    if(!panel||label(nodeText(unique(panel,'PanelStatusRowStatusValue')))!=='online')return null;
    const type=label(panel.innerText.split(/\r?\n/)[1]);
    if(!/^(?:public(?: (?:server|服务器|伺服器|サーバー|servidor|serveur|сервер))?|сервер public|serveur public|servidor público|öffentlicher server|публичный сервер|公開サーバー|公共服务器)$/iu.test(type))return null;
    const bar=unique(panel,'ActionsRow');
    const buttons=bar?[...bar.querySelectorAll('button')].filter(shown):[];
    const button=buttons[0];
    return buttons.length===1&&button&&enabled(button)&&
        /^(连接|連接|Connect|Conectar|Se connecter|Connexion|Verbinden|Подключиться|接続|接続する)$/iu.test(nodeText(button))?button:null;
}

function searchInput(host:HTMLElement){
    const box=unique(host,'MarketHeaderSearch');
    return box instanceof HTMLInputElement?box:box?.querySelector('input')??null;
}
function plainShopClose(host:HTMLElement){
    if(!unique(host,'MarketHome')||!unique(host,'MarketHeaderLogo')||!visible(host,'LotCard').length||
        visible(host,'ItemSideout').length||host.querySelector('dialog[open],[role=dialog],[contenteditable=true]'))return null;
    const search=searchInput(host);
    if([...host.querySelectorAll('input,textarea,select')].some(field=>field!==search||search.value))return null;
    const close=unique(host,'close-app-btn');
    return close&&getComputedStyle(close).pointerEvents!=='none'?close:null;
}

// The map can place the right node outside the clipped viewport. If clicking it did not select
// anything, use the map's own search as the single retry. Do not overwrite a player's search.
async function selectServer(map:HTMLElement,server:string,onMap:()=>boolean,actions:GuideActions){
    const destination=label(server);
    const selected=()=>panelName(map)===destination;
    const start=await until(()=>panelName(map)||null,onMap,1500);
    if(!onMap()||selected())return onMap()&&selected();
    const unchanged=()=>{
        const name=panelName(map);
        return onMap()&&(!name||name===start||name===destination);
    };
    const node=await until(()=>selected()?map:mapNode(map,destination),unchanged);
    const canSelect=()=>unchanged()&&!selected()&&node!==map&&node===mapNode(map,destination);
    if(!node||!canSelect())return onMap()&&selected();
    node.click();
    if(await until(()=>selected()||null,unchanged,1500))return true;
    if(!canSelect()||!await actions.verify()||!canSelect())return onMap()&&selected();
    const field=unique(map,'MapServerSearchField');
    const input=()=>field?.querySelector('input')??null;
    if(!field){
        node.click();
        return !!await until(()=>selected()||null,unchanged);
    }
    if(!input())field.click();
    const search=await until(input,unchanged,1200);
    if(!search||!canSelect()||!shown(search)||search.disabled||search.readOnly||search.value)return onMap()&&selected();
    const write=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
    if(!write)return false;
    const enter=(value:string)=>{
        write.call(search,value);
        search.dispatchEvent(new Event('input',{bubbles:true}));
    };
    enter(server);
    const ownsText=()=>input()===search&&search.value===server;
    const found=await until(()=>selected()||null,()=>unchanged()&&(selected()||ownsText()));
    if(onMap()&&ownsText())enter('');
    return !!found&&onMap()&&selected();
}

async function visitMarket(row:BuildRow,actions:GuideActions,valid:()=>boolean):Promise<HTMLElement|Navigation>{
    const destination=label(marketServer[row.market]);
    const current=gameWindow();
    if(current){
        if(sameMarket(current,row))return current;
        // Only dismiss a plain catalog. Preserve any open item, edits or unfinished game operation.
        if(!plainShopClose(current)||!await actions.verify()||!valid()||gameWindow()!==current)return 'switchMarket';
        if(sameMarket(current,row))return current;
        const close=plainShopClose(current);
        if(!close)return 'switchMarket';
        close.click();
        if(!await until(()=>!marketPresent()||null,valid))return 'switchMarket';
    }
    if(!valid()||marketPresent())return 'visit';
    let map=networkMap();
    if(!map){
        const icon=unique(document,'TabBarItem-NETWORK_MAP');
        if(!icon||visible(document,'Application-NETWORK_MAP').length)return 'visit';
        icon.click();
        map=await openOnceMore(networkMap,valid,()=>!document.querySelector(selector('Application-NETWORK_MAP'))&&
            !marketPresent()&&unique(document,'TabBarItem-NETWORK_MAP')===icon,()=>icon.click(),actions);
    }
    if(!map||!valid())return 'visit';
    const host=map;
    const onMap=()=>valid()&&networkMap()===host&&!marketPresent();
    const selected=()=>panelName(host)===destination;
    if(!selected()&&!await selectServer(host,marketServer[row.market],onMap,actions))return 'visit';
    const holding=()=>onMap()&&selected();
    const action=()=>marketAction(host,destination);
    const connect=()=>publicShopConnect(host,destination);
    const initial=await until(()=>action()??connect(),holding);
    if(!initial||!holding())return 'unavailable';
    if(!action()&&connect()){
        if(!await actions.verify())return 'changed';
        if(!holding())return 'visit';
        const button=connect();
        if(button){
            actions.progress?.('connecting');
            button.click();
        }
        // No retries for Connect. Wait through the disabled spinner for a verified market icon.
        if(!await until(action,holding,8000))return 'connectionPending';
    }
    // The map replaces its actions row after connecting. Re-resolve the unique shop
    // under the same selected server after each asynchronous read. Never click a
    // retained reference, a Login control or a newly selected server.
    const currentShop=()=>holding()?action():null;
    if(!holding())return 'visit';
    if(!await actions.verify())return 'changed';
    if(!holding())return 'visit';
    if(!currentShop()){
        // The game can briefly disable the icon while it replaces the connected panel.
        if(!await until(currentShop,holding,1500))return holding()?'unavailable':'visit';
        if(!await actions.verify())return 'changed';
    }
    const shopButton=currentShop();
    if(!shopButton)return 'unavailable';
    shopButton.click();
    const loaded=()=>{
        const win=gameWindow();
        return win&&sameMarket(win,row)&&unique(win,'MarketHeaderAccount')?win:null;
    };
    const shop=await openOnceMore(loaded,valid,()=>!!currentShop(),()=>currentShop()?.click(),actions);
    return shop??(marketPresent()?'switchMarket':'unavailable');
}

// Navigate with visible game controls. A person confirms in the game's own dialog.
// No transactions, directional keys, or assumptions about a purchase socket event.
export async function guidePurchase(row:BuildRow,actions:GuideActions):Promise<Navigation>{
    const valid=()=>!actions.signal.aborted&&document.visibilityState==='visible'&&actions.valid();
    if(!valid()||row.state!=='ready'||!row.lotId)return 'changed';
    actions.progress?.('routing');
    const host=await visitMarket(row,actions,valid);
    if(typeof host==='string')return host;
    const current=()=>valid()&&gameWindow()===host&&sameMarket(host,row);
    if(!current())return 'changed';
    actions.progress?.('locating');
    let buy=confirmButton(host,row);
    if(!buy){
        if(visible(host,'ItemSideout').length)return 'busy';
        const field=searchInput(host);
        const clean=()=>{
            const query=searchInput(host)?.value;
            return !visible(host,'ItemSideout').length&&(!query||label(query)===label(row.name));
        };
        if(!clean())return 'busy';
        const live=()=>current()&&clean();
        const find=()=>cardFor(host,row);
        let item=find();
        if(!item&&field instanceof HTMLInputElement&&!field.disabled&&!field.readOnly&&shown(field)&&!field.value){
            const write=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
            if(!write)return 'notFound';
            write.call(field,row.name);
            field.dispatchEvent(new Event('input',{bubbles:true}));
            item=await openOnceMore(find,live,()=>field===searchInput(host)&&shown(field)&&
                !field.disabled&&!field.readOnly&&field.value===row.name,()=>field.dispatchEvent(new Event('input',{bubbles:true})),actions);
        }else if(!item)item=await until(find,live);
        if(!item||!live())return 'notFound';
        item.scrollIntoView({block:'nearest',inline:'nearest'});
        const currentTitle=()=>{
            const title=live()?find():null;
            return title&&canOpen(title,host,row)?title:null;
        };
        if(!currentTitle()||!await actions.verify())return 'changed';
        const title=currentTitle();
        if(!title)return 'changed';
        title.click();
        buy=await openOnceMore(()=>confirmButton(host,row),current,()=>!host.querySelector(selector('ItemSideout'))&&
            !!currentTitle(),()=>currentTitle()?.click(),actions);
    }
    if(!buy||!current()||!await actions.verify()||!current())return 'changed';
    buy=confirmButton(host,row);
    if(!buy)return 'changed';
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
