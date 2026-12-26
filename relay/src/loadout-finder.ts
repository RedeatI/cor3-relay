import type {Blueprint,BuildRow,Report} from './loadout-blueprints.ts';
import {organizeKits,type Kit,type Purpose,type Target} from './loadout-choices.ts';
import {guidePurchase,marketServer,reviewVisible} from './loadout-market.ts';
type Scope={accountId:string;documentId:string};
type Role={ability:string;target:string;build?:string;strategy:'best';requiredPower:0};
type Quote=Report & {at:number;read:boolean;revision:number;ready:boolean};
type Step={kind:string;name:string;install:boolean};
type Suggestion={power?:number;softwareName?:string;steps:Step[];token?:number;blocked?:string};
type Client={
    markShopReview:(role:Role,row:BuildRow,scope:Scope)=>Promise<void>;
    inspectBuild:(role:Role,scope:Scope,forShop?:boolean)=>Promise<Quote>;
    suggestLoadout:(role:Role,scope:Scope,time:number,revision:number)=>Promise<Suggestion>;
    refresh:(kind:'loadout'|'markets'|`quote:${BuildRow['market']}`,scope:Scope)=>Promise<unknown>;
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
// A single kit can contain parts from several markets with independent quote ages.
// Keep enough time to select the server, connect and open its catalog.
const needsPriceRead=(item:BuildRow|undefined)=>item?.state==='stale'||
    (item?.state==='ready'&&item.validUntil!==undefined&&item.validUntil-Date.now()<20000);
const abilityLabel={HACK:'c3.copy.hack',SEARCH:'c3.copy.search',DECRYPT:'c3.copy.decrypt'};
export function mount({panel,profiles,client,state,observedScope,t,apply,preview,error}:Ports){
    const catalog=organizeKits(profiles);
    const purposes=(Object.keys(catalog) as Purpose[]).filter(key=>catalog[key].length);
    const remembered=new Map<Purpose,Kit>();
    const group=node('div','kit-finder'),tabs=node('div','kit-tabs'),target=node('div','kit-target'),
        current=node('p','kit-prompt'),roles=node('div','kit-roles'),variants=node('div','kit-variants'),
        overview=node('div','kit-overview'),name=node('strong'),why=node('p'),score=node('small'),
        summary=node('p','kit-price'),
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
    tabs.setAttribute('role','group');roles.setAttribute('role','group');variants.setAttribute('role','group');
    overview.setAttribute('aria-live','polite');
    overview.append(name,why,score);
    target.append(current,roles,variants,overview);
    group.append(tabs,target,summary,list,hint,actions,status,steps,change);
    panel.append(group);
    let purpose=purposes[0]!,selected=catalog[purpose][0]!.kits[0]!.profile,goal=catalog[purpose][0]!.kits[0]!.goal,
        scope:Scope|undefined,seen='',request=0,token=0,
        locked=false,report:Quote|null=null,alarm:AbortController|null=null;
    let quoteTimer:ReturnType<typeof setTimeout>|undefined, expiryTimer:ReturnType<typeof setTimeout>|undefined;
    let waitingSince=0;
    let destination:BuildRow|null=null,routeKey='';
    function showRoute(key:string){
        if(!destination)return;
        routeKey=key;
        const {market,name,price}=destination;
        status.textContent=t('c3.kit.'+key,{market:site[market],server:marketServer[market],name,price:format(price!)});
        if(status.isConnected)status.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    function clearRoute(){
        if(!destination)return;
        destination=null;routeKey='';status.textContent='';
        actions.after(status);
    }
    function stopMarketRead(){
        clearTimeout(quoteTimer);
        waitingSince=0;
    }
    const role=(catalog=true):Role=>({ability:goal.ability,target:goal.target,strategy:'best',requiredPower:0,
        ...(catalog?{build:selected.id}:{})});
    function targetLabel(entry:Target){
        const target=entry.target.replace(/ (public|private)$/,(_,access:string)=>' '+t('c3.kit.'+access));
        return purpose==='hybrid'?t(abilityLabel[entry.ability])+' · '+target:target;
    }
    function clearPreview(){
        clearRoute();
        token=0;steps.replaceChildren();change.hidden=true;status.textContent='';
    }
    function reset(){
        ++request;
        stopMarketRead();clearTimeout(expiryTimer);
        alarm?.abort();alarm=null;locked=false;scope=undefined;seen='';report=null;
        list.replaceChildren();clearPreview();summary.textContent='';hint.textContent='';
        best.disabled=exact.disabled=refresh.disabled=true;
    }
    const activeKit=(kit:Kit)=>kit.profile===selected&&kit.goal===goal;
    function choose(next:Purpose,kit:Kit){
        if(locked||next===purpose&&activeKit(kit))return;
        remembered.set(purpose,{profile:selected,goal});
        const previous=purpose;
        reset();purpose=next;selected=kit.profile;goal=kit.goal;
        renderTargets(previous!==next);update();
    }
    function renderTargets(rebuild:boolean){
        group.dataset.purpose=purpose;
        const entries=catalog[purpose];
        const entry=entries.find(entry=>entry.kits.some(activeKit))!;
        const prompt=t('c3.kit.'+(purpose==='files'?'suffix':purpose==='hybrid'?'task':'server'));
        current.textContent=prompt;
        roles.setAttribute('aria-label',prompt);
        if(rebuild){
            roles.replaceChildren(...entries.map(option=>choice(targetLabel(option),()=>{
                if(!option.kits.some(activeKit))choose(purpose,option.kits[0]!);
            },option===entry)));
        }
        // Keep the actual controls in place for quick comparisons and keyboard focus.
        Array.from(tabs.children).forEach((tab,i)=>tab.setAttribute('aria-pressed',String(purposes[i]===purpose)));
        Array.from(roles.children).forEach((option,i)=>option.setAttribute('aria-pressed',String(entries[i]===entry)));
        if(rebuild||variants.dataset.target!==entry.target){
            variants.dataset.target=entry.target;
            variants.replaceChildren();
            if(entry.kits.length>1){
                variants.setAttribute('aria-label',t('c3.kit.cpuChoice'));
                variants.append(node('small','',t('c3.kit.cpuChoice')),...entry.kits.map(kit=>
                    choice(kit.profile.parts.cpu,()=>choose(purpose,kit),activeKit(kit))));
            }
        }
        variants.querySelectorAll('button').forEach((el,i)=>el.setAttribute('aria-pressed',String(activeKit(entry.kits[i]!))));
        name.textContent=t('c3.kit.'+selected.id);
        const alternate=entry.kits.length>1&&selected.id==='soyuz';
        why.textContent=t('c3.kit.about.'+(alternate?'alternate':selected.id));
        score.textContent=goal.software+' · '+t('c3.kit.peak',{power:goal.peak});
    }
    function translate(){
        tabs.setAttribute('aria-label',t('c3.kit.title'));
        tabs.replaceChildren(...purposes.map(key=>choice(t('c3.kit.'+key),
            ()=>{if(key!==purpose)choose(key,remembered.get(key)??catalog[key][0]!.kits[0]!);},key===purpose)));
        renderTargets(true);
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
        for(const el of group.querySelectorAll<HTMLButtonElement>('.kit-tabs button,.kit-roles button,.kit-variants button'))el.disabled=locked;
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
        if(destination&&!q.parts.some(p=>p.name===destination?.name))clearRoute();
        list.replaceChildren(...q.parts.map(row=>{
            const line=node('div','kit-row'),left=node('div'),title=node('strong','',row.name);
            const parts=[row.slot==='software'?t(abilityLabel[goal.ability]):row.slot.toUpperCase()];
            if(row.state!=='owned')parts.push(site[row.market]+' · CRL '+(row.levelNow??row.level),
                (row.price===undefined?'≈ ':'')+format(row.price??row.reference)+'\u00a0CR');
            left.append(title,node('small','',parts.join(' · ')));
            const badge=row.state==='ready'?button(t('c3.kit.buy'),()=>void navigate(row)):node('span','',t('c3.kit.'+(row.state==='owned'?'inStock':row.state==='pending'?'hold':row.state)));
            line.dataset.state=row.state;
            if(row.state==='ready')badge.setAttribute('aria-label',t('c3.kit.buy')+' '+row.name+' · '+row.price+' CR');
            line.append(left,badge);
            if(destination?.name===row.name){
                line.append(status);
                if(routeKey==='review'&&!match(destination,row))showRoute(row.state==='stale'?'priceTimeout':'changed');
            }
            return line;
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
        if(!locked&&routeKey==='review'&&destination&&!reviewVisible(destination))clearRoute();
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
            if(step.valid()){
                if(destination)showRoute('retry');
                else status.textContent=t('c3.kit.retry');
            }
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
    async function renewPrice(step:NonNullable<ReturnType<typeof begin>>,selectedRole:Role,row:BuildRow){
        const active=()=>step.valid()&&document.visibilityState==='visible';
        if(!active())return null;
        showRoute('priceCheck');
        await client().refresh(`quote:${row.market}`,step.scope);
        // A queue acknowledgement can precede both the lots and the account snapshot.
        // Re-read the local snapshot only. Never re-submit a connection or a purchase.
        const deadline=Date.now()+14000;
        for(let i=0;i<15&&active()&&Date.now()<deadline;i++){
            await delay(i<3?400:1000);
            if(!active())break;
            if(!state()?.idle)continue;
            const next=await client().inspectBuild(selectedRole,step.scope);
            if(!active())break;
            const item=next.parts.find(part=>part.name===row.name);
            if(!needsPriceRead(item)&&state()?.idle)return next;
        }
        return null;
    }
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
            destination=row;
            paint(report);
            showRoute('reading');
            let fresh=await readStock(step,selectedRole,report.at);
            if(!step.valid())return;
            if(!fresh){showRoute('timeout');return;}
            const find=(q:Quote)=>q.parts.find(item=>item.name===row.name);
            const item=find(fresh);
            if(needsPriceRead(item)&&(item?.state==='stale'||match(row,item))){
                fresh=await renewPrice(step,selectedRole,row);
                if(!step.valid())return;
                if(!fresh){seen='';showRoute('priceTimeout');return;}
            }
            report=fresh;paint(fresh);
            if(!fresh.ready||!fresh.read){showRoute('timeout');return;}
            if(!match(row,find(fresh))){showRoute('changed');return;}
            const checkedAt=fresh.at;
            let invalidReason='changed';
            const check=async()=>{
                if(!step.valid())return false;
                const q=await client().inspectBuild(selectedRole,step.scope,true);
                if(!step.valid())return false;
                if(!q.ready||!q.read||q.at<checkedAt||Date.now()-q.at>30000){invalidReason='timeout';return false;}
                const offer=find(q);
                if(offer?.state==='stale')invalidReason='priceTimeout';
                return match(row,offer);
            };
            // The game may still be releasing its read-only operation when the response arrives.
            if(!state()?.idle)await delay(500);
            if(!await check()){if(step.valid())showRoute(invalidReason);return;}
            const result=await guidePurchase(row,{
                valid:()=>step.valid()&&!!state()?.idle,signal:step.signal,verify:check,
                progress:key=>{if(step.valid())showRoute(key);},
                observing:()=>same(observedScope?observedScope()??undefined:state()?.scope,step.scope),
                confirmed:balance=>void followPurchase(balance===undefined?row:{...row,balance},selectedRole,step.scope),
            });
            if(step.valid())showRoute(result==='changed'?invalidReason:result);
        }catch(e){if(step.valid()){routeKey='';status.textContent=error(message(e));}}
        finally{step.finish();}
    }
    panel.addEventListener('toggle',()=>{if(panel.open){translate();update();}else reset();});
    if(panel.open){translate();update();}
    return {update,reset,translate:()=>{if(panel.open){
        if(!destination)clearPreview();
        translate();
        if(routeKey)showRoute(routeKey);
    }}};
}
Object.assign(globalThis,{Cor3LoadoutFinder:Object.freeze({mount})});
