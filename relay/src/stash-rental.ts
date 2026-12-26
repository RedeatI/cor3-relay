// Temporary storage capacity. Re-read offers before spending and confirm by the new paid-through date.
export {};
type Row = Record<string,unknown>;
type Plan = { specialistType:string; kind:string; level:number; priceId:string; credits:number; bonusSlots:number; prior:number };
type Active = { spec: Row; item: Row; level: number; until: number; grace: number; specialistType:string; kind:string };
type Intent = { plan:Plan; started:number; status:'waiting'|'confirmed'|'rejected'|'changed'; updated:number; automatic:boolean };
type Task = {valid():boolean;finish():void;onRelease(fn:()=>void):void};
type Deps = {
    allowed():boolean; blocked():boolean;
    enqueue(run:(task:Task)=>Promise<void>):string;
    get(keys:string[]):Promise<Row>;
    set(patch:Row):Promise<unknown>;
    post(message:Row):void;
    now?():number;
};
const row = (v:unknown):v is Row => !!v && typeof v==='object' && !Array.isArray(v);
const rows = (v:unknown) => Array.isArray(v) ? v.filter(row) : [];
const number = (v: unknown): v is number => typeof v==='number' && Number.isSafeInteger(v) && v>=0;
const token = (v: unknown): v is string => typeof v==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
function time(v:unknown) {
    const n = typeof v==='string' && /^\d{10,13}$/.test(v) ? Number(v) : v;
    const at = number(n) ? (n < 1e12 ? n*1000 : n) : typeof n==='string' ? Date.parse(n) : 0;
    return Number.isFinite(at) && at>0 && at<8640000000000000 ? at : 0;
}
function price(item:Row) {
    return rows(item.prices).find(p=>token(p.id) && number(p.credits) && p.credits>0 &&
        (p.items==null || (Array.isArray(p.items) && !p.items.length)));
}
function catalog(raw:unknown, now=Date.now()) {
    const active:Active[]=[], options:Plan[]=[];
    let uncertain = !row(raw) || !Array.isArray(raw.specialists);
    for(const spec of rows(row(raw)?raw.specialists:null)){
        const specialistType = spec.specialistType ?? spec.type ?? 'ENGINEER';
        if (specialistType !== 'ENGINEER') continue;
        for(const item of rows(spec.temporary)){
            const kind = item.kind ?? 'TEMPORARY';
            if(kind!=='TEMPORARY')continue;
            const level = item.level, bonusSlots=item.bonusSlots;
            const until = time(item.expiresAt), grace=time(item.gracePeriodEndAt);
            if(item.owned===true) {
                if(!until || !number(level) || !number(bonusSlots) || !bonusSlots || (until<=now && (!grace || grace<=until))) uncertain=true;
                if(until>now || grace>now)active.push({level:number(level)?level:0,until,grace,item,spec,specialistType,kind});
            } else if(item.owned===false || item.owned==null) {
                if(item.status!=null && !['AVAILABLE','UNOWNED','NOT_OWNED'].includes(String(item.status)))continue;
                if(until>now||grace>now||!number(level)||!number(bonusSlots)||!bonusSlots)continue;
                const p=price(item);
                if(p)options.push({specialistType,kind,level,bonusSlots,priceId:String(p.id),credits:Number(p.credits),prior:0});
            }
        }
    }
    const current=active.sort((a,b)=>b.level-a.level || b.until-a.until)[0];
    if(current && active[1]?.level===current.level)uncertain=true;
    let renewal:Plan|undefined;
    if(!uncertain && current && current.until<=now && current.grace>now &&
        (current.item.status==null || current.item.status==='IN_GRACE')){
        const p=price(current.item);
        const matches=options.filter(x=>x.level===current.level && x.bonusSlots===current.item.bonusSlots);
        const offer = p ? {priceId:String(p.id),credits:Number(p.credits)} : matches.length===1 ? matches[0] : null;
        if(offer)renewal={specialistType:current.specialistType,kind:current.kind,level:current.level,
            bonusSlots:Number(current.item.bonusSlots),priceId:offer.priceId,credits:offer.credits,prior:current.until};
    }
    const offers=uncertain?[]:options.filter(x=>(!current || x.level>current.level && x.bonusSlots>Number(current.item.bonusSlots))
        && options.filter(y=>y.level===x.level).length===1).sort((a,b)=>a.level-b.level);
    const choices = renewal?[renewal,...offers]:offers;
    return {current,renewal,offers,choices,uncertain};
}
function matches(a:unknown,b:Plan){
    return row(a)&&Object.keys(b).every(k=>a[k]===b[k as keyof Plan]);
}
function confirmed(raw:unknown, plan:Plan, now=Date.now()){
    const {current,uncertain} = catalog(raw,now);
    return !uncertain && !!current && current.level===plan.level && current.specialistType===plan.specialistType &&
        current.kind===plan.kind && current.item.bonusSlots===plan.bonusSlots && current.until>Math.max(plan.prior,now) &&
        current.item.status!=='IN_GRACE';
}
function create(deps:Deps){
    const now=deps.now ?? Date.now;
    let timer: ReturnType<typeof setTimeout> | undefined, running=false, generation=0, serial=0;
    let read: {id:number; done:(raw:unknown)=>void}|undefined;
    let response: {id:number; done:(phase:string)=>void}|undefined;
    let attempt=0;
    function schedule(delay:number){
        clearTimeout(timer);
        timer=undefined;
        if(!deps.allowed() || !Number.isFinite(delay))return;
        timer=setTimeout(()=>{timer=undefined;void check();},Math.max(1000,Math.min(3600000,delay)));
    }
    function reset(){
        generation++;
        clearTimeout(timer);
        timer=undefined;
        read?.done(null);response?.done('unknown');
        running=false;attempt=0;
    }
    async function check(){
        const stamp=generation;
        if(!deps.allowed()||running)return;
        try{
            const data=await deps.get(['autoStashRenewEnabled','stashRentalIntentV1']);
            if(stamp!==generation||!deps.allowed())return;
            const waiting=row(data.stashRentalIntentV1)&&data.stashRentalIntentV1.status==='waiting';
            if(data.autoStashRenewEnabled!==true&&!waiting)return;
            if(deps.blocked()){schedule(60000);return;}
            const result=enqueue();
            if(!result)schedule(60000);
        } catch {if(stamp===generation)schedule(60000);}
    }
    function state() {
        const id=++serial;
        return new Promise<unknown>(resolve=>{
            const done=(value:unknown)=>{
                clearTimeout(timeout);
                if(read?.id===id)read=undefined;
                resolve(value);
            };
            const timeout=setTimeout(()=>done(null),8000);
            read={id,done};
            deps.post({type:'COR3_REQUEST_SPECIALISTS',requestId:id});
        });
    }
    function purchase(plan:Plan) {
        const id=++serial;
        return new Promise<string>(resolve=>{
            const done=(phase:string)=>{
                clearTimeout(timeout);
                if(response?.id===id)response=undefined;
                resolve(phase);
            };
            const timeout=setTimeout(()=>done('unknown'),4000);
            response={id,done};
            deps.post({type:'COR3_PURCHASE_SPECIALIST',requestId:id,specialistType:plan.specialistType,kind:plan.kind,level:plan.level,priceId:plan.priceId});
        });
    }
    function receive(message:Row){
        const payload=message.data;
        if(message.action==='purchase'&&response && message.requestId===response.id)
            response.done(message.failed===true?'rejected':'sent');
        if(message.action==='get.state'&&read && message.requestId===read.id)
            read.done(message.failed!==true && row(payload)&&Array.isArray(payload.specialists) ? payload : null);
    }
    function enqueue(request?:Plan) {
        if(running||!deps.allowed()||deps.blocked())return false;
        const stamp=generation, requestedAt=now();
        running=true;
        const admitted=deps.enqueue(async task=>{
            const valid=()=>stamp===generation && task.valid() && deps.allowed();
            let delay=60000;
            task.onRelease(()=>{
                if(stamp!==generation)return;
                read?.done(null);response?.done('unknown');
                running=false;schedule(delay);
            });
            try{
                if(!valid()||deps.blocked())return;
                const raw=await state();
                if(!raw||!valid()||deps.blocked())return;
                const data=await deps.get(['autoStashRenewEnabled','stashRentalIntentV1']);
                if(!valid())return;
                const automatic=data.autoStashRenewEnabled===true;
                const {current,choices,renewal}=catalog(raw,now());
                const prior=data.stashRentalIntentV1 as Intent|undefined;
                delay=automatic ? current && current.until>now() ? current.until-now()+30000 : 3600000 : Infinity;
                if(prior?.status==='waiting'){
                    const complete=confirmed(raw,prior.plan,now());
                    // A missed receipt prompts reads only, even after a reload or a second click.
                    if(complete)await deps.set({stashRentalIntentV1:{...prior,status:'confirmed',updated:now()}});
                    else if(current && current.until!==prior.plan.prior && current.level>=prior.plan.level)
                        await deps.set({stashRentalIntentV1:{...prior,status:'changed',updated:now()}});
                    else delay=now()-prior.started<180000 ? 30000 : 1800000;
                    return;
                }
                if(!request&&!automatic)return;
                const plan=request?choices.find(p=>matches(request,p)):renewal;
                if(!plan || (request && now()-requestedAt>30000)) {
                    if(request)await deps.set({stashRentalIntentV1:{status:'changed',updated:now()}});
                    else if(current&&current.until<=now()&&current.grace>now()&&++attempt<=3)delay=60000;
                    return;
                }
                if(prior?.status==='confirmed' && prior.plan && matches(prior.plan,plan) && now()-prior.updated<600000)return;
                if(prior?.status==='rejected' && prior.plan && matches(prior.plan,plan) && !request && now()-prior.updated<300000){
                    delay=prior.updated+300000-now();return;
                }
                const intent:Intent={plan,started:now(),status:'waiting',updated:now(),automatic:!request};
                if(!valid()||deps.blocked())return;
                delay=30000;
                await deps.set({stashRentalIntentV1:intent});
                if(!valid())return;
                const verify=await deps.get(['autoStashRenewEnabled','stashRentalIntentV1']);
                if(!valid())return;
                const pending=verify.stashRentalIntentV1 as Intent|undefined;
                if(pending?.started!==intent.started||pending.status!=='waiting'||!matches(pending.plan,plan))return;
                if(deps.blocked() || (!request&&verify.autoStashRenewEnabled!==true) || !catalog(raw,now()).choices.some(x=>matches(plan,x))){
                    await deps.set({stashRentalIntentV1:{...intent,status:'changed',updated:now()}});
                    return;
                }
                const result=await purchase(plan);
                if(!valid())return;
                const latest=await state();
                if(!valid())return;
                const success=confirmed(latest,plan,now());
                if(success||result==='rejected'){
                    const status=success?'confirmed':'rejected';
                    await deps.set({stashRentalIntentV1:{...intent,status,updated:now()}});
                    if(success){
                        attempt=0;
                        delay=automatic?3600000:Infinity;
                        if(valid())deps.post({type:'COR3_REQUEST_STASH'});
                    } else delay=automatic?Math.min(1200000,300000*2**Math.min(attempt++,2)):Infinity;
                }
            } catch {delay=60000;}
            finally {if(valid())task.finish();}
        });
        if(admitted==='started'||admitted==='queued')return true;
        running=false;
        return false;
    }
    return Object.freeze({receive,reset,schedule,check,manual:(plan:unknown)=>row(plan)&&enqueue(plan as Plan)});
}
Object.assign(globalThis,{Cor3StashRental:Object.freeze({time,catalog,matches,confirmed,create})});
