import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import vm from 'node:vm';
import { test } from 'node:test';

const runtime=vm.createContext({crypto:webcrypto});
for(const name of ['stash-space','expedition-mailbox']){
    vm.runInContext(readFileSync(new URL('../extension/'+name+'.js',import.meta.url),'utf8'),runtime);
}
const stock={id:'cheap',location:'stash',x:0,y:0,width:1,height:1,quantity:1,tier:'COMMON',source:'EXPEDITION',canSell:true,canDelete:true,canCraft:false,sellPrice:5};
const snapshot=items=>({gridWidth:1,usableRows:1,maxCapacity:1,currentUsage:items.length,sortingTable:{items:[]},items});
const pending=(source='DRONE_MISSION')=>({id:'m',status:'PENDING',attachments:[{id:'a',source,sourceId:'mission',type:'ITEM',width:1,height:1,claimedAt:null}]});
function harness(prefs={}){
    const out=[],timers=new Map(),data={...prefs};
    let seq=0,clock=0,scope={accountId:'FREEL_FF000001-1001',documentId:'doc1'},owner=null,stashRevision=0,reserveHook,readHook;
    const mailbox=runtime.Cor3ExpeditionMailbox.create({
        scope:()=>scope,allowed:()=>true,owner:()=>owner,now:()=>clock,
        store:{
            get:async()=>readHook?readHook({...data}):({...data}),set:async values=>Object.assign(data,values),
            async rewardSaleIntent({ action, messageId, token, itemId, quantity }){
                const key='expeditionRewardSale:'+messageId;
                if(action==='release'){
                    if(data[key]?.token===token&&data[key]?.documentId===scope.documentId)delete data[key];
                    return {};
                }
                if(data[key]||data.autoSellForExpeditionRewards!==true)return {reserved:false};
                data[key]={token,itemId,quantity,documentId:scope.documentId};
                reserveHook?.();
                return {reserved:true};
            }
        },
        send:(type,args)=>out.push({type,...args}),
        delay:(fn,wait)=>{const id=++seq;timers.set(id,{fn,at:clock+wait});return id;},
        cancel:id=>timers.delete(id)
    });
    const flush=async(ms=0)=>{
        const end=clock+ms;
        for(;;){
            for(let i=0;i<30;i++)await Promise.resolve();
            const next=[...timers].filter(([,job])=>job.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];
            if(!next){clock=end;return;}
            timers.delete(next[0]);clock=next[1].at;next[1].fn();
        }
    };
    return {mailbox,out,data,flush,withScope:value=>{scope=value;},withOwner:value=>{owner=value;},
        onReserve:callback=>reserveHook=callback,
        onRead:callback=>readHook=callback,
        stash:items=>mailbox.receiveStash({action:'update.state',stash:snapshot(items),stashRevision:++stashRevision}),
        mail:(...messages)=>mailbox.onMail({action:'update.state',data:{messages}}),
        of:type=>out.filter(x=>x.type===type)};
}

test('default claims expedition and drone rewards with their launch switches off',async()=>{
    for(const [source,key] of [['EXPEDITION','autoSendMerc'],['DRONE_MISSION','autoDrone']]){
        const h=harness({[key]:{enabled:false}});
        h.mailbox.watch(source,'mission');
        h.mail(pending(source));
        await h.flush();
        assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
        h.mailbox.onMail({action:'claim.all',data:{results:[{attachmentId:'someone-else',status:'claimed'}]}});
        h.mail();
        await h.flush(100);
        assert.equal(h.of('COR3_MAIL_CLAIMED').length,0);
        h.mailbox.onMail({action:'claim.all',data:{results:[{attachmentId:'a',status:'claimed'}]}});
        h.mail({...pending(source),status:'CLAIMED'});
        await h.flush(700);
        assert.equal(h.of('COR3_MAIL_CLAIMED').length,1);
    }
});

test('preserves explicit claim off and drone pause',async()=>{
    for(const preference of [{autoDrone:{autoClaim:false}},{autoDrone:{paused:true}},{autoSendMerc:{autoClaim:false}}]){
        const h=harness(preference);
        h.mail(pending(preference.autoSendMerc?'EXPEDITION':'DRONE_MISSION'));
        await h.flush(800);
        assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    }
});

