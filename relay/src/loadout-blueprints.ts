// Per-target peaks from the December 2026 community catalog. See relay/LOADOUT.md.
// Only titles and reference facts live here. No fake game IDs, purchase entitlements or credentials.
type Fields=Record<string,unknown>;
type Market='home'|'dark'|'soyuz'|'usol';
type Slot='cpu'|'gpu'|'ram'|'psu'|'software';
type Ability='HACK'|'SEARCH'|'DECRYPT';
type Reference=[market:Market,level:number,credits:number];
type Goal={ability:Ability;target:string;software:string;peak:number};
export type Blueprint={id:string;parts:Record<Exclude<Slot,'software'>,string>;goals:Goal[]};
type Markets=Record<string,{id:string;key:string}>;
export type Part={name:string;slot:Slot;market:Market;level:number;reference:number};
const references:Record<string,Reference>={
    '8Pro Series 1870':['usol',2,61320], 'OmniFlow 12.35X':['home',5,83835],
    'Hex Lattice 14+':['dark',2,28340], 'I-Partner C16-10':['soyuz',2,52560],
    'Force Industry 22C':['usol',2,59400], 'SupraPix 41.0':['dark',5,82420],
    'Hepta gen19 Binary':['usol',3,71040], 'C-Stack 10.8':['soyuz',3,67680],
    'Obelisk-8 3500':['dark',5,52260],
    'Porter-triX lr8':['usol',3,74760], 'L8K TRG 02':['dark',1,23790],
    'Screener Pro r10':['usol',1,41160], 'RE-nova v3.0':['home',2,15755],
    '5CRYPt0L 09':['dark',3,42250], 'A/Bver 410':['soyuz',2,44640],
    'Lyapun AA8':['soyuz',3,82560], 'H0pp3R ced/p 03':['dark',4,97890],
    'D-Badger v2.2':['home',4,28290], '5CRYPt0L 0J':['dark',3,108550],
};
const goals=(ability:Ability,software:string,peak:number,...targets:string[]):Goal[]=>targets.map(target=>({ability,target,software,peak}));
const rig=(cpu:string,gpu='SupraPix 41.0',ram='C-Stack 10.8')=>({cpu,gpu,ram,psu:'Obelisk-8 3500'});
const classic=goals('DECRYPT','5CRYPt0L 09',38,'.eb52x','.ab52p','.eb54x');
export const blueprints:Blueprint[]=[
    {id:'hybrid',parts:rig('8Pro Series 1870','Force Industry 22C'),goals:[
        ...goals('HACK','Porter-triX lr8',24,'CEDRT private','USOL public','USOL private','D4RK T4'),
        ...goals('SEARCH','L8K TRG 02',28,'D4RK T4','D4RK 2IV','SOYUZ public','USOL public','USOL private')]},
    {id:'sweep',parts:rig('8Pro Series 1870','Force Industry 22C','Hepta gen19 Binary'),goals:[
        ...goals('SEARCH','Screener Pro r10',36,'CEDRT public','CEDRT private','D4RK/B1N')]},
    {id:'soyuz',parts:rig('I-Partner C16-10'),goals:[
        ...goals('HACK','A/Bver 410',26,'SOYUZ public'),...goals('DECRYPT','Lyapun AA8',33,'.12vvsh','.xvct'),
        ...goals('HACK','RE-nova v3.0',35,'EMERMODE'),...goals('SEARCH','RE-nova v3.0',28,'EMERMODE'),...classic]},
    {id:'classic',parts:rig('Hex Lattice 14+'),goals:[
        ...classic,...goals('HACK','H0pp3R ced/p 03',21,'CEDRT public'),...goals('HACK','D-Badger v2.2',36,'D4RK/B1N')]},
    {id:'jjqv',parts:rig('OmniFlow 12.35X'),goals:goals('DECRYPT','5CRYPt0L 0J',30,'.jjqv')},
];
export const normalizeName=(text:unknown)=>typeof text==='string'?text.trim().replace(/\s+/g,' ').toLowerCase():'';
export function matchBuild(build:unknown,ability:unknown,target:unknown){
    const profile=blueprints.find(b=>b.id===build);
    const goal=profile?.goals.find(g=>g.ability===ability&&g.target===target);
    if(!profile||!goal)return null;
    const parts:Part[]=Object.entries({...profile.parts,software:goal.software}).map(([slot,name])=>{
        const [market,level,reference]=references[name]!;
        return {slot:slot as Slot,name,market,level,reference};
    });
    return {goal,profile,parts};
}
const record=(value:unknown):Fields|null=>value&&typeof value==='object'&&!Array.isArray(value)?value as Fields:null;
const number=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const textId=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const recent=(at:unknown,now:number,ms:number)=>number(at)&&at>0&&at<=now&&now-at<=ms;
export type OfferState='owned'|'unknown'|'stale'|'absent'|'locked'|'stock'|'funds'|'ready'|'ambiguous'|'pending';
const quoteLifetime=120000;
type Quote={state:OfferState;price?:number;lotId?:string;levelNow?:number;balance?:number;validUntil?:number};
export type BuildRow=Part & Quote;
const unavailable=(v:unknown)=>v!=null&&v!==false&&v!=='';
function offer(part:Part,cache:Fields,markets:Markets,now:number):Quote{
    const market=markets[part.market];
    if(!market)return {state:'unknown'};
    const data=record(cache[market.key]);
    if(part.market!=='home'&&cache[part.market+'MarketAvailable']===false)return {state:'stale'};
    if(!data||record(data.market)?.id!==market.id||data.relayLotsMarketId!==market.id||
        !recent(data.relayLotsReadAt,now,quoteLifetime)||!recent(data.relayOptionsReadAt,now,quoteLifetime)||!Array.isArray(data.lots))return {state:'stale'};
    const failure=cache[market.key+'QuoteInvalidAt'];
    if(number(failure)&&(Number(data.relayOptionsReadAt)<=failure||Number(data.relayLotsReadAt)<=failure))return {state:'stale'};
    const rows=data.lots.filter(l=>normalizeName(record(record(l)?.details)?.name)===normalizeName(part.name));
    if(!rows.length)return {state:'absent'};
    if(rows.length!==1)return {state:'ambiguous'};
    const lot=record(rows[0])!;
    const expected=part.slot==='software'?'SOFTWARE':'HARDWARE';
    const id=lot.id;
    const category=normalizeName(record(lot.details)?.category??record(lot.details)?.slot);
    if(category&&part.slot!=='software'&&category!==part.slot&&category!=='hardware')return {state:'ambiguous'};
    if(!textId(id)||data.lots.filter(x=>record(x)?.id===id).length!==1||
        String(lot.category).toUpperCase()!==expected||(lot.marketId!=null&&lot.marketId!==market.id)||
        !number(lot.price)||!lot.price||(lot.currency!=null&&lot.currency!=='CR'))return {state:'unknown'};
    const price=lot.price, level=record(data.reputation)?.level, need=lot.accessLevel, balance=data.userCredits;
    if(unavailable(lot.lockedByQuest)||unavailable(lot.unavailableReason)||unavailable(lot.isLocked)||lot.isAvailable===false||
        lot.canBuy===false||lot.isPurchased===true||lot.isOwned===true)return {state:'locked',price};
    if(!number(lot.availableCount)||!number(level)||!number(need)||!number(balance))return {state:'unknown',price};
    if(!lot.availableCount)return {state:'stock',price};
    if(level<need)return {state:'locked',price};
    if(price>balance)return {state:'funds',price,balance};
    return {state:'ready',price,lotId:id,levelNow:need,balance,
        validUntil:Math.min(Number(data.relayOptionsReadAt),Number(data.relayLotsReadAt))+quoteLifetime};
}

