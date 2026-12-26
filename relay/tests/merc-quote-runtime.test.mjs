import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = name => readFileSync(new URL('../extension/' + name, import.meta.url), 'utf8');
const main = source('content-early.js');
const cut = (start, end) => {
    const a = main.indexOf(start);
    const b = main.indexOf(end, a + start.length);
    assert.ok(a >= 0 && b > a, start);
    return main.slice(a, b);
};
const own = value => JSON.parse(JSON.stringify(value));
const origin = 'https://cor3.gg';
const home = { marketType:'home',marketId:'core',mercType:'MERC_CORE',configType:'CONFIG_CORE' };
const usol = { marketType:'usol',marketId:'usol',mercType:'MERC_USOL',configType:'CONFIG_USOL' };
const target = {id:'target',name:'Selected destination',zones:[{id:'target-zone',goals:[{id:'target-goal'}]}]};
const defaultLocation = {id:'default',name:'Skylift Remains',zones:[{id:'default-zone',goals:[{id:'default-goal'}]}]};
const mercQuote = {roundId:'round-1',locationConfigId:'target',hasInsurance:true};
const candidate = id => ({id,status:'AVAILABLE',name:id});
const result = (mercenaryId, quoteRequestId, data = {totalCost:100}) =>
    ({type:'COR3_WS_MERC_CONFIGURE',mercenaryId,quoteRequestId,data});

function fixture() {
    const c = vm.createContext({window:{},setTimeout,clearTimeout});
    for (const asset of ['read-runtime.js','expedition-goals.js','expedition-cost.js','expedition-priority.js']) {
        vm.runInContext(source(asset), c);
    }
    vm.runInContext(cut('  var DEFAULT_LOCATION_NAMES =','  window.__cor3WebVersion = null;'), c);
    const listeners = new Set();
    const timers = new Map();
    const packets = [], configures = [], notices = [];
    let clock = 0, timerId = 0, generation = 1;
    const runtime = c.Cor3ReadRuntimeFactory.create({
        epoch:()=>generation,allowed:()=>true,
        listen:listener=>{listeners.add(listener);return()=>listeners.delete(listener);},
        send:packet=>{packets.push(JSON.parse(packet.slice(2))[1]);return true;},
        pickConfig:(locations,_marketType,pin)=>c.window.__cor3PickLocationConfig(locations,pin),
        configure:(mercenaryId,marketId,locationConfigId,zoneConfigId,goalId,hasInsurance,_onNotSent,quoteRequestId)=>{
            configures.push({mercenaryId,marketId,locationConfigId,zoneConfigId,goalId,hasInsurance,quoteRequestId});
            return true;
        },
        notify:state=>notices.push(state),
        setTimer:(handler,delay)=>{timers.set(++timerId,{handler,at:clock+delay});return timerId;},
        clearTimer:id=>timers.delete(id)
    });
    const emit = data => {for(const listener of [...listeners])listener(data);};
    function advance(ms){
        const end=clock+ms;
        for(;;){
            const next=[...timers].filter(([,timer])=>timer.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];
            if(!next)break;
            timers.delete(next[0]);
            clock=next[1].at;
            next[1].handler();
        }
        clock=end;
    }
    function read(spec, locations, roster, callback){
        runtime.mercenaries(spec,callback);
        emit({type:spec.mercType,data:{mercenaries:roster}});
        advance(500);
        emit({type:spec.configType,data:{locations}});
    }
    return {c,runtime,packets,configures,notices,emit,advance,read,revoke:()=>{generation++;runtime.cancelAll();}};
}