test('an old pending snapshot cannot block a later read that verifies a native drone claim',async()=>{
    const h=harness(),message=pending();
    h.mailbox.watch('DRONE_MISSION','mission');
    h.mail(message);
    await h.flush(60000);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
    const reads=h.of('COR3_REQUEST_EXPEDITION_MAIL').length;
    h.mailbox.watch('DRONE_MISSION','mission');
    assert.equal(h.of('COR3_REQUEST_EXPEDITION_MAIL').length,reads+1);
    h.mail(message);
    await h.flush(1000);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
    assert.equal(h.of('COR3_MAIL_CLAIMED').length,0);
    h.mail({...message,status:'CLAIMED'});
    await h.flush(1000);
    assert.equal(h.of('COR3_MAIL_CLAIMED').length,1);
    assert.equal(h.of('COR3_MAIL_CLAIMED')[0].sourceId,'mission');
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
});

test('capacity waits with sale disabled, then claims when the user frees a slot',async()=>{
    const h=harness();
    h.stash([stock]);h.mail(pending());await h.flush(700);
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    assert.equal(h.data.expeditionMailNotice,'expedition-mail.capacity');
    h.stash([]);await h.flush(700);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
});

test('opt-in requires fresh complete stock and waits for free space before claiming',async()=>{
    const h=harness({autoSellForExpeditionRewards:true});
    h.mail(pending());await h.flush();
    assert.equal(h.of('COR3_REQUEST_STASH').length,1);
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    h.stash([stock]);await h.flush();
    assert.equal(h.of('COR3_SELL_ITEM').length,1);
    assert.equal(h.data['expeditionRewardSale:m'].itemId,'cheap');
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    h.stash([stock]);await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    h.stash([]);await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
});

test('an uncertain sale is never repeated after the document changes',async()=>{
    const h=harness({autoSellForExpeditionRewards:true});
    h.stash([stock]);h.mail(pending());await h.flush();
    assert.equal(h.of('COR3_SELL_ITEM').length,1);
    await h.flush(13000);
    assert.equal(h.data.expeditionMailNotice,'expedition-mail.sale-unknown');
    h.withScope({accountId:'FREEL_FF000001-1001',documentId:'doc2'});
    h.stash([stock]);h.mail(pending());await h.flush(1000);
    assert.equal(h.of('COR3_SELL_ITEM').length,1);
});

test('no entitlement or sale while stock reads time out or another owner is busy',async()=>{
    const h=harness({autoSellForExpeditionRewards:true});
    h.withOwner('auto-jobs');
    h.mail(pending());
    await h.flush(10000);
    assert.equal(h.of('COR3_REQUEST_STASH').length,0);
    h.withOwner(null);await h.flush(5000);
    assert.equal(h.of('COR3_REQUEST_STASH').length,1);
    await h.flush(40000);
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
    assert.equal(h.of('COR3_MAIL_CLAIMED').length,0);
});

test('a change of account while waiting discards the previous warehouse result',async()=>{
    const h=harness({autoSellForExpeditionRewards:true});
    h.mail(pending());
    await h.flush();
    h.withScope({accountId:'FREEL_FF000002-1001',documentId:'doc2'});
    h.stash([stock]);await h.flush(20000);
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
});

test('while sorting, waits. A generic capacity error never authorizes sale',async()=>{
    const h=harness({autoSellForExpeditionRewards:true,stashSorting:true});
    h.stash([]);h.mail(pending());await h.flush(800);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    h.data.stashSorting=false;h.mailbox.settingsChanged({stashSorting:{newValue:false}});await h.flush();
    const [{requestId}]=h.of('COR3_MAIL_CLAIM_ALL');
    h.mailbox.onMail({action:'claim.all',requestId,error:'capacity check timed out'});
    await h.flush(800);
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
});


test('an empty mailbox push is not confirmation, but a matching receipt can confirm a removed message',async()=>{
    const h=harness();
    h.mailbox.watch('DRONE_MISSION','mission');
    h.mail(pending());await h.flush();
    h.mail();await h.flush(100);
    assert.equal(h.of('COR3_MAIL_CLAIMED').length,0);
    h.mailbox.onMail({action:'claim.all',data:{results:[{attachmentId:'a',status:'claimed'}]}});
    await h.flush(700);
    assert.equal(h.of('COR3_MAIL_CLAIMED').length,1);
});

