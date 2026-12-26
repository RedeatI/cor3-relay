// Only the COR3 game's own job resources, on the currently selected game server.
export {};
type Row = Record<string,unknown>;
type Action = 'get.files'|'get.logs'|'get.transit'|'file.search-valuable';
type Resource = 'files'|'logs'|'ips';
type Job = {jobId:string; serverId:string};
type Reply = {data?:Row; error?:unknown};
type Hooks = {
    valid():boolean;
    read():Promise<Reply|undefined>;
    ready():Promise<boolean>;
    reserve():Promise<boolean>;
    search():Promise<Reply|undefined>;
    wait():Promise<unknown>;
};
const row=(v:unknown): v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const actions:Record<Resource,Action>={files:'get.files',logs:'get.logs',ips:'get.transit'};
const actionAllowed=(name:string):name is Action=>['get.files','get.logs','get.transit','file.search-valuable'].includes(name);
function complete(data:unknown,key:Resource,job:Job): data is Row{
    if(!row(data)||!Array.isArray(data[key])||data.partial===true||data.hasMore===true||
        (data.serverId!=null && data.serverId!==job.serverId) || (row(data.server)&&data.server.id!=null&&data.server.id!==job.serverId))return false;
    return data[key].every(item=>row(item) && (item.serverId==null||item.serverId===job.serverId) &&
        (item.jobId==null||typeof item.jobId==='string') &&
        (key==='files'?typeof item.fileId==='string'&&item.fileId.length>0:key==='logs'?Number.isSafeInteger(item.seq):typeof item.ip==='string'&&!!item.ip));
}
function exists(data:Row,key:Resource,job:Job,targets:readonly string[]){
    return (data[key] as Row[]).some(x=>x.jobId===job.jobId ||
        (key==='files'&&!x.jobId&&targets.includes(String(x.fileId))) || (key==='ips'&&targets.includes(String(x.ip))));
}
async function recover(job:Job,key:Resource,initial:Reply,targets:readonly string[],hooks:Hooks): Promise<Reply> {
    if(!hooks.valid()||!job.jobId||!job.serverId||initial.error||!complete(initial.data,key,job)||exists(initial.data,key,job,targets))return initial;
    // A second read can find a late target and costs no SEARCH cooldown.
    const later=await hooks.read();
    if(!hooks.valid()||!later||later.error||!complete(later.data,key,job))return initial;
    if(exists(later.data,key,job,targets))return later;
    if(!await hooks.ready() || !hooks.valid() || !await hooks.reserve() || !hooks.valid())return later;
    const reply=await hooks.search();
    if(!hooks.valid()||!reply||reply.error||!row(reply.data)||reply.data.success===false||
        (reply.data.serverId!=null && reply.data.serverId!==job.serverId) ||
        !(Array.isArray(reply.data.found)||Number.isFinite(reply.data.searchPowerUsed)||reply.data.success===true))return later;
    await hooks.wait();
    if(!hooks.valid())return later;
    const update=await hooks.read();
    return hooks.valid()&&update&&!update.error&&complete(update.data,key,job)?update:later;
}
type Pending={id:string;socket:unknown;serverId:string;issued:number;gate:string};
function transport(deps:{ gate():string; post(m:Row):void; now():number; send(text:string,admit:(socket:unknown)=>boolean):boolean }){
    const pending=new Map<string,Pending>();
    function request({id,action,serverId}:Row) {
        if(typeof id!=='string'||!/^\d{1,16}-\d{1,16}$/.test(id)||typeof action!=='string'||!actionAllowed(action)||
            typeof serverId!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(serverId))return;
        const gate=deps.gate(),issued=deps.now();
        const valid=()=>gate===deps.gate() && deps.now()>=issued && deps.now()-issued<4000;
        const sent=deps.send('42'+JSON.stringify(['event',{event:{name:'sai',action},data:{serverId}}]),socket=>{
            const last=pending.get(action);
            if(!valid() || (last && last.gate===gate && last.issued+15000>issued))return false;
            pending.set(action,{id,socket,serverId,issued:deps.now(),gate});
            return true;
        });
        if(!sent)deps.post({type:'COR3_GAME_RESOURCE_REPLY',id,action,serverId,error:true});
    }
    function observe(action:string,payload:Reply,socket:unknown){
        const last=pending.get(action);
        if(!last||last.socket!==socket||last.gate!==deps.gate()||deps.now()<last.issued||deps.now()-last.issued>15000)return;
        const {id,serverId}=last;
        if(payload.data?.serverId!=null&&payload.data.serverId!==serverId)return;
        pending.delete(action);
        deps.post({type:'COR3_GAME_RESOURCE_REPLY',id,action,serverId,data:payload.data,error:!!payload.error});
    }
    return Object.freeze({request,observe});
}
Object.assign(globalThis,{Cor3GameTargets:Object.freeze({actions:Object.freeze(actions),transport,recover})});