test('scoped quotes use the selected destination and insurance in the ranking',()=>{
    const f=fixture(), results=[];
    const roster=[candidate('affordable-on-target'),candidate('expensive-on-target')];
    f.read({...home,mercQuote},[defaultLocation,target],roster,reply=>results.push(reply));

    const insuredTargetTotals={ 'affordable-on-target':2000, 'expensive-on-target':7000 };
    const insuredDefaultTotals={ 'affordable-on-target':7000, 'expensive-on-target':2000 };
    for(let index=0;index<roster.length;index++){
        const pending=f.configures[index];
        assert.ok(pending, 'each available candidate is quoted once');
        assert.equal(pending.mercenaryId,roster[index].id);
        assert.deepEqual(
            [pending.marketId,pending.locationConfigId,pending.zoneConfigId,pending.goalId,pending.hasInsurance],
            ['core','target','target-zone','target-goal',true]
        );
        assert.equal(typeof pending.quoteRequestId,'string');
        const totals=pending.locationConfigId==='target'?insuredTargetTotals:insuredDefaultTotals;
        f.emit(result(pending.mercenaryId,pending.quoteRequestId,{
            totalCost:totals[pending.mercenaryId]+(pending.hasInsurance?0:-1000),
            durationSeconds:index===0?60:40
        }));
        f.advance(200);
    }

    assert.equal(f.configures.length,2);
    assert.deepEqual(f.packets.map(packet=>packet.event.action),['get.mercenaries','get.config']);
    assert.equal(results.length,1);
    assert.equal(results[0].status,'ok');
    const {selection,rows}=results[0].quoteBatch;
    assert.deepEqual(own(selection),{
        marketId:'core',locationConfigId:'target',zoneConfigId:'target-zone',goalId:'target-goal',hasInsurance:true
    });
    assert.deepEqual(Array.from(rows,row=>[row.merc.id,row.quote.totalCost]),[['affordable-on-target',2000],['expensive-on-target',7000]]);
    const quotes=Object.fromEntries(Array.from(rows,row=>[row.merc.id,row.quote]));
    const policy={locationConfigId:'target',goal:'fast',smartBudgetEnabled:true,applyMercCostLimiter:true,maxMercCost:5000};
    assert.equal(f.c.Cor3ExpeditionPriority.selectMercenary(roster,quotes,policy,100000).id,'affordable-on-target');
});

test('a destination absent from CORE returns an empty confirmed result and can still be quoted in USOL',()=>{
    const f=fixture(), core=[], remote=[];
    f.read({...home,mercQuote},[defaultLocation],[candidate('core-merc')],reply=>core.push(reply));
    assert.equal(f.configures.length,0);
    assert.equal(core[0]?.status,'ok');
    assert.deepEqual(own(core[0].quoteBatch),{selection:null,rows:[]});

    f.read({...usol,mercQuote},[defaultLocation,target],[candidate('remote-merc')],reply=>remote.push(reply));
    const [pending]=f.configures;
    assert.equal(pending.marketId,'usol');
    assert.equal(pending.locationConfigId,'target');
    f.emit(result('remote-merc',pending.quoteRequestId));
    f.advance(200);
    assert.equal(remote[0]?.status,'ok');
    assert.equal(remote[0].quoteBatch.selection.marketId,'usol');
    assert.equal(remote[0].quoteBatch.rows[0].merc.id,'remote-merc');
});

test('old, anonymous and launch configure events cannot finish a new scoped quote',()=>{
    const f=fixture(), old=[], current=[];
    f.read({...home,mercQuote},[defaultLocation,target],[candidate('same-merc')],reply=>old.push(reply));
    const [previous]=f.configures;
    f.revoke();
    assert.equal(old[0]?.status,'cancelled');

    f.read({...home,mercQuote:{...mercQuote,roundId:'round-2',locationConfigId:null,hasInsurance:false}},
        [target,defaultLocation],[candidate('same-merc')],reply=>current.push(reply));
    const [,active]=f.configures;
    assert.notEqual(active.quoteRequestId,previous.quoteRequestId);
    assert.equal(active.locationConfigId,'default');
    assert.equal(active.hasInsurance,false);
    f.emit(result('same-merc',previous.quoteRequestId));
    f.emit(result('somebody-else',active.quoteRequestId));
    f.emit({type:'COR3_WS_MERC_CONFIGURE',mercenaryId:'same-merc',launchTicket:'launch-old',data:{totalCost:1}});
    f.emit(result('same-merc',undefined));
    f.advance(5000);
    assert.deepEqual(current,[]);
    assert.equal(f.notices.at(-1).code,'MERC_CONFIGURE_UNCONFIRMED');
    f.emit(result('same-merc',active.quoteRequestId,{totalCost:200}));
    f.advance(200);
    assert.equal(current.length,1);
    assert.equal(current[0].quoteBatch.rows[0].quote.totalCost,200);
    assert.equal(f.configures.length,2);
});


