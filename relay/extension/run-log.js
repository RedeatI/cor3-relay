/* Redaction adapted from SaltApocalypse/cor3-helper v2.0.0-salta; see LICENSE.upstream. */
(function(root){'use strict';
 const sensitive=/^sid$|authorization|cookie|(?:^|[_-])(?:token|jwt|session(?:[_-]?id)?|password|secret|api[_-]?key)(?:$|[_-])|(?:bearer|access|refresh|auth|id|api|csrf|xsrf)[_-]?token|client[_-]?secret/i;
 const URL_USERINFO = /\b((?:https?|wss?):\/\/)[^\s/?#@:]+:[^\s/?#@]*@/gi;
 const headers=/(^|[\s,])((?:set-cookie|cookie|proxy-authorization|authorization|x-(?:api-key|csrf-token|xsrf-token))[ \t]*:[ \t]*)[^\r\n]*/gi;
 const fields=/(\b(?:authorization|cookie|password|secret|token|jwt|session(?:[_-]?id)?|sid|(?:bearer|access|refresh|auth|id|api|csrf|xsrf)[_-]?token|client[_-]?secret|api[_-]?key)["']?\s*[:=]\s*)("(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|"[^\r\n]*|'[^\r\n]*|\[REDACTED\]|[^\s,;}&\]]+)/gi;
 // Old game search logs are HTML fragments. Read their text without
 // handing page-provided markup to an HTML element or loading its resources.
 function plainLog(value){
  if(typeof value!=='string')return '';
  const source=value.slice(0,65536),out=[];
  const tags=/<(\/?)([a-z][a-z0-9-]*)(?=[\s/>])[^<>]*>/gi;
  let match,last=0,skip=null;
  while((match=tags.exec(source))){
   const name=match[2].toLowerCase(),closing=!!match[1];
   if(!skip){
    out.push(source.slice(last,match.index));
    if(!closing&&['script','style','template'].includes(name))skip=name;
    if(name==='br'||(closing&&['div','p','li','tr'].includes(name)))out.push('\n');
   }else if(closing&&name===skip)skip=null;
   last=tags.lastIndex;
  }
  if(!skip)out.push(source.slice(last));
  const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
  const decoded=out.join('').replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[0-9a-f]{1,6});/gi,(full,token)=>{
   if(token[0]!=='#')return entities[token.toLowerCase()]||full;
   const code=Number(token.slice(1).replace(/^x/i,'0x'));
   return code>0&&code<=0x10ffff&&!(code>=0xd800&&code<=0xdfff)?String.fromCodePoint(code):full;
  });
  return text(decoded.trim());
 }
 function text(value){
  return String(value).replace(URL_USERINFO,'$1[REDACTED]@').replace(headers,'$1$2[REDACTED]')
   .replace(/\bBearer\s+(?!\[REDACTED\])[A-Za-z0-9._~+/=-]+/gi,'Bearer [REDACTED]')
   .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,'[REDACTED_JWT]')
   .replace(fields,(_,label,raw)=>label+((raw[0]==='"'||raw[0]==="'")?raw[0]+'[REDACTED]'+raw[0]:'[REDACTED]'));
 }
 function redact(input){
  const seen=new WeakSet();let remaining=500;
  function visit(v,key='',depth=0){
   if(sensitive.test(key))return '[REDACTED]';
   if(--remaining<0)return '[Truncated]';
   if(typeof v==='string')return text(v).slice(0,2000);
   if(typeof v==='bigint')return String(v).slice(0,2000);
   if(typeof v==='symbol')return '[Symbol]';
   if(v==null||typeof v!=='object')return typeof v==='function'?'[Function]':v;
   if(depth>8)return '[Depth]';
   if(seen.has(v))return '[Circular]';
   seen.add(v);
   if(v instanceof Error)return {name:text(v.name).slice(0,200),message:text(v.message).slice(0,2000),stack:text(v.stack||'').slice(0,2000)};
   if(Array.isArray(v)){
    if(v.length===2&&typeof v[0]==='string'&&sensitive.test(v[0]))return [text(v[0]).slice(0,200),'[REDACTED]'];
    return v.slice(0,80).map(x=>visit(x,'',depth+1));
   }
   return Object.fromEntries(Object.entries(v).slice(0,80).map(([k,x])=>[k,visit(x,k,depth+1)]));
  }
  try{return visit(input);}catch{return '[Unserializable]';}
 }
 const diagnosticLimit=64*1024;
 function diagnosticMessage(value){
  if(value==null)return '';
  if(typeof value!=='string')return diagnosticMessage(JSON.stringify(redact(value)));
  if(value.length>diagnosticLimit)return '[Diagnostic message exceeds size limit]';
  const raw=value.trimStart();
  const frame=raw.match(/^\d+(?:\/[^,]*,)?(?=[\[{])/)?.[0]||'';
  const body=raw.slice(frame.length);
  if(body.startsWith('{')||body.startsWith('[')){
   try{return frame+JSON.stringify(redact(JSON.parse(body)));}catch{}
  }
  return text(value);
 }
 function diagnosticRows(entries,{network=false,limit=2000}={}){
  if(!Array.isArray(entries))return [];
  const label=(value,max)=>typeof value==='string'?text(value).slice(0,max):'';
  return entries.slice(-limit).flatMap(row=>{
   if(!row||typeof row!=='object'||Array.isArray(row))return [];
   const timestamp=label(row.timestamp??row.ts,64);
   const message=diagnosticMessage(row.message??row.raw??row.args??row.msg);
   const id=Number.isSafeInteger(row.id)&&row.id>0?{id:row.id}:{};
   if(network)return [{...id,timestamp,direction:row.direction==='sent'?'sent':'received',message}];
   return [{...id,timestamp,message,level:label(row.level,40)||'info',category:label(row.category,40),source:label(row.source,80)}];
  });
 }
 function errorRows(entries){
  if(!Array.isArray(entries))return [];
  return entries.slice(-200).flatMap(entry=>{
   if(!entry||typeof entry!=='object'||Array.isArray(entry))return [];
   const safe=redact(entry);
   if(!safe||typeof safe!=='object')return [];
   if(JSON.stringify(safe).length<=8192)return [safe];
   return [{timestamp:safe.timestamp,source:safe.source,message:safe.message,stack:safe.stack,context:'[Truncated]'}];
  });
 }
 function create({scope=()=>null,now=()=>Date.now(),sink=()=>{}}={}){
  let key=null,entries=[],pending=null,flight=null;const stats={accepted:0,persisted:0,coalesced:0,discarded:0};
  const copyRows=rows=>rows.map(row=>({...row}));
  function drain(){
   if(flight)return flight;
   const run=async()=>{
    while(pending){
     const batch=pending;pending=null;
     const current=scope();
     if(current?.accountId!==batch.accountId||current.documentId!==batch.documentId){++stats.discarded;continue;}
     try{await sink({...batch,entries:copyRows(batch.entries)});++stats.persisted;}
     catch{++stats.discarded;}
    }
   };
   flight=Promise.resolve().then(run).finally(()=>{flight=null;if(pending)void drain();});
   flight.catch(()=>{});
   return flight;
  }
  function log(code,message='',data=null,level='info'){
   const current=scope();if(!current?.documentId||!current?.accountId)return;
   const nextKey=current.accountId+':'+current.documentId;if(nextKey!==key){key=nextKey;entries=[];}
   if(!/^[a-z][a-z0-9.-]{0,63}$/.test(code))return;
   const at=now(),previous=entries.at(-1),safeMessage=text(message).slice(0,240),scrubbed=redact(data),safeLevel=['info','warn','error','debug'].includes(level)?level:'info';
   const encoded=JSON.stringify(scrubbed);
   const safeData=encoded?.length>8192?'[Truncated]':scrubbed;
   if(previous?.code===code&&previous.level===safeLevel&&previous.message===safeMessage&&at>=previous.at&&at-previous.at<1000&&JSON.stringify(previous.data)===JSON.stringify(safeData))return;
   // Timestamps are ordered. Remove any future suffix first in case the system clock moved back.
   while(entries.length&&!(entries.at(-1).at<=at))entries.pop();
   const cutoff=at-8*3600000;
   let expired=0;
   while(expired<entries.length&&entries[expired].at<=cutoff)expired++;
   const trim=Math.max(expired,entries.length-119);
   if(trim>0)entries.splice(0,trim);
   entries.push({at,code,level:safeLevel,message:safeMessage,data:safeData});++stats.accepted;
   if(pending)++stats.coalesced;
   // Capture this document's list by reference. Only a publication needs its own snapshot.
   pending={accountId:current.accountId,documentId:current.documentId,entries};void drain();
  }
  function snapshot(){const current=scope();return current?.accountId&&current?.documentId&&current.accountId+':'+current.documentId===key?copyRows(entries):[];}
  return Object.freeze({log,flush:async()=>{while(flight||pending){if(!flight)drain();await flight;}},snapshot,stats:()=>({...stats})});
 }
 root.Cor3RunLog=Object.freeze({text,plainLog,redact,diagnosticMessage,diagnosticRows,errorRows,create});
})(globalThis);
