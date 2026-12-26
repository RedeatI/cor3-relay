import type {Blueprint,BuildRow,Report} from './loadout-blueprints.ts';
import {guidePurchase} from './loadout-market.ts';
type Scope={accountId:string;documentId:string};
type Role={ability:string;target:string;build?:string;strategy:'best';requiredPower:0};
type Quote=Report & {at:number;read:boolean;revision:number;ready:boolean};
type Step={kind:string;name:string;install:boolean};
type Suggestion={power?:number;softwareName?:string;steps:Step[];token?:number;blocked?:string};
type Client={
    markShopReview:(role:Role,row:BuildRow,scope:Scope)=>Promise<void>;
    inspectBuild:(role:Role,scope:Scope,forShop?:boolean)=>Promise<Quote>;
    suggestLoadout:(role:Role,scope:Scope,time:number,revision:number)=>Promise<Suggestion>;
    refresh:(kind:'loadout'|'markets',scope:Scope)=>Promise<unknown>;
};
type Context={scope:Scope;idle:boolean;stamp:string};
interface Ports{
    panel:HTMLDetailsElement;
    profiles:Blueprint[];
    client:()=>Client;
    state:()=>Context|null;
    observedScope?:()=>Scope|null|undefined;
    t:(key:string,params?:Record<string,string|number>)=>string;
    apply:(event:Event,token:number)=>void;
    preview:(steps:Step[],list:HTMLUListElement)=>void;
    error:(code:string)=>string;
}
const site={home:'CORE',dark:'D4RK',soyuz:'SOYUZ',usol:'USOL'};
const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
const same=(a:Scope|undefined,b:Scope)=>a?.accountId===b.accountId&&a?.documentId===b.documentId;
const node=<K extends keyof HTMLElementTagNameMap>(tag:K,cls='',text='')=>{
    const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;
};
const button=(text:string,click:(event:MouseEvent)=>void)=>{
    const control=node('button','choice-option',text);control.type='button';
    control.addEventListener('click',event=>{if(event.isTrusted&&!control.disabled)click(event);});
    return control;
};
const choice=(text:string,onClick:()=>void,selected:boolean)=>{
    const el=button(text,onClick);el.setAttribute('aria-pressed',String(selected));return el;
};
const format=(v:number)=>v.toLocaleString();
const message=(e:unknown)=>e instanceof Error?e.message:'PAGE_PRESET_CHANGED';
const abilityLabel={HACK:'c3.copy.hack',SEARCH:'c3.copy.search',DECRYPT:'c3.copy.decrypt'};
export function mount({panel,profiles,client,state,observedScope,t,apply,preview,error}:Ports){
    const group=node('div','kit-finder'),tabs=node('div','kit-tabs'),target=node('details','kit-target'),
        current=node('summary'),roles=node('div','kit-roles'),summary=node('p','kit-price'),
        list=node('div','kit-list'),hint=node('small'),actions=node('div','kit-actions'),
        refresh=button('',()=>void sync()),best=button('',()=>void propose(false)),
        exact=button('',()=>void propose(true)),status=node('p','preset-status'),steps=node('ul','preset-steps'),
        change=button('',event=>{
            const active=state();
            if(!active?.idle||!token||!report||!same(scope,active.scope)||!panel.open)return;
            const accepted=token;clearPreview();apply(event,accepted);
        });
    status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    group.setAttribute('data-language-raw','');
    actions.append(best,exact,refresh);
    target.append(current,roles);
    group.append(tabs,target,summary,list,hint,actions,status,steps,change);
    panel.append(group);
    let selected=profiles[0]!,goal=selected.goals[0]!,scope:Scope|undefined,seen='',request=0,token=0,
        locked=false,report:Quote|null=null,alarm:AbortController|null=null;
    let quoteTimer:ReturnType<typeof setTimeout>|undefined, expiryTimer:ReturnType<typeof setTimeout>|undefined;
    let waitingSince=0;
    function stopMarketRead(){
        clearTimeout(quoteTimer);
        waitingSince=0;
    }
    const role=(catalog=true):Role=>({ability:goal.ability,target:goal.target,strategy:'best',requiredPower:0,
        ...(catalog?{build:selected.id}:{})});
    const label=(g:typeof goal)=>t(abilityLabel[g.ability])+' · '+g.target;
    function clearPreview(){
        token=0;steps.replaceChildren();change.hidden=true;status.textContent='';
    }
    function reset(){
        ++request;
        stopMarketRead();clearTimeout(expiryTimer);
        alarm?.abort();alarm=null;locked=false;scope=undefined;seen='';report=null;
        list.replaceChildren();clearPreview();summary.textContent='';hint.textContent='';
        best.disabled=exact.disabled=refresh.disabled=true;
    }
    function choose(profile:Blueprint,item:typeof goal){
        if(locked)return;
        reset();selected=profile;goal=item;target.open=false;
        translate();update();
    }
    function translate(){
        tabs.replaceChildren(...profiles.map(p=>choice(t('c3.kit.'+p.id),()=>choose(p,p.goals[0]!),p.id===selected.id)));
        current.textContent=label(goal)+' · '+t('c3.kit.peak',{power:goal.peak});
        roles.replaceChildren(...selected.goals.map(g=>choice(label(g),()=>choose(selected,g),g===goal)));
        refresh.textContent=t('c3.kit.sync');best.textContent=t('c3.kit.best');exact.textContent=t('c3.kit.exact');
        change.textContent=t('c3.applySuggestion');
        if(report)paint(report);
        controls();
    }
    function controls(){
        const active=state(),idle=!!active?.idle&&!locked&&panel.open&&same(scope,active.scope);
        best.disabled=!idle||!report?.ready;
        exact.disabled=best.disabled||!!report?.missing;
        refresh.disabled=!idle;
        change.disabled=best.disabled||!token;
        for(const el of list.querySelectorAll('button'))el.disabled=!idle;
        for(const el of group.querySelectorAll<HTMLButtonElement>('.kit-tabs button,.kit-roles button'))el.disabled=locked;
    }
    function paint(q:Quote){
        clearTimeout(expiryTimer);
        if(q.expiresAt&&q.expiresAt>=Date.now()){
            expiryTimer=setTimeout(()=>{seen='';update();},q.expiresAt-Date.now()+50);
        }
        if(waitingSince&&q.quotedAt>=waitingSince){
            stopMarketRead();
            if(status.textContent===t('c3.kit.waitMarket'))status.textContent='';
        }
        const n=q.parts.length-q.missing;
        const total=q.cost??q.estimated;
        summary.textContent=t('c3.kit.owned',{count:n,total:q.parts.length})+
            (q.missing?' · '+t(q.cost===null?'c3.kit.estimate':'c3.kit.remaining',{amount:format(total)}):'');
        list.replaceChildren(...q.parts.map(row=>{
            const line=node('div','kit-row'),left=node('div'),title=node('strong','',row.name);
            const parts=[row.slot==='software'?t(abilityLabel[goal.ability]):row.slot.toUpperCase()];
            if(row.state!=='owned')parts.push(site[row.market]+' · CRL '+(row.levelNow??row.level),
                (row.price===undefined?'≈ ':'')+format(row.price??row.reference)+'\u00a0CR');
            left.append(title,node('small','',parts.join(' · ')));
            const badge=row.state==='ready'?button(t('c3.kit.buy'),()=>void navigate(row)):node('span','',t('c3.kit.'+(row.state==='owned'?'inStock':row.state==='pending'?'hold':row.state)));
            line.dataset.state=row.state;
            if(row.state==='ready')badge.setAttribute('aria-label',t('c3.kit.buy')+' '+row.name+' · '+row.price+' CR');
            line.append(left,badge);return line;
        }));
        const notes=[t('c3.kit.catalog')];
        if(q.parts.some(p=>p.name==='5CRYPt0L 0J'&&p.state!=='owned'))notes.push(t('c3.kit.quest'));
        if(!q.ready||q.parts.some(p=>p.state==='stale'||p.state==='unknown'))notes.push(t('c3.kit.recheck'));
        hint.textContent=notes.join(' ');
        controls();
    }
    function update(){
        const active=state();
        if(!panel.open||!active){
            if(scope||locked||report)reset();
            return;
        }
        if(scope&&!same(scope,active.scope))reset();
        controls();
        if(locked||seen===active.stamp)return;
        scope=active.scope;seen=active.stamp;
        const ticket=++request;
        client().inspectBuild(role(),scope).then(q=>{
            if(ticket!==request||!panel.open||!same(state()?.scope,active.scope))return;
            if(token&&report&&(report.at!==q.at||report.revision!==q.revision))clearPreview();
            report=q;paint(q);
        }).catch(e=>{
            if(ticket!==request)return;
            report=null;seen='';list.replaceChildren();clearPreview();summary.textContent='';
            status.textContent=error(message(e));controls();
        });
    }
    function begin(){
        const active=state();
        if(locked||!active?.idle||!panel.open||!same(scope,active.scope))return null;
        stopMarketRead();locked=true;clearPreview();controls();
        alarm?.abort();alarm=new AbortController();
        const ticket=++request;
        const valid=()=>ticket===request&&panel.open&&same(state()?.scope,active.scope);
        return {scope:active.scope,valid,signal:alarm.signal,finish(){
            if(ticket!==request)return;
            locked=false;controls();
            if(!valid())reset();else update();
        }};
    }
    async function propose(catalog:boolean){
        if(!report?.ready)return;
        const step=begin();if(!step)return;
        try{
            status.textContent=t('c3.copy.calculating-a-loadout-suggestion');
            const suggestion=await client().suggestLoadout(role(catalog),step.scope,report.at,report.revision);
            if(!step.valid())return;
            if(suggestion.blocked){status.textContent=error(suggestion.blocked);return;}
            const title=[suggestion.softwareName,t('c3.kit.actual',{power:suggestion.power??0})];
            if(!suggestion.steps.length)title.push(t('c3.copy.the-current-loadout-matches-this-suggestion'));
            status.textContent=title.join(' · ');
            preview(suggestion.steps,steps);
            token=suggestion.token??0;
            change.hidden=!token;
        }catch(e){if(step.valid())status.textContent=error(message(e));}
        finally{step.finish();}
    }

    // Reads may be retried. Actions that can spend credits or change equipment never enter this loop.
    async function readStock(step:NonNullable<ReturnType<typeof begin>>,selectedRole:Role,after:number) {
        for(const wait of [0,1200]){
            if(wait)await delay(wait);
            if(!step.valid())break;
            const start=Date.now();
            try{
                await client().refresh('loadout',step.scope);
                for(let i=0;i<9&&step.valid()&&Date.now()-start<11000;i++){
                    await delay(i<3?420:1250);
                    if(!step.valid())break;
                    const q=await client().inspectBuild(selectedRole,step.scope);
                    if(!step.valid())break;
                    if(q.ready&&q.read&&q.at>=start&&q.at>after)return q;
                }
            }catch(e){if(/PAGE_(?:CHANGED|ACCOUNT|BINDING|AUTOMATION)/.test(message(e)))throw e;}
            if(step.valid())status.textContent=t('c3.kit.retry');
        }
        return null;
    }
    async function refreshMarkets(bound:Scope,again=false){
        if(!again)waitingSince=Date.now();
        const started=waitingSince;
        const previous=alarm;
        const valid=()=>!!started&&started===waitingSince&&alarm===previous&&panel.open&&same(state()?.scope,bound);
        await client().refresh('markets',bound);
        if(!valid())return;
        status.textContent=t('c3.kit.waitMarket');
        quoteTimer=setTimeout(()=>{
            if(!valid())return;
            const finish=()=>{
                if(!valid())return;
                stopMarketRead();seen='';status.textContent=t('c3.kit.marketTimeout');update();
            };
            if(!again&&state()?.idle&&document.visibilityState==='visible'){
                void refreshMarkets(bound,true).catch(finish);
            }else finish();
        },45000);
    }
    async function sync(){
        const step=begin();if(!step)return;
        const selectedRole=role();
        try{
            status.textContent=t('c3.kit.reading');
            const q=await readStock(step,selectedRole,report?.at??0);
            if(!step.valid())return;
            if(!q){status.textContent=t('c3.kit.timeout');return;}
            report=q;paint(q);
            if(q.missing){
                await refreshMarkets(step.scope);
            }else status.textContent=t('c3.kit.complete');
            seen='';
        }catch(e){if(step.valid())status.textContent=error(message(e));}
        finally{step.finish();}
    }
    const match=(row:BuildRow,other:BuildRow|undefined)=>other?.state==='ready'&&other.name===row.name&&
        other.market===row.market&&other.balance===row.balance&&other.price===row.price&&other.lotId===row.lotId&&other.levelNow===row.levelNow;
    async function followPurchase(row:BuildRow,selectedRole:Role,bound:Scope){
        let saved=true;
        try{await client().markShopReview(selectedRole,row,bound);}catch{saved=false;}
        if(!same(state()?.scope,bound)||!same(scope,bound)||!panel.open||role().build!==selectedRole.build||role().target!==selectedRole.target){
            seen='';update();return;
        }
        const step=begin();
        if(!step){seen='';status.textContent=t('c3.kit.pending');return;}
        status.textContent=t('c3.kit.reading');
        const started=Date.now();
        try{
            for(const wait of [1100,3500,8200]){
                await delay(wait);
                if(!step.valid())return;
                const fresh=await readStock(step,selectedRole,started);
                if(!step.valid())return;
                if(!fresh)break;
                report=fresh;paint(fresh);
                if(fresh.parts.some(item=>item.name===row.name&&item.state==='owned')){
                    status.textContent=t('c3.kit.arrived',{name:row.name});
                    return;
                }
            }
            if(step.valid()&&saved)await client().refresh('markets',bound);
            if(step.valid())status.textContent=t('c3.kit.pending');
        }catch{if(step.valid())status.textContent=t('c3.kit.pending');}
        finally{seen='';step.finish();}
    }
    async function navigate(row:BuildRow){
        if(row.state!=='ready'||!report)return;
        const step=begin();if(!step)return;
        const selectedRole=role();
        try{
            status.textContent=t('c3.kit.reading');
            const fresh=await readStock(step,selectedRole,report.at);
            if(!step.valid())return;
            if(!fresh){status.textContent=t('c3.kit.timeout');return;}
            report=fresh;paint(fresh);
            const find=(q:Quote)=>q.parts.find(item=>item.name===row.name);
            if(!match(row,find(fresh))){status.textContent=t('c3.kit.changed');return;}
            const check=async()=>{
                if(!step.valid())return false;
                const q=await client().inspectBuild(selectedRole,step.scope,true);
                return q.ready&&q.read&&q.at>=fresh.at&&Date.now()-q.at<=30000&&step.valid()&&match(row,find(q));
            };
            // The game may still be releasing its read-only operation when the response arrives.
            if(!state()?.idle)await delay(500);
            if(!await check()){if(step.valid())status.textContent=t('c3.kit.changed');return;}
            const result=await guidePurchase(row,{
                valid:()=>!step.signal.aborted&&panel.open&&same(state()?.scope,step.scope),signal:step.signal,verify:check,
                observing:()=>same(observedScope?observedScope()??undefined:state()?.scope,step.scope),
                confirmed:balance=>void followPurchase(balance===undefined?row:{...row,balance},selectedRole,step.scope),
            });
            if(step.valid())status.textContent=t('c3.kit.'+result,{market:site[row.market],name:row.name,price:format(row.price!)});
        }catch(e){if(step.valid())status.textContent=error(message(e));}
        finally{step.finish();}
    }
    panel.addEventListener('toggle',()=>{if(panel.open){translate();update();}else reset();});
    return {update,reset,translate:()=>{if(panel.open){clearPreview();translate();}}};
}
Object.assign(globalThis,{Cor3LoadoutFinder:Object.freeze({mount})});
