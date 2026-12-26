// COR3 game estimates. A risk score is never a probability or a promise of loot.
export {};
type Row=Record<string,unknown>;
type Metric={total:number; risk:number|null; seconds:number|null; failure:number|null; death:number|null; upfront:number|null};
type Cover='covered'|'free'|'cost'|'budget'|'missing'|'changed';
type Advice={reason:Cover; cover:boolean; cap:number; premium:number|null; estimated:boolean};
const record=(x:unknown):x is Row=>!!x&&typeof x==='object'&&!Array.isArray(x);
const number=(v:unknown,limit=Number.MAX_SAFE_INTEGER)=>{
    if(typeof v==='string'&&v.trim()&&/^\d+(?:\.\d+)?$/.test(v.trim()))v=Number(v);
    return typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=limit?v:null;
};
const credits=(v:unknown)=>{
    const n=number(v);
    return n!==null&&Number.isSafeInteger(n)?n:null;
};
function total(q:Row) {
    const rows=record(q.selection)?[q,q.selection]:[q];
    const values=rows.flatMap(row=>['totalCost','total_cost','totalPrice','total_price'].filter(k=>Object.hasOwn(row,k)).map(k=>credits(row[k])));
    return values.length&&values.every(x=>x===values[0])?values[0]??null:null;
}
function metrics(value:unknown): Metric|null {
    if(!record(value))return null;
    const price=total(value);
    if(price===null)return null;
    const chances=record(value.outcomeChances)?value.outcomeChances:null;
    const dead=number(chances?.deathChance,100),survived=number(chances?.failureSurviveChance,100);
    const inconsistent=dead!==null&&survived!==null&&dead+survived>100;
    const failure=inconsistent||dead===null||survived===null?null:dead+survived;
    const upfront=credits(value.prepaymentAmount),seconds=number(value.durationSeconds);
    return {total:price,seconds:seconds||null,risk:number(value.riskScore,100),failure,
        death:inconsistent?null:dead,upfront:upfront!==null&&upfront<=price?upfront:null};
}
function bestValue<T extends {config:unknown}>(candidates:T[],tie:(a:T,b:T)=>number){
    const options=candidates.flatMap(item=>{
        const m=metrics(item.config);
        return m&&m.failure!==100?[{item,m}]:[];
    });
    if(!options.length)return null;
    // An incomplete quote must not throw away the known odds of the other candidates.
    // A full or partial success counts as one completed trip.
    const useChance=options.some(x=>x.m.failure!==null);
    const useRisk=!useChance&&options.some(x=>x.m.risk!==null);
    const rows=options.filter(x=>useChance?x.m.failure!==null:!useRisk||x.m.risk!==null);
    const useDuration=rows.every(x=>x.m.seconds!==null);
    const score=(m:Metric)=>{
        const penalty=useChance?100/(100-m.failure!):useRisk?1+(m.risk??100)/100:1;
        return m.total*penalty*(useDuration?Math.sqrt(m.seconds!):1);
    };
    const row=rows.reduce((a,b)=>{
        const order=score(a.m)-score(b.m)||(a.m.failure??101)-(b.m.failure??101)||
            (a.m.risk??101)-(b.m.risk??101)||a.m.total-b.m.total||tie(a.item,b.item);
        return order<=0?a:b;
    });
    return {item:row.item,method:useChance?'odds':useRisk?'risk':'price',duration:useDuration};
}
type Base = {total:number; failure:number|null; death:number|null; upfront:number|null; eligible:boolean};
function premium(input:Row){
    const rows=record(input.selection)?[input,input.selection]:[input];
    const amounts=rows.flatMap(row=>['insuranceCost','insurancePrice','insuranceFee'].filter(k=>Object.hasOwn(row,k)).map(k=>credits(row[k])));
    if(!amounts.length)return undefined;
    return amounts.every(x=>x===amounts[0])?amounts[0]??null:null;
}
function baseline(input:unknown):Base|null {
    const m=metrics(input);
    if(!record(input)||!m||(input.hasInsurance!=null&&input.hasInsurance!==false)||(record(input.selection)&&input.selection.hasInsurance!=null&&input.selection.hasInsurance!==false)||
        (premium(input)!==undefined&&premium(input)!==0))return null;
    return {total:m.total,failure:m.failure,death:m.death,upfront:m.upfront,eligible:input.isInsuranceAvailable===true&&m.death!==null&&m.death>0};
}
// A quote usually reports the prepayment before launch, not the actual refund.
// Use at most the uninsured prepayment and leave a 10% margin on any estimate.
function advise(base:Base,insured:unknown,ceiling:number):Advice {
    const decline=(reason:Cover,premium:number|null=null):Advice=>({reason,cover:false,premium,cap:0,estimated:true});
    const m=metrics(insured);
    if(!base.eligible||!record(insured)||!m||(insured.hasInsurance!=null&&insured.hasInsurance!==true)||insured.isInsuranceAvailable!==true||
        credits(base.total)===null||!Number.isSafeInteger(ceiling)||ceiling<0)return decline('missing');
    const fee=premium(insured)??null;
    if(fee===null)return decline('missing');
    if(m.total!==base.total+fee)return decline('changed',fee);
    if(m.total>ceiling)return decline('budget',fee);
    if(fee===0)return {reason:'free',cover:true,premium:0,cap:0,estimated:false};
    const death=number(base.death,100);
    if(!death||!m.death||!credits(base.upfront))return decline('missing',fee);
    const explicit=insured.insuranceRefundAmount!=null;
    const payout=credits(explicit?insured.insuranceRefundAmount:base.upfront);
    if(payout===null||!payout)return decline('missing',fee);
    const upfront=insured.prepaymentAmount===undefined?base.upfront:m.upfront;
    if(!upfront)return decline('missing',fee);
    const cap=Math.floor(Math.min(base.upfront!,upfront,payout)*Math.min(m.death,death)*(explicit?100:90)/10000);
    return {reason:fee<=cap?'covered':'cost',cover:fee<=cap,premium:fee,cap,estimated:!explicit};
}
function describe(entry:unknown,t:(key:string,values?:Record<string,string|number>)=>string) {
    if(!record(entry)||typeof entry.at!=='number'||!Number.isFinite(entry.at)||!credits(entry.at)||
        typeof entry.cover!=='boolean'||credits(entry.total)===null)return '';
    const time=new Date(entry.at).toLocaleString(undefined,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
    const pieces=[t('c3.mercQuote',{time,cost:Number(entry.total)})];
    if(entry.reason==='covered'||entry.reason==='cost'){
        pieces.push(t(entry.cover?'c3.mercCovered':'c3.mercDeclined',{fee:credits(entry.premium)??'–',cap:credits(entry.cap)??'–'}));
    }else if(entry.reason==='budget')pieces.push(t('c3.mercOver'));
    else if(entry.reason==='missing'||entry.reason==='changed')pieces.push(t('c3.mercUnknown'));
    else if(entry.cover)pieces.push(t(entry.reason==='free'?'c3.mercFree':'popup.addInsurance'));
    if(entry.method==='risk'||entry.method==='price')pieces.push(t(entry.method==='risk'?'c3.mercByRisk':'c3.mercByPrice'));
    return pieces.join(' · ');
}
Object.assign(globalThis,{Cor3MercenaryValue:Object.freeze({metrics,bestValue,baseline,advise,describe})});
