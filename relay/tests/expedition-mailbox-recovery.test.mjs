import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const file = name => readFileSync(new URL('../extension/' + name, import.meta.url), 'utf8');
const content = file('content.js');
const early = file('content-early.js');
const origin = 'https://fixture.invalid';
const mailRead = 'COR3_REQUEST_EXPEDITION_MAIL';

function page() {
    const messages = [], logs = [];
    const listeners = new Map();
    const timers = new Map();
    let scope = { accountId: 'FREEL_FF000001-0001', documentId: 'present' };
    let generation = 1;
    let permitted = true;
    let clock = 0;
    let timerId = 0;
    let mailbox;
    const window = {
        addEventListener: (event, listener) => listeners.set(event, listener),
        postMessage: message => messages.push(message),
    };
    const context = vm.createContext({
        window,
        location: { origin },
        navigator: { onLine: true },
        isContextValid: () => true,
        networkScope: () => scope,
        sameRecoveryScope: (a, b) => a?.accountId === b?.accountId && a?.documentId === b?.documentId,
        cor3AutomationAllowed: () => permitted,
        Cor3CenterStore: { onChanged: { addListener() {} } },
        runtimeLog: {log:(...args)=>logs.push(args)},
        Cor3Automation: {
            snapshot: () => ({ generation }),
            validRun: expected => permitted && expected === generation,
        },
        Cor3ExpeditionMailbox: {
            create({ send }) {
                return (mailbox = {
                    requestMail: data => send(mailRead,data),
                    onMail: event => event.action === 'get.state' && Array.isArray(event.data?.messages),
                    debug:()=>({pending:0,queue:0}),
                    onTransport:()=>logs.push(['socket']),
                    onGameplay:sorting=>logs.push(['sorting',sorting]),
                    receiveStash:state=>logs.push(['stash',state.stashRevision]),
                    wake() {},
                });
            },
        },
        chrome: { runtime: { onMessage: { addListener() {} } } },
        networkObservers: new Set(),
        timedActivityRunning: () => false,
        _sorting2: false,
        setTimeout(fn, wait) {
            timers.set(++timerId, { fn, at: clock + wait });
            return timerId;
        },
        clearTimeout: id => timers.delete(id),
    });
    const start = content.indexOf('  // Reward mail is account-scoped');
    const end = content.indexOf('  // src/content/drone.js', start);
    vm.runInContext(content.slice(start, end), context);
    return {
        mailbox,logs,
        reads: () => messages.filter(message => message.type === mailRead).length,
        routes: () => messages.filter(message=>message.type===mailRead).map(message=>message.viaStash?'stash':'mail'),
        sorting: value => { context._sorting2=value; },
        time(ms) {
            const endTime = clock + ms;
            for (;;) {
                const next = [...timers].sort(([, a], [, b]) => a.at - b.at)[0];
                if (!next || next[1].at > endTime) break;
                timers.delete(next[0]);
                clock = next[1].at;
                next[1].fn();
            }
            clock = endTime;
        },
        receive(data, receivedOrigin = origin) {
            listeners.get('message')({ source: window, origin: receivedOrigin, data });
        },
        replaceDocument() {
            scope = { ...scope, documentId: 'replacement' };
            generation++;
        },
        revoke: () => { permitted = false; },
    };
}

test('a lost startup mail response gets two spaced reads and a real socket wake can restart it', () => {
    const p = page();
    p.mailbox.requestMail();
    p.mailbox.requestMail();
    p.receive({ type: 'COR3_EXPEDITION_MAIL_TRANSPORT_READY' });
    assert.equal(p.reads(), 1);
    p.time(19999);
    assert.equal(p.reads(), 1);
    p.time(1);
    assert.equal(p.reads(), 2);
    p.time(120000);
    assert.equal(p.reads(), 3);
    assert.deepEqual(p.routes(),['mail','stash','mail']);
    assert.equal(p.logs.filter(([code])=>code==='expedition-mail.read-unconfirmed').length,1);
    p.receive({ type: 'COR3_EXPEDITION_MAIL_TRANSPORT_READY' });
    assert.equal(p.reads(), 4);
});

