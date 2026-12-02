import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../extension/content-early.js', import.meta.url), 'utf8');
const state = source.slice(source.indexOf('  let rewardStashSerial ='), source.indexOf('  function handleWsMessage('));
const sale = source.slice(source.indexOf('  function sellRewardSpace('), source.indexOf('  window.__cor3SellItem'));
const requestId = 'relay-sale-00000000-0000-0000-0000-000000000001';
const snapshot = (sorting = []) => ({event:{action:'update.state'},data:{items:[],sortingTable:{items:sorting}}});

function fixture() {
    const socket={}, messages=[], sent=[], timers=[];
    let activeSocket=socket, clock=0, timed=[], generation=1, aborted=0, allowed=true, queued=null, uncertain=false, reads=0;
    const gate={snapshot:()=>({generation})};
    const c=vm.createContext({
        window:{__cor3MasterGate:gate,postMessage:value=>messages.push({...value}),__cor3RequestStash:()=>reads++},
        Cor3PageLifetime:{timedWindows:()=>timed},
        location:{origin:'https://cor3.gg'},
        packetStamp:()=>({generation,abort:aborted,at:clock}),
        packetValid:stamp=>stamp.generation===generation&&stamp.abort===aborted&&clock>=stamp.at&&clock-stamp.at<=5000,
        cor3AutomationAllowed:()=>allowed,
        getMarketRefreshAbortId:()=>aborted,
        getActiveSocket:()=>activeSocket,
        setTimeout:handler=>timers.push(handler),
        wsSend:(message,onNotSent,onUnconfirmed,_observer,beforeSend)=>{
            if(uncertain){onUnconfirmed();return false;}
            queued=()=>{
                if(!beforeSend()){onNotSent();return;}
                sent.push(JSON.parse(message.slice(2))[1]);
            };
            return true;
        }
    });
    vm.runInContext(state+sale,c);
    const observe=(value=snapshot(),where=socket)=>c.observeRewardStash(value,where);
    const begin=(revision,extra={})=>c.sellRewardSpace({itemId:'stock',quantity:2,requestId,expectedStashRevision:revision,...extra});
    return {c,messages,sent,observe,begin,
        flush:()=>queued?.(), time:n=>{clock=n;}, timed:()=>{timed=[{}];}, stop:()=>{generation++;allowed=false;},
        socketSwap:()=>{activeSocket={};}, abort:()=>{aborted++;}, uncertain:()=>{uncertain=true;},
        refresh:()=>{for(const timer of timers.splice(0))timer();return reads;}
    };
}

test('automatic stock sale uses the exact fresh warehouse observation at transport time',()=>{
    const f=fixture();
    f.begin(f.observe());
    f.flush();
    assert.deepEqual(f.sent,[{event:{name:'stash',action:'sell.item'},data:{itemId:'stock',quantity:2},requestId}]);
    assert.deepEqual(f.messages,[]);
    assert.equal(f.refresh(),1);
});

test('a new stock observation, sorting, changed socket or timed game delays release unsent sale once',()=>{
    for(const scenario of [
        f=>f.observe(), f=>f.observe(snapshot([{}])), f=>f.timed(), f=>f.socketSwap(),
        f=>f.time(5001), f=>f.time(-1), f=>f.stop(), f=>f.abort(),
        f=>vm.runInContext('rewardSaleEpoch++',f.c), f=>vm.runInContext('rewardStashSorting=true',f.c)
    ]){
        const f=fixture();
        f.begin(f.observe());
        scenario(f);
        f.flush();f.flush();
        assert.deepEqual(f.messages,[{type:'COR3_REWARD_SALE_TRANSPORT',requestId,outcome:'not-sent'}]);
        assert.deepEqual(f.sent,[]);
        assert.equal(f.refresh(),0);
    }
});

test('malformed or minigame observations never authorize a sale, and uncertain socket send emits no not-sent receipt',()=>{
    const f=fixture();
    assert.equal(f.observe(snapshot(),{__cor3IsMinigame:true}),null);
    f.begin(null);
    assert.equal(f.messages.length,1);
    const h=fixture();
    h.uncertain();
    h.begin(h.observe());
    assert.deepEqual(h.messages,[]);
});

test('a warehouse refresh scheduled by the sale skips a timed activity that starts afterward',()=>{
    const f=fixture();
    f.begin(f.observe());
    f.flush();
    f.timed();
    assert.equal(f.refresh(),0);
});