test('turning off sale after reservation releases only the definitely unsent ownership record',async()=>{
    const h=harness({autoSellForExpeditionRewards:true});
    h.onReserve(()=>{h.data.autoSellForExpeditionRewards=false;});
    h.stash([stock]);h.mail(pending());
    await h.flush(700);
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    assert.equal(h.data['expeditionRewardSale:m'],undefined);
    h.onReserve(null);
    h.data.autoSellForExpeditionRewards=true;
    h.mailbox.settingsChanged({autoSellForExpeditionRewards:{newValue:true}});
    await h.flush(700);
    const [sale]=h.of('COR3_SELL_ITEM');
    assert.equal(sale.expectedStashRevision,1);
    assert.match(sale.requestId,/^relay-sale-/);
});

test('only matching proven-unsent sale evidence releases a dispatched reservation',async()=>{
    const h=harness({autoSellForExpeditionRewards:true});
    h.stash([stock]);h.mail(pending());
    await h.flush();
    const [{requestId}]=h.of('COR3_SELL_ITEM');
    h.mailbox.onSaleTransport('unrelated','not-sent');
    await h.flush();
    assert.equal(h.data['expeditionRewardSale:m'].token,requestId);
    h.mailbox.onSaleTransport(requestId,'not-sent');
    await h.flush(1000);
    assert.equal(h.data['expeditionRewardSale:m'],undefined);
    assert.equal(h.of('COR3_SELL_ITEM').length,1);
});

test('retry an exactly matched unsent claim once only after new mailbox state',async()=>{
    const h=harness();
    h.mail(pending());await h.flush();
    const [{requestId}]=h.of('COR3_MAIL_CLAIM_ALL');
    h.mailbox.onMail({action:'claim.all',requestId:'unrelated',transport:'not-sent'});
    await h.flush(700);
    assert.equal(h.of('COR3_REQUEST_EXPEDITION_MAIL').length,0);
    h.mailbox.onMail({action:'claim.all',requestId,transport:'not-sent'});
    await h.flush(700);
    assert.equal(h.of('COR3_REQUEST_EXPEDITION_MAIL').length,1);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
    h.mail(pending());await h.flush(700);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,2);
    assert.notEqual(h.of('COR3_MAIL_CLAIM_ALL')[1].requestId,requestId);
    h.mailbox.onMail({action:'claim.all',requestId:h.of('COR3_MAIL_CLAIM_ALL')[1].requestId,transport:'not-sent'});
    await h.flush(700);
    h.mail(pending());await h.flush(700);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,2);
});

test('a lost claim acknowledgement is held until positive mailbox evidence arrives',async()=>{
    const h=harness();
    h.mailbox.watch('DRONE_MISSION','mission');
    h.mail(pending());await h.flush(16000);
    h.mail(pending());await h.flush(700);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
    assert.equal(h.of('COR3_MAIL_CLAIMED').length,0);
    h.mail({id:'m',status:'CLAIMED'});await h.flush(700);
    assert.equal(h.of('COR3_MAIL_CLAIMED').length,1);
});

test('placement cannot advance on a parent message ID alone or a different explicit request ID',async()=>{
    const h=harness();
    const message=pending();
    message.attachments.push({...message.attachments[0],id:'b'});
    h.mailbox.receiveStash({action:'update.state',stash:{...snapshot([]),gridWidth:2,maxCapacity:2},stashRevision:1});
    h.mail(message);await h.flush();
    const [{requestId}]=h.of('COR3_MAIL_CLAIM_ALL');
    h.mailbox.onMail({action:'claim.all',requestId,error:'stash full'});
    await h.flush();
    const [first]=h.of('COR3_MAIL_CLAIM_ITEM');
    assert.equal(first.attachmentId,'a');
    h.mailbox.onMail({action:'claim.item',data:{messageId:message.id,status:'claimed'}});
    h.mailbox.onMail({action:'claim.item',requestId:'previous',data:{attachmentId:'a',status:'claimed'}});
    await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ITEM').length,1);
    h.mailbox.onMail({action:'claim.item',data:{messageId:message.id,attachmentId:'a',status:'claimed'}});
    await h.flush();
    const [,second]=h.of('COR3_MAIL_CLAIM_ITEM');
    assert.equal(second.attachmentId,'b');
    assert.notEqual(second.requestId,first.requestId);
});

