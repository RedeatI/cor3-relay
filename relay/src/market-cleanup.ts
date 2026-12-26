// Work from server status, not the wall clock or a locally shortened job list.
export {};
type Row = Record<string,unknown>;
type Job = { marketKey:string; marketId:string; jobId:string; status:'FAILED'|'EXPIRED' };
type Market = { id:string; key:string };
type Markets = Record<string,Market>;
type Flag = { failed:boolean; expired:boolean };
type Hold = { jobId:string; marketKey:string; at:number; reset:string };
type Deps = {
    markets: Markets; documentId:string; valid():boolean; now():number;
    get(keys:string[]):Promise<Row>; set(patch:Row):Promise<unknown>;
    read(market:string):Promise<number|null>;
    dismiss(job:Job):void; wait(ms:number):Promise<void>;
};
const row=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const rows=(v:unknown)=>Array.isArray(v)?v.filter(row):[];
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const keys=['autoCleanupFailedJobsEnabled','autoCleanupExpiredJobsEnabled','autoJobsUnconfirmedIds','autoJobsReceiptHoldsV1','marketDismissPendingV1','autoJobsDispatch'];
function flags(state:Row): Flag{
    return {failed:state.autoCleanupFailedJobsEnabled===true,expired:state.autoCleanupExpiredJobsEnabled===true};
}
function holds(state:Row,now:number){
    return rows(state.marketDismissPendingV1).filter(t=>id(t.jobId)&&id(t.marketKey)&&typeof t.reset==='string'&&
        Number.isSafeInteger(t.at)&&Number(t.at)>now-7*86400000) as Hold[];
}
function eligible(raw:unknown,key:string,marketId:string,allow:Flag,saved:Row={},now=Date.now()){
    const result:Job[]=[];
    if(!row(raw)||!Array.isArray(raw.recentJobs)||!id(key)||!id(marketId)||
        (row(raw.market)&&raw.market.id&&raw.market.id!==marketId))return result;
    const excluded=new Set(Array.isArray(saved.autoJobsUnconfirmedIds)?saved.autoJobsUnconfirmedIds:[]);
    for(const x of rows(saved.autoJobsReceiptHoldsV1))excluded.add(x.id);
    if(row(saved.autoJobsDispatch)&&Array.isArray(saved.autoJobsDispatch.jobIds))for(const target of saved.autoJobsDispatch.jobIds)excluded.add(target);
    for(const x of holds(saved,now))if(x.marketKey===key)excluded.add(x.jobId);
    for(const item of rows(raw.jobs))excluded.add(item.id);
    const selected=new Set<string>();
    for(const job of rows(raw.recentJobs)){
        if(!id(job.id)||excluded.has(job.id))continue;
        if(selected.has(job.id)){if(!result.some(r=>r.jobId===job.id&&r.status===job.status))excluded.add(job.id);continue;}
        if(job.marketId!=null&&job.marketId!==marketId||job.claimPending===true||job.canClaim===true||job.claimable===true||
            (job.status!=='FAILED'&&job.status!=='EXPIRED')){
            excluded.add(job.id);continue;
        }
        if(job.status==='FAILED'?!allow.failed:!allow.expired){excluded.add(job.id);continue;}
        selected.add(job.id);
        result.push({marketKey:key,marketId,jobId:job.id,status:job.status});
    }
    return result.filter(j=>!excluded.has(j.jobId));
}
async function run(req:unknown,automatic:boolean,deps:Deps){
    const {markets,now,valid}=deps;
    const requested=rows(req).filter(j=>typeof j.marketKey==='string'&&Object.hasOwn(markets,j.marketKey)&&
        markets[j.marketKey]?.id===j.marketId && id(j.jobId) && (j.status==='FAILED'||j.status==='EXPIRED'));
    const started=now();
    let submitted=0, cleared=0, outstanding=0;
    async function fresh(key:string) {
        const spec=markets[key];
        if(!spec||!valid())return;
        const readAt=now(),readId=await deps.read(key);
        if(!readId||!valid()||readId<readAt-1000)return;
        for(let i=0;i<10&&valid();i++){
            const state=await deps.get([spec.key,'marketReadProofs',...keys]);
            if(!valid())return;
            const data=state[spec.key],proof=row(state.marketReadProofs)?state.marketReadProofs[key]:undefined;
            if(row(data)&&row(proof)&&proof.documentId===deps.documentId&&proof.jobsReadId===readId&&data.relayJobsReadId===readId){
                if(proof.status!=='ok'||proof.complete!==true||!Array.isArray(data.jobs)||!Array.isArray(data.recentJobs)||
                   (row(data.market)&&data.market.id&&data.market.id!==spec.id)||
                   typeof data.nextJobsResetAt!=='string'||!(Date.parse(data.nextJobsResetAt)>now()))return;
                return {data,proof,state,reset:data.nextJobsResetAt};
            }
            await deps.wait(150);
        }
    }
    for(const [key,spec] of Object.entries(markets)){
        const group=requested.filter(x=>x.marketKey===key);
        if(!valid()||now()-started>150000)break;
        if(!group.length)continue;
        const before=await fresh(key);
        if(!before||!valid())continue;
        const allowed=automatic?flags(before.state):{failed:true,expired:true};
        const targets=eligible(before.data,key,spec.id,allowed,before.state,now()).filter(j=>group.some(x=>x.jobId===j.jobId&&x.status===j.status));
        const sent=new Set<string>();
        for(const item of targets){
            if(!valid()||now()-started>150000||!(Date.parse(before.reset)>now()))break;
            const saved=await deps.get([...keys,'marketReadProofs']);
            const last=row(saved.marketReadProofs)?saved.marketReadProofs[key]:undefined;
            if(!valid()||!row(last)||last.jobsReadId!==before.proof.jobsReadId||last.documentId!==deps.documentId)break;
            if(!eligible(before.data,key,spec.id,automatic?flags(saved):allowed,saved,now()).some(x=>x.jobId===item.jobId))continue;
            const pending=holds(saved,now());
            if(pending.length>=2000)break;
            pending.push({jobId:item.jobId,marketKey:key,at:now(),reset:before.reset});
            await deps.set({marketDismissPendingV1:pending});
            if(!valid())break;
            deps.dismiss(item);
            submitted++;sent.add(item.jobId);
            await deps.wait(500);
        }
        if(!sent.size)continue;
        outstanding+=sent.size;
        if(!valid())break;
        await deps.wait(900);
        const after=await fresh(key);
        if(!after||!valid()||after.reset!==before.reset||Number(after.proof.jobsReadId)<=Number(before.proof.jobsReadId))continue;
        const present=new Set([...rows(after.data.jobs),...rows(after.data.recentJobs)].map(x=>x.id));
        const removed=new Set([...sent].filter(x=>!present.has(x)));
        cleared+=removed.size;outstanding-=removed.size;
        if(removed.size)await deps.set({marketDismissPendingV1:holds(after.state,now()).filter(x=>x.marketKey!==key||!removed.has(x.jobId))});
    }
    if(valid())await deps.set({marketCleanupResultV1:{started,at:now(),submitted,cleared,outstanding}});
    return {submitted,cleared,outstanding};
}
Object.assign(globalThis,{Cor3MarketCleanup:Object.freeze({flags,eligible,run})});