export function inspectBuild(cache:Fields,markets:Markets,selected:Fields,now:number){
    const match=matchBuild(selected.build,selected.ability,selected.target);
    if(!match)return null;
    const data=record(cache.loadoutData),equipped=record(data?.equippedHardware);
    const owned=(kind:'hardware'|'software')=>{
        if(!data||!equipped||cache.loadoutError||!recent(cache.loadoutUpdatedAt,now,300000))return null;
        const stock=kind==='hardware'?data.ownedHardware:data.ownedSoftware;
        const active=kind==='hardware'?Object.values(equipped):data.equippedSoftware;
        if(!Array.isArray(stock)||!Array.isArray(active)||stock.length+active.length>256)return null;
        const names=new Map<string,string>(),slots=new Map<string,string>();
        for(const [slot,row] of Object.entries(equipped)) {
            const key=record(row)?.id;
            if(kind==='hardware'&&textId(key))slots.set(key,slot.toLowerCase());
        }
        for(const item of [...stock,...active]){
            if(!item)continue;
            const row=record(item);
            if(!row||!textId(row.id))return null;
            const name=normalizeName(row.name);
            const slot=normalizeName(row.category??row.slot);
            if(kind==='hardware'&&slot&&slot!=='hardware'){
                if(slots.has(row.id)&&slots.get(row.id)!==slot)return null;
                slots.set(row.id,slot);
            }
            if(name&&names.get(row.id)&&names.get(row.id)!==name)return null;
            if(name||!names.has(row.id))names.set(row.id,name);
        }
        return [...names].map(([key,name])=>({name,slot:slots.get(key)}));
    };
    const hw=owned('hardware'),sw=owned('software');
    const parts=match.parts.map((part):BuildRow=>{
        const names=part.slot==='software'?sw:hw;
        if(!names)return {...part,state:'unknown'};
        const found=names.filter(entry=>entry.name===normalizeName(part.name));
        if(found.length)return {...part,state:found.length===1&&(part.slot==='software'||found[0]!.slot===part.slot)?'owned':'ambiguous'};
        if(names.some(entry=>!entry.name))return {...part,state:'unknown'};
        const result=offer(part,cache,markets,now);
        const hold=record(record(cache.loadoutPurchaseCheckV1)?.[part.name]);
        if(hold&&number(hold.at)){
            const site=markets[part.market], market=site&&record(cache[site.key]);
            const after=hold.at+12000;
            const unchanged=result.state==='ready'&&result.price===hold.price&&result.lotId===hold.lotId&&result.balance===hold.balance;
            const checked=number(market?.relayOptionsReadAt)&&market.relayOptionsReadAt>=after&&number(market.relayLotsReadAt)&&
                market.relayLotsReadAt>=after&&number(cache.loadoutUpdatedAt)&&cache.loadoutUpdatedAt>=after&&cache.loadoutAction==='get.options';
            if(!(checked&&unchanged))return {...part,state:'pending',...(result.price!==undefined?{price:result.price}:{})};
        }
        return {...part,...result};
    });
    const missing=parts.filter(row=>row.state!=='owned');
    const cost=missing.every(row=>row.price!==undefined)?missing.reduce((sum,row)=>sum+row.price!,0):null;
    const estimated=missing.reduce((sum,row)=>sum+(row.price??row.reference),0);
    const proofTimes=missing.map(row=>{
        const site=markets[row.market], data=site&&record(cache[site.key]);
        if(!data||row.state==='stale'||!number(data.relayOptionsReadAt)||!number(data.relayLotsReadAt))return 0;
        return Math.min(data.relayOptionsReadAt,data.relayLotsReadAt);
    });
    const times=proofTimes.filter(at=>at>0);
    return {parts,cost,estimated,missing:missing.length,goal:match.goal,quotedAt:missing.length?Math.min(...proofTimes):now,
        expiresAt:times.length?Math.min(...times)+quoteLifetime:0};
}
export type Report=NonNullable<ReturnType<typeof inspectBuild>>;