test('an active quote read does not return its data to a different quote round',()=>{
    const f=fixture(), first=[], second=[];
    f.read({...home,mercQuote},[defaultLocation,target],[candidate('first')],reply=>first.push(reply));
    f.runtime.mercenaries({...home,mercQuote:{...mercQuote,roundId:'different-round'}},reply=>second.push(reply));
    assert.equal(second.length,1);
    assert.notEqual(second[0].status,'ok');
    assert.equal(f.configures.length,1);
    const [pending]=f.configures;
    f.emit(result('first',pending.quoteRequestId));
    f.advance(200);
    assert.equal(first[0]?.status,'ok');
    assert.deepEqual(Array.from(first[0].quoteBatch.rows,entry=>entry.merc.id),['first']);
});

test('the actual MAIN relay forwards scoped quote identity to the reader and completion',()=>{
    const batch={selection:null,rows:[]};
    const calls=[], posts=[];
    const makeReader=kind=>(...args)=>{
        calls.push([kind,args.at(-1)]);
        const callback=args[kind==='CORE'?1:0];
        callback({status:'ok',quoteBatch:batch});
    };
    const window={
        __cor3RequestMercenaries:makeReader('CORE'),
        __cor3RequestUsolMercenaries:makeReader('USOL'),
        postMessage:(data,to)=>posts.push([own(data),to])
    };
    const c=vm.createContext({window,location:{origin},cor3AutomationAllowed:()=>true});
    vm.runInContext(cut('  function readMercRoster(', '  function installMessageListener()'),c);
    vm.runInContext('function dispatch(event){'+cut(
        '      if (event.origin === location.origin && event.data?.type === "COR3_REQUEST_MERCENARIES")',
        '      if (event.data && event.data.type === "COR3_REQUEST_EXPEDITION_CONFIG")'
    )+'}',c);
    for(const [name,type,done] of [
        ['CORE','COR3_REQUEST_MERCENARIES','COR3_CORE_MERCS_DONE'],
        ['USOL','COR3_REQUEST_USOL_MERCENARIES','COR3_USOL_MERCS_DONE']
    ]){
        c.dispatch({origin,source:window,data:{type,mercDispatchTicket:'dispatch',mercQuote}});
        assert.deepEqual(own(calls.at(-1)),[name,mercQuote]);
        const [[completion,to]]=posts.splice(0);
        assert.equal(to,origin);
        assert.deepEqual(completion,{
            type:done,status:'ok',mercDispatchTicket:'dispatch',mercQuoteRoundId:'round-1',quoteBatch:batch
        });
    }
});

test('a roster-only read retains the historical quote-free behavior',()=>{
    const f=fixture(), replies=[];
    f.read({...home,rosterOnly:true,mercQuote},[defaultLocation,target],[candidate('merc')],reply=>replies.push(reply));
    assert.equal(f.configures.length,0);
    assert.deepEqual(f.packets.map(packet=>packet.event.action),['get.mercenaries','get.config']);
    assert.deepEqual(own(replies[0]),{status:'ok'});
});


function mainQuoteFixture(){
    const socket={}, otherSocket={}, posts=[], queued=[];
    const window={postMessage:(data,to)=>posts.push([own(data),to])};
    const c=vm.createContext({
        window,location:{origin},HOME_MARKET_ID:'core',getActiveSocket:()=>socket,
        wsSend:(message,onNotSent,_onUnconfirmed,_observer,beforeSend)=>{
            queued.push({packet:JSON.parse(message.slice(2))[1],beforeSend,onNotSent});
            return true;
        }
    });
    vm.runInContext(cut('  window.__cor3PendingMercConfigures = [];','  window.__cor3RequestUsolMercenaries ='),c);
    vm.runInContext(cut('  function handleMercConfigureReceipt(', '  function handleWsMessage('),c);
    return {c,socket,otherSocket,posts,queued,window};
}