test('a valid empty mailbox stops retries, while malformed and foreign responses do not', () => {
    const p = page();
    p.mailbox.requestMail();
    p.receive({ type: 'COR3_WS_MAIL', action: 'get.state', data: null });
    p.receive({ type: 'COR3_WS_MAIL', action: 'get.state', data: { messages: [] } }, 'https://other.invalid');
    p.time(20000);
    assert.equal(p.reads(), 2);
    p.receive({ type: 'COR3_WS_MAIL', action: 'get.state', data: { messages: [] } });
    p.time(120000);
    assert.equal(p.reads(), 2);
    assert.equal(p.logs.filter(([code])=>code==='expedition-mail.state').length,1);
    assert.equal(p.logs.some(([code])=>code==='expedition-mail.read-unconfirmed'),false);
});

test('the stash fallback waits for a retry with no local sort',()=>{
    const p=page();
    p.sorting(true);
    p.mailbox.requestMail();
    p.time(20000);
    assert.deepEqual(p.routes(),['mail','mail']);
    p.sorting(false);
    p.time(20000);
    assert.deepEqual(p.routes(),['mail','mail','stash']);
    p.time(60000);
    assert.equal(p.reads(),3);
});

test('a replaced document or revoked generation cannot retry the previous mailbox read', () => {
    const p = page();
    p.mailbox.requestMail();
    p.replaceDocument();
    p.time(20000);
    assert.equal(p.reads(), 1);
    p.mailbox.requestMail();
    assert.equal(p.reads(), 2);
    p.revoke();
    p.time(120000);
    assert.equal(p.reads(), 2);
});

test('mail room and queued get.state stay bound to their original socket', async () => {
    let active = { readyState: 1 };
    const original = active;
    const replacement = { readyState: 1 };
    const joins = [];
    const sent = [];
    const context = vm.createContext({
        OrigWebSocket: { OPEN: 1 },
        cor3AutomationAllowed:()=>true,
        rewardLocalSorting:false,
        rewardStashSorting:false,
        rewardStashStaged:false,
        rewardSaleEpoch:0,
        rewardStashProof:null,
        getActiveSocket: () => active,
        window: {},
        enterRooms(rooms, beforeSend, forceLeave) {
            assert.equal(forceLeave,true);
            let finish;
            const pending = new Promise(resolve => { finish = resolve; });
            joins.push({ rooms, beforeSend, finish });
            return pending;
        },
        wsSend(packet, _notSent, _ambiguous, _observer, beforeSend) {
            sent.push({ packet, beforeSend });
        },
    });
    const start = early.indexOf('  function requestExpeditionStashProof(');
    const end = early.indexOf('  window.__cor3RequestSpecialists', start);
    vm.runInContext(early.slice(start, end), context);

    context.requestExpeditionMailState();
    assert.equal(joins[0].rooms[0], 'mail');
    assert.equal(joins[0].beforeSend(original), true);
    active = replacement;
    joins[0].finish(true);
    await Promise.resolve();
    assert.equal(joins[0].beforeSend(replacement), false);
    assert.equal(sent.length, 0);

    context.requestExpeditionMailState();
    joins[1].finish(true);
    await Promise.resolve();
    assert.deepEqual(JSON.parse(sent[0].packet.slice(2))[1].event, { name: 'mail', action: 'get.state' });
    assert.equal(sent[0].beforeSend(replacement), true);
    active = original;
    assert.equal(sent[0].beforeSend(original), false);

    context.requestExpeditionMailState(true);
    assert.equal(joins[2].rooms[0],'stash');
    assert.equal(joins[2].beforeSend(original),true);
    context.rewardSaleEpoch++;
    assert.equal(joins[2].beforeSend(original),false);
    context.rewardStashSorting=true;
    joins[2].finish(true);
    await Promise.resolve();
    assert.equal(sent.length,1);
    context.requestExpeditionMailState(true);
    assert.equal(joins.length,3);

    // A sorting verification request reads state on the current socket without
    // leaving the stash room or submitting a warehouse action.
    context.requestExpeditionStashProof();
    assert.equal(joins.length,3);
    assert.deepEqual(JSON.parse(sent[1].packet.slice(2))[1].event, { name:'stash', action:'get.state' });
    assert.equal(sent[1].beforeSend(original),true);
    assert.equal(sent[1].beforeSend(replacement),false);
    context.rewardLocalSorting=true;
    assert.equal(sent[1].beforeSend(original),false);
});

