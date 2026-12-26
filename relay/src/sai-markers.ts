// Value hints for a game window the player already opened. No reads or clicks on the game network.
export {};
type Row = Record<string, unknown>;
type Entry = {id:string; name:string; source:string; marked:boolean; price:number; risk:number; tags:string[]};
type Owner = {accountId:string; documentId:string};
type Deps = { current():Owner|null; enabled():Promise<boolean> };
const object = (v:unknown):v is Row => !!v && typeof v==='object' && !Array.isArray(v);
const clean = (v:unknown) => typeof v==='string' && v.length<=256 ? v.trim() : '';
function amount(v:unknown) {
    const n=typeof v==='number'||typeof v==='string'?Number(v):0;
    return Number.isFinite(n)&&n>0?n:0;
}
function entry(raw:unknown): Entry|null {
    if(!object(raw))return null;
    const id=clean(raw.fileId)||clean(raw.id);
    if(!id)return null;
    const tags=Array.isArray(raw.tags)?raw.tags.slice(0,12).map(t=>clean(object(t)?t.label||t.key:t)).filter(Boolean):[];
    return {id,name:clean(raw.name),source:clean(raw.source),marked:raw.isValuableMarked===true,
        price:amount(raw.basePrice),risk:amount(raw.detectRate),tags};
}
function list(raw:unknown) {
    return Array.isArray(raw)&&raw.length<=2000?raw.map(entry).filter((item):item is Entry=>!!item):[];
}
function update(files:Entry[],type:string,data:Row) {
    if(type==='COR3_AUTOJOB_SAI_FILES')return list(data.files);
    if(type==='COR3_AUTOJOB_SAI_FILE_DELETE')return files.filter(f=>f.id!==data.deletedFileId);
    if(type==='COR3_AUTOJOB_SAI_FILE_UPLOAD'){
        const added=entry(data.file);
        return added?[added,...files.filter(f=>f.id!==added.id)].slice(0,2000):files;
    }
    if(type==='COR3_VALUABLE_FILE_SEARCH'){
        const hits=new Map(list(data.found).map(f=>[f.id,f.price]));
        return files.map(f=>hits.has(f.id)?{...f,marked:true,price:Math.max(f.price,hits.get(f.id)!)}:f);
    }
    return files;
}
function kind(f:Entry) {
    if(['user','system','job'].includes(f.source))return f.source;
    if(f.marked)return 'valuable';
    if(f.price||f.tags.length)return 'priced';
    return f.source&&f.source!=='generated'?'other':'';
}
function index(files:Entry[]){
    const byId=new Map<string,Entry|null>(),byName=new Map<string,Entry|null>();
    for(const f of files){
        byId.set(f.id,byId.has(f.id)?null:f);
        if(f.name)byName.set(f.name,byName.has(f.name)?null:f);
    }
    return (id:string,name:string)=>id?byId.get(id):byName.get(name);
}
const rootSelector='[data-component-name="ServerAdministrationInterfaceApplication"]';
const accepted=new Set(['COR3_AUTOJOB_SAI_FILES','COR3_AUTOJOB_SAI_FILE_DELETE','COR3_AUTOJOB_SAI_FILE_UPLOAD','COR3_VALUABLE_FILE_SEARCH']);
const colors:Record<string,string>={user:'#6ab0ff',system:'#ef7878',job:'#f8d77d',valuable:'#63eac3',priced:'#ffc174',other:'#eaa2ff'};
function create(deps:Deps) {
    let owner:Owner|null=null,files:Entry[]=[],revision=0,enabled:boolean|undefined,server='';
    let frame=0,expires=0,observer:MutationObserver|null=null,root:Element|null=null;
    const painted=new Map<HTMLElement,{shadow:string; badge:HTMLElement}>();
    function clear(){
        observer?.disconnect();
        for(const [row,{shadow,badge}] of painted){
            badge.remove();
            if(row.dataset.relayFileShadow===row.style.boxShadow)row.style.boxShadow=shadow;
            delete row.dataset.relayFileShadow;
        }
        painted.clear();
    }
    function reset(){
        ++revision;
        clearTimeout(frame);clearTimeout(expires);
        clear();observer=null;root=null;owner=null;enabled=undefined;files=[];server='';
    }
    const valid=(v:Owner|null)=>!!v&&owner?.accountId===v.accountId&&owner.documentId===v.documentId;
    function schedule(){clearTimeout(frame);frame=window.setTimeout(render,120);}
    function render(){
        clear();
        if(!enabled||!files.length||!valid(deps.current()))return;
        root=document.querySelector(rootSelector);
        if(!root)return;
        const tab=root.querySelector('[data-component-name="SaiFiles"]')??root;
        const area=tab.querySelector('[data-component-name="ScrollArea"]')?.firstElementChild;
        const match=index(files);
        if(area)for(const row of area.children){
            if(!(row instanceof HTMLElement))continue;
            const label=row.firstElementChild??row;
            const id=row.dataset.fileId||label.getAttribute('data-file-id')||'';
            const f=match(id,label.textContent?.trim()||'');
            if(!f)continue;
            const color=colors[kind(f)];
            const text=[f.price?'CR '+f.price.toLocaleString():'',f.risk?'△ '+f.risk+'%':'',f.tags.length?'ⓘ':''].filter(Boolean).join(' · ');
            if(!color&&!text)continue;
            const badge=document.createElement('span'),shadow=row.style.boxShadow;
            if(color){
                row.style.boxShadow='inset 3px 0 '+color;
                row.dataset.relayFileShadow=row.style.boxShadow;
            }
            if(text){
                badge.textContent=text;
                badge.title=f.tags.join(', ');
                badge.style.cssText='display:inline-block;max-width:12em;overflow:hidden;text-overflow:ellipsis;vertical-align:middle;margin-inline-start:8px;font:600 12px/1.45 system-ui;white-space:nowrap;color:'+(color||'#ffd198');
                label.appendChild(badge);
            }
            painted.set(row,{shadow,badge});
        }
        observer??=new MutationObserver(schedule);
        observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['data-file-id']});
    }
    function read(){
        const epoch=++revision;
        void deps.enabled().then(value=>{
            if(epoch!==revision||!valid(deps.current()))return;
            enabled=value;
            if(value)schedule();else clear();
        }).catch(()=>{if(epoch===revision)reset();});
    }
    function receive(msg:Row){
        if(!msg||typeof msg.type!=='string'||!accepted.has(msg.type))return;
        const current=deps.current();
        if(!valid(current)){reset();owner=current;}
        if(!current)return;
        if(msg.error||!object(msg.data)){if(msg.type==='COR3_AUTOJOB_SAI_FILES')reset();return;}
        const id=clean(msg.data.serverId);
        if(id&&server&&id!==server&&msg.type!=='COR3_AUTOJOB_SAI_FILES')return;
        if(msg.type==='COR3_AUTOJOB_SAI_FILES')server=id;
        else if(!files.length)return;
        files=update(files,msg.type,msg.data);
        clearTimeout(expires);
        expires=window.setTimeout(reset,300000);
        if(enabled===undefined)read();
        else if(enabled)schedule();
    }
    return Object.freeze({receive,reset,changed:()=>{if(owner)read();}});
}
Object.assign(globalThis,{Cor3FileMarkers:Object.freeze({create,entry,kind,index,update})});