test('the actual MAIN quote receipt requires a sent request and a compatible socket and selection',()=>{
    const f=mainQuoteFixture(), id='relay-merc-quote-20';
    const selection={mercenaryId:'same-merc',marketId:'core',locationConfigId:'target',zoneConfigId:'target-zone',
        goalId:'target-goal',hasInsurance:true};
    assert.equal(f.window.__cor3RequestMercConfigure(...Object.values(selection),()=>assert.fail('sent'),id),true);
    const [request]=f.queued;
    assert.deepEqual(request.packet,{event:{name:'expeditions',action:'configure'},data:selection,requestId:id});
    const data={selection,totalCost:2000};

    f.c.handleMercConfigureReceipt({requestId:id,data},f.socket);
    assert.deepEqual(f.posts,[],'queued is not sent');
    assert.equal(request.beforeSend(f.socket),true);
    f.c.handleMercConfigureReceipt({requestId:id,data},f.otherSocket);
    f.c.handleMercConfigureReceipt({requestId:'relay-merc-quote-19',data},f.socket);
    f.c.handleMercConfigureReceipt({data:{selection:{...selection,hasInsurance:false},totalCost:1}},f.socket);
    assert.deepEqual(f.posts,[]);
    assert.equal(f.window.__cor3PendingMercConfigures.length,1);

    f.c.handleMercConfigureReceipt({data},f.socket);
    assert.deepEqual(f.posts,[[{
        type:'COR3_WS_MERC_CONFIGURE',launchTicket:null,quoteRequestId:id,mercenaryId:'same-merc',error:null,data
    },origin]]);
    f.c.handleMercConfigureReceipt({requestId:id,data},f.socket);
    assert.equal(f.posts.length,1,'late duplicates are discarded');
    assert.equal(f.window.__cor3PendingMercConfigures.length,0);
});

test('an echoed quote ID with a contradictory target is returned only as an error',()=>{
    const f=mainQuoteFixture(), id='relay-merc-quote-1';
    f.window.__cor3RequestMercConfigure('same-merc','core','target','target-zone','target-goal',true,null,id);
    assert.equal(f.queued[0].beforeSend(f.socket),true);
    f.c.handleMercConfigureReceipt({
        requestId:id,data:{selection:{locationConfigId:'old-target'},totalCost:1}
    },f.socket);
    assert.equal(f.posts[0][0].quoteRequestId,id);
    assert.equal(f.posts[0][0].error.code,'MERC_QUOTE_CONTEXT_MISMATCH');
    assert.equal(f.window.__cor3PendingMercConfigures.length,0);
});

test('a missing configure settles its reader and the next round ignores the delayed response',()=>{
    const f=fixture(),reports=[],spec={...home,mercQuote};
    f.read(spec,[target],[candidate('m')],r=>reports.push(r));
    f.advance(12501);
    assert.equal(reports[0].code,'MERC_CONFIGURE_UNCONFIRMED');
    assert.equal(f.runtime.active(),0);
    f.read({...home,mercQuote:{...mercQuote,roundId:'next'}},[target],[candidate('m')],r=>reports.push(r));
    f.emit(result('m',f.configures[0].quoteRequestId));
    f.advance(200);
    assert.equal(reports.length,1);
    f.emit(result('m',f.configures[1].quoteRequestId));
    f.advance(200);
    assert.equal(reports[1].status,'ok');
});
test('retiring a quote releases its socket slot without allowing a delayed quote to authorize a new purchase',()=>{
    const f=mainQuoteFixture();
    for(const n of [1,2]){
        assert.equal(f.window.__cor3RequestMercConfigure('m','core','loc','zone','goal',false,()=>{},'relay-merc-quote-'+n),true);
        f.queued[n-1].beforeSend(f.socket);
        if(n===1)f.window.__cor3RetireMercConfigure(f.window.__cor3PendingMercConfigures[0]);
    }
    for(const requestId of ['relay-merc-quote-1',undefined]){
        f.c.handleMercConfigureReceipt({requestId,data:{totalCost:100}},f.socket);
    }
    assert.equal(f.posts.length,0);
    f.c.handleMercConfigureReceipt({requestId:'relay-merc-quote-2',data:{totalCost:200}},f.socket);
    assert.equal(f.posts.length,1);
    assert.equal(f.posts[0][0].data.totalCost,200);
});