test('a mail refresh leaves the room even when the native client joined without Relay',async()=>{
    const packets=[], socket={};
    const context=vm.createContext({
        window:{__cor3MasterGate:{snapshot:()=>({generation:1})}},
        packetStamp:()=>({generation:1,abort:0}),
        getMarketRefreshAbortId:()=>0,
        cor3AutomationAllowed:()=>true,
        getCapturedBearerToken:()=>null,
        setTimeout:fn=>queueMicrotask(fn),
        wsSend(message,_notSent,_unconfirmed,_observer,beforeSend){
            if(beforeSend && !beforeSend(socket))return false;
            packets.push(JSON.parse(message.slice(2)));
            return true;
        },
    });
    const start=early.indexOf('  function humanDelay(');
    const end=early.indexOf('  // src/content-early/http-intercept.js',start);
    vm.runInContext(early.slice(start,end),context);
    assert.equal(await context.enterRooms(['mail'], candidate=>!candidate||candidate===socket, true),true);
    assert.deepEqual(packets.map(([action,payload])=>[action,payload.room]),[['leave-room','mail'],['join-room','mail']]);
});

test('the isolated mailbox uses verified warehouse and gameplay observations only',()=>{
    const p=page();
    p.receive({type:'COR3_WS_GAMEPLAY',sorting:true});
    p.receive({type:'COR3_WS_GAMEPLAY',data:{gameplayBlockReason:null}});
    p.receive({type:'COR3_WS_STASH',stashRevision:null});
    p.receive({type:'COR3_WS_STASH',stashRevision:3});
    p.receive({type:'COR3_EXPEDITION_MAIL_TRANSPORT_READY'});
    assert.deepEqual(p.logs,[['sorting',true],['stash',3],['socket'],['expedition-mail.read-started']]);
});

test('queued reward claims wait for actual sorting and cannot cross sockets',()=>{
    let active={readyState:1};
    const original=active, replacement={readyState:1};
    const queued=[],results=[];
    const c=vm.createContext({
        window:{postMessage:data=>results.push(data)},
        location:{origin},
        getActiveSocket:()=>active,
        packetStamp:()=>({at:0}),
        wsSend(packet,notSent,_ambiguous,_observer,beforeSend){
            queued.push({packet,notSent,beforeSend});
            return true;
        },
    });
    const state=early.slice(early.indexOf('  let rewardStashSerial ='),early.indexOf('  function handleMercConfigureReceipt('));
    const claims=early.slice(early.indexOf('  function sendRewardMail('),early.indexOf('  window.__cor3RequestSpecialists'));
    vm.runInContext(state+claims,c);
    const full={event:{action:'get.state'},data:{items:[],sortingTable:{items:[]}}};
    const partial={event:{action:'move.item'},data:full.data};

    c.window.__cor3MailClaimAll('reward','relay-mail-queued','EXPEDITION');
    const claim=queued[0];
    assert.equal(claim.beforeSend(original),true);
    c.observeRewardStash({...full,data:{items:[],sortingTable:{items:[{}]}}},original);
    c.observeRewardStash(partial,original);
    assert.equal(claim.beforeSend(original),false);
    assert.equal(c.observeRewardStash(full,replacement),null);
    assert.equal(claim.beforeSend(original),false);
    c.observeRewardStash(full,original);
    assert.equal(claim.beforeSend(original),true);
    vm.runInContext('rewardLocalSorting=true',c);
    assert.equal(claim.beforeSend(original),false);
    vm.runInContext('rewardLocalSorting=false',c);
    active=replacement;
    assert.equal(claim.beforeSend(replacement),false);
    claim.notSent();
    assert.equal(results[0].transport,'not-sent');
});

