import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const context=vm.createContext({});
for(const module of ['job-batch','loadout-presets','inpage-controls-core']){
    vm.runInContext(readFileSync(new URL('../extension/'+module+'.js',import.meta.url),'utf8'),context);
}
const markets=context.Cor3JobBatchFactory.markets;
const model=context.Cor3LoadoutPresets;
const now=1000000;
const role={build:'jjqv',ability:'DECRYPT',target:'.jjqv'};
function fixture(){
    const part=model.inspectBuild({},markets,role,now).parts[0];
    const lot={id:'test-lot',category:'HARDWARE',currency:'CR',marketId:markets.home.id,price:part.reference,accessLevel:5,
        availableCount:1,details:{name:part.name,category:'CPU'}};
    const data={loadoutAction:'get.options',loadoutUpdatedAt:now,loadoutData:{ownedHardware:[],ownedSoftware:[],equippedSoftware:[],
        equippedHardware:Object.fromEntries(['cpu','gpu','ram','psu'].map(k=>[k,{id:'installed-'+k,name:'installed '+k,category:k}]))},
        marketData:{market:{id:markets.home.id},relayLotsReadAt:now,relayLotsMarketId:markets.home.id,relayOptionsReadAt:now,
            reputation:{level:5},lots:[lot],userCredits:200000}};
    return {lot,data,part,market:data.marketData,read:()=>model.inspectBuild(data,markets,role,now).parts[0]};
}

test('every direction describes a complete kit, with distinct targets per build and no invented prices',()=>{
    const catalog=model.blueprints;
    assert.equal(catalog.length,5);
    const unique=new Set();
    for(const item of catalog)for(const goal of item.goals){
        const plan=model.inspectBuild({},markets,{...goal,build:item.id},now);
        assert.equal(plan.parts.length,5);
        assert.equal(plan.missing,5);
        assert.equal(plan.cost,null);
        assert.ok(goal.peak>0);
        assert.ok(plan.parts.every(p=>p.state==='unknown'&&p.reference>0&&p.level>=1&&markets[p.market]));
        unique.add([item.id,goal.ability,goal.target].join(':'));
    }
    assert.equal(unique.size,26);
});

test('purchase assistance requires recent independent price and level evidence in the correct market',()=>{
    assert.equal(fixture().read().state,'ready');
    for(const [tweak,expect] of [
        [f=>f.market.relayOptionsReadAt-=120001,'stale'],
        [f=>f.market.relayLotsReadAt-=120001,'stale'],
        [f=>f.data.marketDataQuoteInvalidAt=now,'stale'],
        [f=>f.market.relayLotsMarketId=markets.dark.id,'stale'],
        [f=>f.lot.details.category='GPU','ambiguous'],
        [f=>f.lot.currency='USD','unknown'],
        [f=>f.lot.marketId=markets.usol.id,'unknown'],
        [f=>f.lot.canBuy=false,'locked'],
        [f=>f.lot.lockedByQuest=true,'locked'],
        [f=>f.market.reputation.level=4,'locked'],
        [f=>f.lot.availableCount=0,'stock'],
        [f=>f.market.userCredits=f.lot.price-1,'funds'],
        [f=>f.market.lots.push({...f.lot,id:'second'}),'ambiguous'],
        [f=>f.data.loadoutData.ownedHardware.push({id:'gpu-other',name:f.part.name,category:'GPU'}),'ambiguous'],
    ]){
        const f=fixture();tweak(f);
        assert.equal(f.read().state,expect,String(tweak));
    }
});

test('only an actual inventory item proves delivery; age alone never authorizes another purchase after a debit',()=>{
    const f=fixture();
    const {balance,price,lotId}=f.read();
    f.data.loadoutPurchaseCheckV1={[f.part.name]:{at:now-1000,balance,price,lotId}};
    assert.equal(f.read().state,'pending');
    f.data.loadoutPurchaseCheckV1[f.part.name].at=now-125000;
    f.market.userCredits-=price;
    assert.equal(f.read().state,'pending');
    f.market.userCredits=balance;
    assert.equal(f.read().state,'ready');
    f.data.loadoutAction='equip.hardware';
    assert.equal(f.read().state,'pending');
    f.data.loadoutData.ownedHardware.push({id:'cpu-exact',category:'CPU',name:f.part.name});
    assert.equal(f.read().state,'owned');
});

test('each ready item uses the older of its own options and lots for expiry',()=>{
    const f=fixture();
    f.market.relayLotsReadAt=now-110000;
    assert.equal(f.read().validUntil,now+10000);
    f.market.relayOptionsReadAt=now-118000;
    assert.equal(f.read().validUntil,now+2000);
    f.market.relayOptionsReadAt=now-120001;
    assert.equal(f.read().state,'stale');
    assert.equal(f.read().validUntil,undefined);
});

test('a price check is scoped to one named market on the admitted page',async()=>{
    const scope={accountId:'FREEL_FF000009-0009',documentId:'test'};
    const sent=[];
    const c=context.Cor3InPageControlsFactory.create({identity:{snapshot:()=>scope},allowed:()=>true,
        now:()=>now,admit:async()=>({allowed:true,snapshot:scope}),store:{get:async()=>({})},
        dispatch:async request=>{sent.push([request.action,request.centerIdentityDocumentId]);return {success:true};}});
    for(const market of ['home','dark','soyuz','usol'])await c.refresh('quote:'+market,scope);
    await assert.rejects(c.refresh('quote:other',scope),/PAGE_ACTION_UNSUPPORTED/);
    await assert.rejects(c.refresh('quote:usol',{...scope,documentId:'changed'}),/PAGE_/);
    assert.deepEqual(sent,['requestMarket','requestDarkMarket','requestSoyuzMarket','requestUsolMarket'].map(action=>[action,'test']));
});

test('opening a product requires the same admitted document and an idle equipment queue',async()=>{
    const {data}=fixture();
    const scope={accountId:'FREEL_FF000009-0009',documentId:'test'};
    let queue=null;
    const c=context.Cor3InPageControlsFactory.create({identity:{snapshot:()=>scope},allowed:()=>true,
        now:()=>now,admit:async()=>({allowed:true,snapshot:scope}),store:{get:async()=>data},queue:()=>queue});
    await assert.rejects(c.inspectBuild(role,scope,true),/PAGE_EQUIPMENT_PENDING/);
    queue={...scope,documentId:'other'};
    await assert.rejects(c.inspectBuild(role,scope,true),/PAGE_EQUIPMENT_PENDING/);
    queue={...scope,queued:['other']};
    await assert.rejects(c.inspectBuild(role,scope,true),/PAGE_EQUIPMENT_PENDING/);
    queue={...scope,queued:[]};
    assert.equal((await c.inspectBuild(role,scope,true)).parts[0].state,'ready');
});