test('mail bridge reports confirmed unsent only; ambiguous socket failures are silent',()=>{
    const early=readFileSync(new URL('../extension/content-early.js',import.meta.url),'utf8');
    const bridge=early.slice(early.indexOf('  function sendRewardMail('),early.indexOf('  window.__cor3RequestSpecialists'));
    const messages=[];
    let mode='queued', callbacks;
    const c=vm.createContext({
        location:{origin:'https://fixture.invalid'},
        window:{postMessage:data=>messages.push(data)},
        wsSend(_packet,notSent,unknown){
            callbacks={notSent,unknown};
            if(mode==='ambiguous')unknown();
            return mode==='queued';
        }
    });
    vm.runInContext(bridge,c);
    assert.equal(c.window.__cor3MailClaimAll('synthetic','relay-mail-queued'),true);
    callbacks.notSent();callbacks.notSent();
    assert.equal(messages.length,1);
    assert.equal(messages[0].requestId,'relay-mail-queued');
    assert.equal(messages[0].transport,'not-sent');
    mode='ambiguous';
    assert.equal(c.window.__cor3MailClaimAll('synthetic','relay-mail-ambiguous'),false);
    assert.equal(messages.length,1);
    mode='refused';
    assert.equal(c.window.__cor3MailClaimAll('synthetic','relay-mail-refused'),false);
    assert.equal(messages.length,2);
    assert.equal(messages[1].requestId,'relay-mail-refused');
});

test('edited minimum keeps protect the selected stack through the sale reservation boundary',async()=>{
    const h=harness({autoSellForExpeditionRewards:true});
    h.onReserve(()=>{h.data.expeditionRewardKeepRules=[{name:'Common Part',quantity:1}];});
    h.stash([{...stock,name:'Common Part'}]);h.mail(pending());
    await h.flush(1000);
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    assert.equal(h.data['expeditionRewardSale:m'],undefined);
    h.onReserve(null);
    h.data.expeditionRewardKeepRules=[];
    h.mailbox.settingsChanged({expeditionRewardKeepRules:{newValue:[]}});
    await h.flush(1000);
    assert.equal(h.of('COR3_SELL_ITEM').length,1);
});

test('an identical newer warehouse push can finish the reservation using its newer revision', async()=>{
    const h=harness({autoSellForExpeditionRewards:true});
    h.onReserve(()=>h.stash([stock]));
    h.stash([stock]);h.mail(pending());
    await h.flush();
    assert.equal(h.of('COR3_SELL_ITEM').length,1);
    assert.equal(h.of('COR3_SELL_ITEM')[0].expectedStashRevision,2);
});

test('a proven-unsent sale displaced by equivalent newer warehouse proof retries once', async()=>{
    const h=harness({autoSellForExpeditionRewards:true});
    h.stash([stock]);h.mail(pending());await h.flush();
    const first=h.of('COR3_SELL_ITEM')[0];
    h.stash([stock]);h.mailbox.onSaleTransport(first.requestId,'not-sent');await h.flush(700);
    const second=h.of('COR3_SELL_ITEM')[1];
    assert.equal(second.expectedStashRevision,2);
    assert.notEqual(second.requestId,first.requestId);
    h.stash([stock]);h.mailbox.onSaleTransport(second.requestId,'not-sent');await h.flush(2000);
    assert.equal(h.of('COR3_SELL_ITEM').length,2);
    assert.equal(h.data['expeditionRewardSale:m'],undefined);
});

test('a keep rule edited during the final settings read cannot authorize a sale from the previous rules', async()=>{
    const h=harness({autoSellForExpeditionRewards:true});
    let reply;
    h.onReserve(()=>h.onRead(value=>new Promise(resolve=>{reply=()=>resolve(value);})));
    h.stash([{...stock,name:'Common Part'}]);h.mail(pending());await h.flush();
    assert.equal(typeof reply,'function');
    h.data.expeditionRewardKeepRules=[{name:'Common Part',quantity:1}];
    h.mailbox.settingsChanged({expeditionRewardKeepRules:{newValue:h.data.expeditionRewardKeepRules}});
    h.onRead(null);h.onReserve(null);reply();
    await h.flush(1000);
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    assert.equal(h.data['expeditionRewardSale:m'],undefined);
    assert.equal(h.data.expeditionMailNotice,'expedition-mail.capacity');
});

test('an item name corrected by warehouse state wakes a blocked keep-rule check', async()=>{
    const h=harness({autoSellForExpeditionRewards:true,expeditionRewardKeepRules:[{name:'Protected gear',quantity:1}]});
    h.stash([stock]);h.mail(pending());await h.flush(700);
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    h.stash([{...stock,name:'Ordinary material'}]);await h.flush(700);
    assert.equal(h.of('COR3_SELL_ITEM').length,1);
});

