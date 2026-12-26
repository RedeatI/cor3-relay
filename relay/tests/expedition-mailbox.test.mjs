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
    const out=[],logs=[],timers=new Map(),data={...prefs};
    let seq=0,clock=0,scope={accountId:'FREEL_FF000001-1001',documentId:'doc1'},owner=null,stashRevision=0,reserveHook,readHook;
    let sorting=false;
    const mailbox=runtime.Cor3ExpeditionMailbox.create({
        scope:()=>scope,allowed:()=>true,owner:()=>owner,now:()=>clock,localSorting:()=>sorting,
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
        log:code=>logs.push(code),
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
    return {mailbox,out,logs,data,flush,withScope:value=>{scope=value;},withOwner:value=>{owner=value;},
        withSorting:value=>{sorting=value;},
        onReserve:callback=>reserveHook=callback,
        onRead:callback=>readHook=callback,
        stash:items=>mailbox.receiveStash({action:'update.state',stash:snapshot(items),stashRevision:++stashRevision}),
        warehouse:(stash,action='get.state',verified=true)=>mailbox.receiveStash({action,stash,stashRevision:verified?++stashRevision:undefined}),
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

test('a receipt received before a watched expedition still completes it within the same document',async()=>{
    const h=harness();
    const reward=pending('EXPEDITION');
    h.mail(reward);
    await h.flush();
    h.mailbox.onMail({action:'claim.all',data:{results:[{attachmentId:'a',status:'claimed'}]}});
    await h.flush(650);
    h.mail();

    h.mailbox.watch('EXPEDITION','mission');
    h.mailbox.watch('EXPEDITION','mission');
    assert.deepEqual(h.of('COR3_MAIL_CLAIMED').map(x=>x.sourceId),['mission']);

    h.withScope({accountId:'FREEL_FF000001-1001',documentId:'doc2'});
    h.mail();
    h.mailbox.watch('EXPEDITION','mission');
    assert.equal(h.of('COR3_MAIL_CLAIMED').length,1);
});

test('a watched reward takes priority over backlog with earlier outstanding watches',async()=>{
    const h=harness();
    h.withOwner('auto-send');
    const active=pending('EXPEDITION');
    const backlog={id:'older-letter',status:'PENDING',attachments:[{...active.attachments[0],id:'older-item',sourceId:'older-flight'}]};
    h.mailbox.watch('EXPEDITION','older-flight');
    h.mail(backlog,active);
    h.mailbox.watch('EXPEDITION','mission');
    await h.flush();
    assert.deepEqual(h.of('COR3_MAIL_CLAIM_ALL').map(x=>x.messageId),['m']);

    h.mailbox.onMail({action:'claim.all',data:{results:[{attachmentId:'a',status:'claimed'}]}});
    await h.flush(650);
    assert.deepEqual(h.of('COR3_MAIL_CLAIM_ALL').map(x=>x.messageId),['m','older-letter']);
});

test('a new source after an empty inbox can read immediately, with the same watch still throttled',async()=>{
    const h=harness();
    h.mailbox.requestMail();
    h.mail();
    h.mailbox.watch('EXPEDITION','mission');
    h.mailbox.watch('EXPEDITION','mission');
    assert.deepEqual(h.of('COR3_REQUEST_EXPEDITION_MAIL').map(x=>x.afterCurrent),[undefined,true]);
    assert.equal(h.of('COR3_MAIL_CLAIMED').length,0);
    h.mail(pending('EXPEDITION'));
    h.mailbox.watch('EXPEDITION','mission');
    await h.flush();
    assert.equal(h.of('COR3_REQUEST_EXPEDITION_MAIL').length,2);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
});

test('only a matched reply to an automatic request produces the automatic receipt diagnostic',async()=>{
    const automatic=harness();
    automatic.mail(pending('EXPEDITION'));
    await automatic.flush();
    const [sent]=automatic.of('COR3_MAIL_CLAIM_ALL');
    assert.equal(sent.automaticSource,'EXPEDITION');
    automatic.mailbox.watch('EXPEDITION','mission',true);
    automatic.mailbox.onMail({
        action:'claim.all',requestId:sent.requestId,data:{results:[{attachmentId:'a',status:'claimed'}]},
    });
    await automatic.flush(650);
    assert.deepEqual(automatic.logs,['expedition-mail.claim-confirmed']);

    const noEcho=harness();
    noEcho.mail(pending('EXPEDITION'));
    await noEcho.flush();
    const [sentWithoutEcho]=noEcho.of('COR3_MAIL_CLAIM_ALL');
    noEcho.mailbox.onMail({action:'claim.all',requestId:sentWithoutEcho.requestId,transport:'sent'});
    noEcho.mailbox.onMail({action:'claim.all',data:{results:[{attachmentId:'different',status:'claimed'}]}});
    await noEcho.flush();
    assert.deepEqual(noEcho.logs,['expedition-mail.claim-reply-unmatched']);
    noEcho.mailbox.onMail({action:'claim.all',data:{results:[{attachmentId:'a',status:'claimed'}]}});
    await noEcho.flush(650);
    assert.deepEqual(noEcho.logs,['expedition-mail.claim-reply-unmatched','expedition-mail.claim-confirmed']);

    const manual=harness({autoSendMerc:{autoClaim:false}});
    manual.mail(pending('EXPEDITION'));
    manual.mailbox.watch('EXPEDITION','mission',true);
    await manual.flush();
    const [hand]=manual.of('COR3_MAIL_CLAIM_ALL');
    assert.equal(hand.automaticSource,undefined);
    manual.mailbox.onMail({
        action:'claim.all',requestId:hand.requestId,data:{results:[{attachmentId:'a',status:'claimed'}]},
    });
    await manual.flush(650);
    assert.equal(manual.logs.includes('expedition-mail.claim-confirmed'),false);

    const native=harness();
    native.mail(pending('EXPEDITION'));
    await native.flush();
    native.mail({...pending('EXPEDITION'),status:'CLAIMED'});
    await native.flush(650);
    assert.equal(native.logs.includes('expedition-mail.claim-confirmed'),false);
});

test('accepts actionless mailbox state pushes for both reward sources',async()=>{
    const h=harness();
    const merc=pending('EXPEDITION');
    const drone={...pending(),id:'drone-letter',attachments:[{...pending().attachments[0],id:'drone-item',sourceId:'drone-flight'}]};
    h.mailbox.watch('EXPEDITION','mission');
    h.mailbox.watch('DRONE_MISSION','drone-flight');

    assert.equal(h.mailbox.onMail({type:'COR3_WS_MAIL',action:null,data:{messages:[merc]}}),true);
    await h.flush();
    assert.deepEqual(h.of('COR3_MAIL_CLAIM_ALL').map(x=>x.messageId),['m']);

    assert.equal(h.mailbox.onMail({type:'COR3_WS_MAIL',data:{mail:{messages:[merc,drone]}}}),true);
    h.mailbox.onMail({action:'claim.all',data:{results:[{attachmentId:'a',status:'claimed'}]}});
    await h.flush(650);
    assert.deepEqual(h.of('COR3_MAIL_CLAIM_ALL').map(x=>x.messageId),['m','drone-letter']);
    h.mailbox.onMail({action:'claim.all',data:{results:[{attachmentId:'drone-item',status:'claimed'}]}});
    await h.flush(650);
    assert.deepEqual(h.of('COR3_MAIL_CLAIMED').map(x=>x.sourceId),['mission','drone-flight']);
});

test('actionless receipts and failures do not become mailbox state or confirm a reward',async()=>{
    const h=harness();
    const message=pending();
    h.mailbox.watch('DRONE_MISSION','mission');
    h.mail(message);
    await h.flush();
    const before=h.data.mailData;
    const messages=[{...message,status:'CLAIMED'}];

    assert.notEqual(h.mailbox.onMail({action:null,data:{messageId:'m',status:'CLAIMED'}}),true);
    assert.notEqual(h.mailbox.onMail({action:null,error:{code:'mail-failed'},data:{messages}}),true);
    assert.notEqual(h.mailbox.onMail({action:null,transport:'not-sent',data:{messages}}),true);
    assert.notEqual(h.mailbox.onMail({action:null,data:{}}),true);
    assert.equal(h.data.mailData,before);
    assert.equal(h.of('COR3_MAIL_CLAIMED').length,0);

    assert.equal(h.mailbox.onMail({action:null,data:{data:{messages:[]}}}),true);
    assert.equal(h.data.mailData.pendingCount,0);
    assert.equal(h.of('COR3_MAIL_CLAIMED').length,0);
    h.mailbox.onMail({action:'claim.all',data:{results:[{attachmentId:'a',status:'claimed'}]}});
    await h.flush(650);
    assert.equal(h.of('COR3_MAIL_CLAIMED').length,1);
});

test('recovers supported nested and keyed mailbox rows without classifying unverified rewards',async()=>{
    const h=harness();
    h.mailbox.watch('EXPEDITION','50');
    h.mailbox.watch('DRONE_MISSION','flight');
    const merc={messageId:42,status:'PENDING',attachments:{one:{attachmentId:7,source:'EXPEDITION',sourceId:50}}};
    const drone={mailId:'drone-mail',status:'PENDING',attachments:[{id:'d',source:'DRONE_MISSION',sourceId:'flight'}]};
    const missingProof={id:'missing-proof',status:'PENDING',subject:'Drone reward',attachments:[{id:'no-source'}]};
    const mixed={id:'mixed',status:'PENDING',attachments:[{id:'exp-slot',source:'EXPEDITION',sourceId:50},null]};
    assert.equal(h.mailbox.onMail({action:'get.state',data:{data:{mail:{messages:{merc,drone,missingProof,mixed}}}}}),true);
    await h.flush();
    const [first]=h.of('COR3_MAIL_CLAIM_ALL');
    assert.equal(first.messageId,'42');
    // Game replies can use either numeric or string encodings of these IDs.
    h.mailbox.onMail({action:'claim.all',data:{messageId:42,results:[{attachmentId:'7',status:'claimed'}]}});
    await h.flush(650);
    const [,second]=h.of('COR3_MAIL_CLAIM_ALL');
    assert.equal(second.messageId,'drone-mail');
    h.mailbox.onMail({action:'claim.all',data:{messageId:'drone-mail',results:[{attachmentId:'d',status:'claimed'}]}});
    await h.flush(650);
    assert.deepEqual(h.of('COR3_MAIL_CLAIM_ALL').map(x=>x.messageId),['42','drone-mail']);
    assert.deepEqual(h.of('COR3_MAIL_CLAIMED').map(x=>x.sourceId),['50','flight']);
});

test('mail whose provenance changes during the settings read is evaluated with its current source',async()=>{
    const h=harness({autoSendMerc:{autoClaim:false}});
    let reply;
    h.onRead(value=>new Promise(resolve=>{reply=()=>resolve(value);}));
    h.mail(pending());
    await h.flush();
    assert.equal(typeof reply,'function');
    h.mail(pending('EXPEDITION'));
    h.onRead(null);
    reply();
    await h.flush(1000);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    h.mail(pending());
    await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
});

test('an expired full-stash observation does not suppress an ordinary mail claim',async()=>{
    const h=harness();
    h.stash([stock]);
    await h.flush(5001);
    h.mail(pending());
    await h.flush();
    const [claim]=h.of('COR3_MAIL_CLAIM_ALL');
    assert.equal(claim.messageId,'m');
    assert.equal(h.of('COR3_REQUEST_STASH').length,0);
    h.mailbox.onMail({action:'claim.all',requestId:claim.requestId,error:'stash full'});
    await h.flush();
    assert.equal(h.of('COR3_REQUEST_STASH').length,1);
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    h.stash([]);
    await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ITEM').length,1);
});

test('preserves explicit claim off and drone pause',async()=>{
    for(const preference of [{autoDrone:{autoClaim:false}},{autoDrone:{paused:true}},{autoSendMerc:{autoClaim:false}}]){
        const h=harness(preference);
        h.mail(pending(preference.autoSendMerc?'EXPEDITION':'DRONE_MISSION'));
        await h.flush(800);
        assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    }
});

test('reports a warehouse sorting hold and resumes after its positive release',async()=>{
    const h=harness({stashSorting:true});
    h.withSorting(true);
    h.stash([]);
    h.mail(pending());
    await h.flush();
    assert.equal(h.data.expeditionMailNotice,'expedition-mail.sorting');
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    assert.equal(h.of('COR3_REQUEST_EXPEDITION_STASH_PROOF').length,0);
    h.withSorting(false);
    h.data.stashSorting=false;
    h.mailbox.settingsChanged({stashSorting:{oldValue:true,newValue:false}});
    await h.flush();
    assert.equal(h.data.expeditionMailNotice,null);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
});

test('a full empty sorting-table observation releases cached flags for both reward sources',async()=>{
    const h=harness({stashSorting:true,gameplayData:{gameplayBlockReason:'stash-sorting'}});
    const merc=pending('EXPEDITION');
    const drone={...pending(),id:'drone-letter',attachments:[{...pending().attachments[0],id:'drone-item'}]};
    h.mail(merc,drone);
    await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    assert.equal(h.of('COR3_REQUEST_EXPEDITION_STASH_PROOF').length,1);

    h.warehouse({...snapshot([]),sortingTable:undefined});
    h.warehouse(snapshot([]),'get.state',false);
    h.warehouse(snapshot([]),'move.item');
    h.warehouse({...snapshot([]),sortingTable:{items:[stock]}});
    h.warehouse(snapshot([{...stock,location:'sorting_table'}]));
    await h.flush(60_000);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    assert.equal(h.of('COR3_REQUEST_EXPEDITION_STASH_PROOF').length,1);

    h.mailbox.wake();
    await h.flush();
    assert.equal(h.of('COR3_REQUEST_EXPEDITION_STASH_PROOF').length,2);
    h.warehouse(snapshot([]));
    await h.flush();
    assert.equal(h.data.expeditionMailNotice,null);
    const [first]=h.of('COR3_MAIL_CLAIM_ALL');
    assert.equal(first.messageId,'m');
    h.mailbox.onMail({action:'claim.all',requestId:first.requestId,data:{messageId:'m',status:'CLAIMED'}});
    await h.flush(650);
    assert.deepEqual(h.of('COR3_MAIL_CLAIM_ALL').map(x=>x.messageId),['m','drone-letter']);
});

test('newer current-page sorting invalidates an earlier empty warehouse observation',async()=>{
    const h=harness({gameplayData:{gameplayBlockReason:'stash-sorting'}});
    h.stash([]);
    h.mailbox.onGameplay(true);
    h.mail(pending());
    await h.flush();
    assert.equal(h.data.expeditionMailNotice,'expedition-mail.sorting');
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    assert.equal(h.of('COR3_REQUEST_EXPEDITION_STASH_PROOF').length,0);
    h.mailbox.onGameplay(false);
    await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    assert.equal(h.of('COR3_REQUEST_EXPEDITION_STASH_PROOF').length,1);
    h.stash([]);
    await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
});

test('sorting release evidence does not carry over to a different page generation or account',async()=>{
    for (const accountId of ['FREEL_FF000001-1001','FREEL_FF000002-1001']) {
        const h=harness({stashSorting:true});
        h.stash([]);
        h.withScope({accountId,documentId:'doc2'});
        h.mail(pending());
        await h.flush();
        assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
        assert.equal(h.of('COR3_REQUEST_EXPEDITION_STASH_PROOF').length,1);
        h.stash([]);
        await h.flush();
        assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
    }
});

test('a new socket discards its predecessor’s release proof without retrying an in-flight claim',async()=>{
    const h=harness({stashSorting:true});
    const merc=pending('EXPEDITION');
    const drone={...pending(),id:'drone-letter',attachments:[{...pending().attachments[0],id:'drone-item'}]};
    h.stash([]);
    h.mail(merc,drone);
    await h.flush();
    const [first]=h.of('COR3_MAIL_CLAIM_ALL');
    h.mailbox.onTransport();
    await h.flush(1000);
    assert.deepEqual(h.of('COR3_MAIL_CLAIM_ALL').map(x=>x.messageId),['m']);
    h.mailbox.onMail({action:'claim.all',requestId:first.requestId,data:{messageId:'m',status:'CLAIMED'}});
    await h.flush(650);
    assert.deepEqual(h.of('COR3_MAIL_CLAIM_ALL').map(x=>x.messageId),['m']);
    assert.equal(h.of('COR3_REQUEST_EXPEDITION_STASH_PROOF').length,1);
    h.stash([]);
    await h.flush();
    assert.deepEqual(h.of('COR3_MAIL_CLAIM_ALL').map(x=>x.messageId),['m','drone-letter']);
});

test('a reconnect during native warehouse sorting needs new empty-table proof even with no cached flag',async()=>{
    const h=harness();
    h.mailbox.onGameplay(true);
    h.mailbox.onTransport();
    h.mail(pending());
    await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    assert.equal(h.of('COR3_REQUEST_EXPEDITION_STASH_PROOF').length,1);
    h.stash([]);
    await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
});

test('releasing stale sorting for an ordinary claim does not allow selling warehouse stock',async()=>{
    const h=harness({stashSorting:true,autoSellForExpeditionRewards:true});
    h.mail(pending());
    await h.flush();
    h.stash([stock]);
    await h.flush();
    assert.equal(h.data.expeditionMailNotice,'expedition-mail.capacity');
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    assert.equal(h.of('COR3_MAIL_CLAIM_ITEM').length,0);
    assert.equal(h.data['expeditionRewardSale:m'],undefined);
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
    h.withSorting(true);
    h.stash([]);h.mail(pending());await h.flush(800);
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    h.withSorting(false);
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

test('mail bridge reports sent, definitely unsent, or unknown once per request',()=>{
    const early=readFileSync(new URL('../extension/content-early.js',import.meta.url),'utf8');
    const bridge=early.slice(early.indexOf('  function sendRewardMail('),early.indexOf('  window.__cor3RequestSpecialists'));
    const messages=[];
    let mode='queued', callbacks;
    const c=vm.createContext({
        getActiveSocket:()=>null,
        location:{origin:'https://fixture.invalid'},
        window:{postMessage:data=>messages.push(data)},
        wsSend(_packet,notSent,unknown,_observer,_beforeSend,sent){
            callbacks={notSent,unknown,sent};
            if(mode==='ambiguous')unknown();
            return mode==='queued';
        }
    });
    vm.runInContext(bridge,c);
    assert.equal(c.window.__cor3MailClaimAll('synthetic','relay-mail-queued'),true);
    assert.equal(messages.length,0);
    callbacks.notSent();callbacks.notSent();

    mode='ambiguous';
    assert.equal(c.window.__cor3MailClaimAll('synthetic','relay-mail-ambiguous'),false);
    callbacks.unknown();
    mode='refused';
    assert.equal(c.window.__cor3MailClaimAll('synthetic','relay-mail-refused'),false);

    mode='queued';
    assert.equal(c.window.__cor3MailClaimAll('synthetic','relay-mail-sent'),true);
    callbacks.sent();callbacks.sent();callbacks.notSent();
    assert.deepEqual(messages.map(x=>[x.requestId,x.transport]),[
        ['relay-mail-queued','not-sent'],
        ['relay-mail-ambiguous','unknown'],
        ['relay-mail-refused','not-sent'],
        ['relay-mail-sent','sent'],
    ]);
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
    assert.equal(h.data.expeditionMailNotice,'expedition-mail.sale-no-candidate');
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
    const socket = {};
    const c=vm.createContext({
        getActiveSocket:()=>socket,
        rewardLocalSorting:false,rewardStashSorting:false,rewardStashStaged:false,
        location:{origin:'https://fixture.invalid'},window:{postMessage:data=>receipts.push(data)},
        wsSend(packet,notSent,_unknown,_observer,beforeSend){queue.push({packet,notSent,beforeSend});return true;}
    });
    vm.runInContext(bridge,c);
    c.window.__cor3MailClaimAll('manual','relay-mail-manual');
    c.window.__cor3MailClaimAll('automatic','relay-mail-automatic','DRONE_MISSION');
    c.window.__cor3MailClaimItem('single',0,0,false,'relay-mail-merc','EXPEDITION');
    vm.runInContext('rewardClaimEpoch.DRONE_MISSION++',c);
    for(const {packet,notSent,beforeSend} of queue) {
        if(beforeSend&&!beforeSend(socket))notSent();
        else {
            const payload=JSON.parse(packet.slice(2))[1];
            assert.deepEqual(Object.keys(payload),['event','data']);
            sent.push(payload);
        }
    }
    assert.deepEqual(sent,[
        {event:{name:'mail',action:'claim.all'},data:{messageId:'manual'}},
        {event:{name:'mail',action:'claim.item'},data:{attachmentId:'single',placement:{x:0,y:0,rotated:false}}},
    ]);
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

test('a verified fragmented warehouse sells only with explicit opt-in and saved rarity',async()=>{
    const state={
        gridWidth:2,usableRows:2,maxCapacity:4,currentUsage:2,sortingTable:{items:[]},
        items:[{...stock,id:'a',tier:'EPIC',sellPrice:3500},{...stock,id:'b',tier:'EPIC',x:1,y:1,sellPrice:2500}],
    };
    const base=pending();
    const mail={...base,attachments:[{...base.attachments[0],width:2,canRotate:false}]};
    for(const [settings,expected] of [
        [{},undefined],
        [{autoSellForExpeditionRewards:true},undefined],
        [{autoSellForExpeditionRewards:true,expeditionRewardSaleTiers:['EPIC']},'b'],
    ]){
        const h=harness(settings);
        h.warehouse(state);
        h.mail(mail);
        await h.flush();
        assert.equal(h.of('COR3_SELL_ITEM')[0]?.itemId,expected);
        assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    }
});

test('a matched row capacity code is recognized even with a generic message',async()=>{
    const h=harness();
    h.mail(pending());await h.flush();
    h.mailbox.onMail({
        action:'claim.all',
        data:{results:[{attachmentId:'a',code:'insufficient_capacity',message:'Claim failed'}]},
    });
    h.stash([]);
    await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ITEM').length,1);
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
});

test('enabling a lower manual price limit during reservation prevents the queued sale',async()=>{
    const h=harness({autoSellForExpeditionRewards:true});
    h.onReserve(()=>{
        const limits={enabled:true,unitCredits:1000,stackCredits:1000};
        h.data.expeditionRewardSalePriceLimits=limits;
        h.mailbox.settingsChanged({expeditionRewardSalePriceLimits:{newValue:limits}});
    });
    h.stash([{...stock,sellPrice:8000}]);
    h.mail(pending());
    await h.flush(2000);
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    assert.equal(h.data.expeditionMailNotice,'expedition-mail.sale-no-candidate');
    assert.equal(h.data['expeditionRewardSale:m'],undefined);
});

test('native UUIDv7 and matching skipped attachment restore the no-space fallback path',async()=>{
    const h=harness({autoSellForExpeditionRewards:true});
    h.mail(pending());
    await h.flush();
    h.stash([]);
    await h.flush();
    const [claim]=h.of('COR3_MAIL_CLAIM_ALL');
    h.mailbox.onMail({action:'claim.all',requestId:claim.requestId,transport:'sent'});
    const requestId='01111111-1111-7111-8111-111111111111';
    const reply=(attachmentId)=>({action:'claim.all',requestId,data:{results:[{attachmentId,status:'skipped',reason:'no-space'}]}});
    h.mailbox.onMail(reply('wrong-attachment'));
    await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ITEM').length,0);
    h.mailbox.onMail(reply('a'));
    await h.flush();
    const [placement]=h.of('COR3_MAIL_CLAIM_ITEM');
    assert.equal(placement.attachmentId,'a');
    h.mailbox.onMail({action:'claim.item',requestId:placement.requestId,transport:'sent'});
    h.mailbox.onMail({action:'claim.item',requestId,data:{attachmentId:'a',status:'claimed'}});
    await h.flush();
    assert.ok(h.logs.includes('expedition-mail.claim-confirmed'));
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
});

test('extra rewards require opt-in and refuse paid, mixed, interactive or unrecognised letters',async()=>{
    const bonus=pending('QUEST_REWARD');
    for(const [prefs,message] of [
        [{},bonus],
        [{autoClaimOtherMailEnabled:true},{...bonus,claimCost:30}],
        [{autoClaimOtherMailEnabled:true},{...bonus,attachments:[{...bonus.attachments[0],requiresChoice:true}]}],
        [{autoClaimOtherMailEnabled:true},{...bonus,attachments:[...bonus.attachments,...pending().attachments]}],
        [{autoClaimOtherMailEnabled:true},pending('UNKNOWN')],
        [{autoClaimOtherMailEnabled:true,autoDrone:{paused:true}},pending()]
    ]){
        const h=harness(prefs);h.mail(message);await h.flush();
        assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    }
    const h=harness({autoClaimOtherMailEnabled:true});
    h.mail(bonus);await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL')[0]?.automaticSource,'OTHER_REWARD');
    h.mail({...bonus,status:'CLAIMED'});await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,1);
});
test('extra rewards wait for space without selling even when expedition sales are enabled',async()=>{
    const h=harness({autoClaimOtherMailEnabled:true,autoSellForExpeditionRewards:true});
    h.stash([stock]);h.mail(pending('QUEST'));await h.flush();
    h.stash([stock]);await h.flush();
    assert.equal(h.data.expeditionMailNotice,'expedition-mail.capacity');
    assert.equal(h.of('COR3_SELL_ITEM').length,0);
    assert.equal(h.data['expeditionRewardSale:m'],undefined);
});
test('expedition rewards precede other letters, which never interrupt a drone task',async()=>{
    const h=harness({autoClaimOtherMailEnabled:true});
    h.withOwner('auto-drone');
    const other={...pending('GIFT'),id:'letter'};
    h.mail(other);await h.flush();assert.equal(h.of('COR3_MAIL_CLAIM_ALL').length,0);
    h.withOwner(null);h.mail(other,pending());await h.flush();
    assert.equal(h.of('COR3_MAIL_CLAIM_ALL')[0]?.automaticSource,'DRONE_MISSION');
});