test('C3 records mailbox changes and transport stages without request identities',()=>{
    const p=page();
    const state={type:'COR3_WS_MAIL',action:'get.state',data:{messages:[]}};
    p.receive(state);
    p.receive(state);
    for(const transport of ['sent','unknown','not-sent'])
        p.receive({type:'COR3_WS_MAIL',action:'claim.all',requestId:'private-id',transport});
    assert.deepEqual(p.logs.map(log=>log[0]),[
        'expedition-mail.state','expedition-mail.claim-sent',
        'expedition-mail.claim-send-unconfirmed','expedition-mail.claim-not-sent',
    ]);
    assert.doesNotMatch(JSON.stringify(p.logs),/private-id/);
});

test('a reward arriving during an older mailbox read gets one fresh read after that reply',()=>{
    const p=page();
    const state={type:'COR3_WS_MAIL',action:'get.state',data:{messages:[]}};
    p.mailbox.requestMail();
    p.mailbox.requestMail({afterCurrent:true});
    p.mailbox.requestMail({afterCurrent:true});
    assert.equal(p.reads(),1);
    p.receive(state);
    assert.equal(p.reads(),2);
    p.receive(state);
    p.time(90000);
    assert.equal(p.reads(),2);
});

test('a mailbox retry started after a new reward also serves as that reward’s fresh read',()=>{
    const p=page();
    p.mailbox.requestMail();
    p.mailbox.requestMail({afterCurrent:true});
    p.time(20000);
    assert.equal(p.reads(),2);
    p.receive({type:'COR3_WS_MAIL',action:'get.state',data:{messages:[]}});
    p.time(90000);
    assert.equal(p.reads(),2);
});

test('manual official sort checks the table, closes once and rechecks before the single sort',async()=>{
 const c=vm.createContext({});
 vm.runInContext(content.slice(content.indexOf('  async function runOfficialSort('),content.indexOf('  function startOfficialSort(')),c);
 for(const open of [true,false]){
  const log=[];let first=true;
  await c.runOfficialSort(async action=>{log.push(action);const table=open&&first;first=false;return {open:table};},async ms=>log.push(ms));
  assert.deepEqual(log,open?['get.state','close.sorting-table',5000,'get.state','sort']:['get.state','sort']);
 }
 const blocked=[];
 await assert.rejects(c.runOfficialSort(async a=>{blocked.push(a);return {open:true};},async()=>{}),/STASH_TABLE_OPEN/);
 assert.deepEqual(blocked,['get.state','close.sorting-table','get.state']);
 const timeout=[];
 await assert.rejects(c.runOfficialSort(async a=>{timeout.push(a);if(a==='sort')throw Error('timeout');return {open:false};},async()=>{}),/timeout/);
 assert.deepEqual(timeout,['get.state','sort']);
});
test('official sort transport cancels a queued operation after its original socket changed',()=>{
 let socket={readyState:1},gate;
 const replies=[],c=vm.createContext({getActiveSocket:()=>socket,OrigWebSocket:{OPEN:1},rewardLocalSorting:true,
  cor3AutomationAllowed:()=>true,location:{origin},window:{postMessage:x=>replies.push(x)},setTimeout:()=>1,clearTimeout(){},
  wsSend:(wire,no,unknown,watch,before)=>{gate=before;return true;}});
 vm.runInContext(early.slice(early.indexOf('  var officialSortPending'),early.indexOf('  window.__cor3StashMoveItem = function')),c);
 c.officialSortStep({id:'relay-sort-'+'a'.repeat(36),action:'sort'});
 assert.equal(gate(),true);socket={readyState:1};assert.equal(gate(),false);
 c.officialSortStep({id:'relay-sort-'+'b'.repeat(36),action:'sort'});
 assert.equal(replies.length,1);assert.equal(replies[0].ok,false);
});