test('temporary final settings failures release unsent intent and retry with bounded backoff', async()=>{
    const h=harness({autoSellForExpeditionRewards:true});
    let reservations=0;
    h.onReserve(()=>{
        reservations++;
        h.onRead(()=>{h.onRead(null);throw Error('CENTER_STORE_TIMEOUT');});
    });
    h.stash([stock]);h.mail(pending());await h.flush(4900);
    assert.equal(reservations,1);
    assert.equal(h.data['expeditionRewardSale:m'],undefined);
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    await h.flush(100);
    assert.equal(h.of('COR3_REQUEST_STASH').length,1);
    h.stash([stock]);await h.flush(750);
    assert.equal(reservations,2);
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    h.onReserve(null);
    await h.flush(9100);
    assert.equal(h.of('COR3_REQUEST_STASH').length,1);
    await h.flush(150);
    assert.equal(h.of('COR3_REQUEST_STASH').length,2);
    h.stash([stock]);await h.flush();
    assert.equal(h.of('COR3_SELL_ITEM').length,1);
});

test('the old page settings read cannot stall a new bound page with pending reward mail', async()=>{
    const h=harness();
    let reply;
    h.onRead(value=>new Promise(resolve=>{reply=()=>resolve(value);}));
    h.mail(pending());await h.flush();
    assert.equal(typeof reply,'function');
    h.withScope({accountId:'FREEL_FF000001-1001',documentId:'doc2'});
    h.onRead(null);h.mail(pending());await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
    reply();await h.flush(1000);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
});

test('turning off automatic claims during an outstanding read takes effect, while a manual attempt can proceed', async()=>{
    const h=harness({autoDrone:{autoClaim:true}});
    let reply;
    h.onRead(value=>new Promise(resolve=>{reply=()=>resolve(value);}));
    h.mail(pending());await h.flush();
    assert.equal(typeof reply,'function');
    const prior=h.data.autoDrone;
    h.data.autoDrone={autoClaim:false};
    h.mailbox.settingsChanged({autoDrone:{oldValue:prior,newValue:h.data.autoDrone}});
    await h.flush();
    h.onRead(null);reply();await h.flush(700);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    h.mailbox.watch('DRONE_MISSION','mission',true);await h.flush(700);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
    assert.equal(Object.hasOwn(h.of('COR3_MAIL_CLAIM_ALL')[0],'automaticSource'),false);
});

test('transport revocation fences only the queued automatic claims from the disabled source',()=>{
    const early=readFileSync(new URL('../extension/content-early.js',import.meta.url),'utf8');
    const bridge=early.slice(early.indexOf('  function sendRewardMail('),early.indexOf('  window.__cor3RequestSpecialists'));
    const queue=[],sent=[],receipts=[];
    const c=vm.createContext({
        location:{origin:'https://fixture.invalid'},window:{postMessage:data=>receipts.push(data)},
        wsSend(packet,notSent,_unknown,_observer,beforeSend){queue.push({packet,notSent,beforeSend});return true;}
    });
    vm.runInContext(bridge,c);
    c.window.__cor3MailClaimAll('manual','relay-mail-manual');
    c.window.__cor3MailClaimAll('automatic','relay-mail-automatic','DRONE_MISSION');
    c.window.__cor3MailClaimItem('single',0,0,false,'relay-mail-merc','EXPEDITION');
    vm.runInContext('rewardClaimEpoch.DRONE_MISSION++',c);
    for(const {packet,notSent,beforeSend} of queue) {
        if(beforeSend&&!beforeSend())notSent();
        else sent.push(JSON.parse(packet.slice(2))[1].requestId);
    }
    assert.deepEqual(sent,['relay-mail-manual','relay-mail-merc']);
    assert.equal(receipts.length,1);
    assert.equal(receipts[0].requestId,'relay-mail-automatic');
    assert.equal(receipts[0].transport,'not-sent');
});

test('an expired warehouse proof before transport gets one bounded read of the same full warehouse', async()=>{
    const h=harness({autoSellForExpeditionRewards:true});
    let reply;
    h.onReserve(()=>h.onRead(value=>new Promise(resolve=>{reply=()=>resolve(value);})));
    h.stash([stock]);h.mail(pending());await h.flush(5001);
    assert.equal(typeof reply,'function');
    h.onRead(null);h.onReserve(null);reply();await h.flush(700);
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    assert.equal(h.data['expeditionRewardSale:m'],undefined);
    assert.equal(h.of('COR3_REQUEST_STASH').length,1);
    h.stash([stock]);await h.flush();
    assert.equal(h.of('COR3_SELL_ITEM').length,1);
    assert.equal(h.of('COR3_SELL_ITEM')[0].expectedStashRevision,2);
});
