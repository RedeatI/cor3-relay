/* Ordinary in-page UI backed by isolated extension code. Mutation requires a trusted click. */
(() => {'use strict';
 function c3Copy(id,fallback,values){
  const localized=globalThis.Cor3UiLanguage?.message?.(id,values);
  if(typeof localized==='string'&&localized!==id)return localized;
  return values?fallback.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g,(token,key)=>Object.hasOwn(values,key)?String(values[key]):token):fallback;
 }

 function createInlineChoice(control,list,beforeOpen=()=>{}){
  const label=control.getAttribute('aria-label')||'',labelKey=control.getAttribute('data-i18n-aria-label-key'),doc=control.ownerDocument;
  let rows=[],signature='',renderedSignature='',renderCount=0;
  const disabled=()=>control.disabled||control.closest('fieldset')?.disabled===true;
  function close(animate=false){
   const open=!list.hidden;
   list.inert=true;list.hidden=true;control.setAttribute('aria-expanded','false');
   if(open&&animate)globalThis.Cor3RelayMotion?.disclose(list,false);
  }
  function sync(){
   const selected=rows.find(x=>x.value===control.value);
   if(!selected)control.value=rows[0]?.value||'';
   const baseLabel=labelKey?c3Copy(labelKey,label):label;
   const text=rows.find(x=>x.value===control.value)?.label||baseLabel;
   if(control.textContent!==text)control.textContent=text;
   if(control.dataset.value!==control.value)control.dataset.value=control.value;
   const values={label:baseLabel,value:text},language=globalThis.Cor3UiLanguage;
   if(language?.setMessageAttribute)language.setMessageAttribute(control,'aria-label','c3.choice.caption',values);
   else{
    const aria=c3Copy('c3.choice.caption','{label}：{value}',values);
    if(control.getAttribute('aria-label')!==aria)control.setAttribute('aria-label',aria);
   }
   if(!list.hidden)for(const option of list.children){const pressed=String(option.value===control.value);if(option.getAttribute?.('aria-pressed')!==pressed)option.setAttribute('aria-pressed',pressed);}
   if(disabled())close();
  }
  function renderOptions(){
   if(renderedSignature===signature)return;
   renderedSignature=signature;
   const children=list.children;
   if(children.length===rows.length&&rows.every((row,index)=>children[index].value===row.value)){
    for(const [index,row] of rows.entries())children[index].textContent=row.label;
    return;
   }
   const scroll=list.scrollTop;
   list.replaceChildren();
   ++renderCount;
   for(const row of rows){
    const option=doc.createElement('button');option.type='button';option.className='choice-option';
    option.dataset.choiceOption='';option.dataset.value=row.value;option.value=row.value;option.textContent=row.label;
    list.append(option);
   }
   list.scrollTop=scroll;
  }
  function set(items,empty){
   const next=[...(empty?[{value:'',label:empty}]:[]),...items.map(item=>{
    const name=item.name+(item.category?' · '+item.category:'');
    return {value:String(item.id),label:item.installed?c3Copy('c3.choice.installed','{name}（已安装）',{name}):name};
   })];
   const key=JSON.stringify(next);
   if(key!==signature){
    signature=key;rows=next;renderedSignature='';if(list.hidden)list.replaceChildren();else renderOptions();
   }
   sync();
  }
  control.addEventListener('click',()=>{
   if(disabled())return;
   if(!list.hidden){close(true);return;}
   beforeOpen();renderOptions();list.hidden=false;list.inert=false;
   control.setAttribute('aria-expanded','true');sync();
   if(!list.hidden)globalThis.Cor3RelayMotion?.disclose(list,true);
  });
  list.addEventListener('click',event=>{
   const option=event.target.closest('[data-choice-option]');
   if(disabled()||list.hidden||!option||!list.contains(option)||!rows.some(x=>x.value===option.value))return;
   const changed=control.value!==option.value;control.value=option.value;sync();close(true);
   if(changed)control.dispatchEvent(new Event('change',{bubbles:true}));
  });
  for(const node of [control,list])node.addEventListener('keydown',event=>{
   if(event.key==='Escape'&&!list.hidden){close(true);event.preventDefault();event.stopPropagation();}
  });
  close();return Object.freeze({set,sync,close,isOpen:()=>!list.hidden,renderCount:()=>renderCount});
 }

 const samePageScope=(a,b)=>!!a&&!!b&&a.accountId===b.accountId&&a.documentId===b.documentId;
 function createViewReader({request,scope,visible,apply,failed}){
  let active=null;
  function read(){
   if(!visible())return Promise.resolve();
   const observed=scope();
   if(!observed){active=null;failed({code:'PAGE_ACCOUNT_UNAVAILABLE'});return Promise.resolve();}
   const expected={accountId:observed.accountId,documentId:observed.documentId};
   if(active&&samePageScope(active.expected,expected))return active.promise;
   const entry={expected};
   active=entry;
   const current=()=>active===entry&&visible();
   entry.promise=Promise.resolve().then(()=>request(expected)).then(view=>{
    if(!current())return;
    if(!samePageScope(scope(),expected)||!samePageScope(view?.scope,expected))throw Object.assign(Error('PAGE_CHANGED'),{code:'PAGE_CHANGED'});
    apply(view);
   }).catch(error=>{if(current())failed(error);}).finally(()=>{if(active===entry)active=null;});
   return entry.promise;
  }
  return {read,invalidate(){active=null;}};
 }

 function rememberSections(sections, storage){
  const key='cor3.relay.ui.sections';
  let saved={};
  try{saved=JSON.parse(storage().getItem(key)||'null')||{};}catch{}
  const choices=Object.create(null);
  for(const section of sections){
   if(Object.hasOwn(saved,section.id)&&typeof saved[section.id]==='boolean')section.open=saved[section.id];
   choices[section.id]=section.open;
   section.addEventListener('toggle',()=>{
    if(choices[section.id]===section.open)return;
    choices[section.id]=section.open;
    try{storage().setItem(key,JSON.stringify(choices));}catch{}
   });
  }
 }

 if(window.top!==window||!document.body||document.getElementById('cor3-helper-controls'))return;
 const shell=globalThis.Cor3HelperUi;if(!shell)return;
 const host=document.createElement('div');host.id='cor3-helper-controls';
 host.style.cssText='display:block';
 const shadow=host.attachShadow({mode:'open'});
 shadow.innerHTML=`<style>
 :host{
  all:initial;display:block;min-width:0;max-width:100%;overflow-wrap:anywhere;
  container-type:inline-size;color-scheme:dark;color:#dcecf0;font:12px/1.45 var(--c3-ui-font,system-ui,sans-serif);
  --muted:#adc2cd;--ink:#e4f3f6;--accent:var(--relay-accent,#89d2df);--rule:#2b4651;
  --surface:var(--relay-base,#0b1720);--input:color-mix(in srgb,var(--accent) 12%,var(--surface));--hover:color-mix(in srgb,var(--accent) 22%,var(--surface));--focus:var(--relay-accent,#a9ecf2);
  --feedback:130ms ease-out;
 }
 *{box-sizing:border-box}
 [hidden]{display:none!important}
 section{position:relative;width:100%;min-width:0}
 p{margin:6px 0}
 button,input,select{font:inherit;color:inherit}
 button,input[type=number],select{
  border:1px solid #395763;background:var(--input);border-radius:8px;
 }
 button{padding:6px 10px;cursor:pointer;transition:background-color var(--feedback),border-color var(--feedback),color var(--feedback)}
 button:not(:disabled):hover{background:var(--hover);border-color:#63919e}
 button:disabled,input:disabled,select:disabled{opacity:.55;cursor:default}
 button:focus-visible,input:focus-visible,details>summary:focus-visible{
  outline:2px solid var(--focus);outline-offset:2px
 }
 label{display:block;margin:6px 0}
 label.check{display:flex;align-items:center;gap:7px}
 input[type=number],select{min-width:0;max-width:100%;width:100%;padding:6px 7px}
 input[type=checkbox]{accent-color:#88d6db}
 small{color:var(--muted)}
 pre{white-space:pre-wrap;overflow-wrap:anywhere;font:11px/1.5 ui-monospace,monospace;margin:6px 0;color:#b5cbd2}
 fieldset{border:0;padding:0;margin:0;min-width:0}
 legend{font-weight:600;color:#b5dce6;margin-top:8px}
 details{border-top:1px solid var(--rule);margin-top:9px;padding-top:7px}
 summary{font-weight:620;cursor:pointer;color:#a7d8e4}
 .grid,.task-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 9px}
 .task-grid{gap:0 9px}
 .task-grid .task-type{
  margin:0;padding:5px 3px;min-height:28px;border-bottom:1px solid #253d48;font-size:11px
 }
 .task-grid .task-type:hover{color:var(--accent)}
 .task-grid .task-type input{flex:none;margin:0}
 .task-grid .task-type span{min-width:0}
 .equipment-info>small{display:block;margin:4px 0}
 .equipment-stats{width:100%;border-collapse:collapse;table-layout:fixed;font-size:11px;margin:6px 0}
 .equipment-stats th,.equipment-stats td{
  padding:6px 5px;border-bottom:1px solid var(--rule);overflow-wrap:anywhere;text-align:right;font-variant-numeric:tabular-nums
 }
 .equipment-stats th:first-child,.equipment-stats td:first-child{width:44%;text-align:left}
 .equipment-stats thead th{font-weight:600;color:#a5c7d1}
 .equipment-stats tbody tr:last-child td{border-bottom:0}
 .equipment-state{font-size:11px;color:var(--muted)}
 .equipment-state.installed{color:#a9dfc5}
 .hardware-comparison :is(th,td):last-child{color:#b5e8f1}
 .choice-trigger{
  display:flex;justify-content:space-between;align-items:center;gap:7px;min-width:0;width:100%;min-height:32px;
  padding:6px 9px;text-align:start;white-space:normal;overflow-wrap:anywhere
 }
 .choice-trigger[aria-expanded=true]{background:var(--hover);border-color:#73bac9}
 .choice-list{max-height:min(250px,38vh);overflow-y:auto;border:1px solid var(--rule);border-radius:11px;background:#0d1f29;padding:3px}
 .choice-option{display:block;width:100%;text-align:start;white-space:normal;overflow-wrap:anywhere;min-height:29px;padding:5px 8px;border:0;background:transparent}
 .choice-option[aria-pressed=true]{background:#254653;color:#d2f2f4}
 .choice-option:focus-visible,.choice-trigger:focus-visible{outline-offset:-2px}
 .type-filter{display:flex;gap:4px;margin:5px 0}
 .type-filter:empty{display:none}

 .c3-context{display:grid;gap:2px;margin:0 0 9px;padding:3px 4px 8px;border-bottom:1px solid var(--rule)}
 .c3-context p,.c3-context pre{margin:0}
 #identity{color:var(--ink);font-weight:650}
 #threeState,#queue{color:var(--muted);font:inherit;font-size:11px}
 #queue[data-tone=wait]{color:#f1ce94}
 #notice:not(:empty){padding:7px 9px;margin:0 0 8px;border-inline-start:2px solid #b5874d;border-radius:0 8px 8px 0;background:#2a231a;color:#f1ce94}
 .job-card{
  --task-accent:#8fd8e5;--task-edge:#416476;--task-shadow:#253d52;
  padding:10px 11px;margin:0 0 10px;border:1px solid var(--task-edge);border-inline-start:3px solid var(--task-accent);
  border-radius:5px 13px 13px 5px;
  background:radial-gradient(ellipse at 100% 0%,var(--task-shadow) 0%,transparent 74%),#111f2c;
 }
 .job-card[data-phase=active]{--task-accent:#83e1d0;--task-edge:#406e70;--task-shadow:#1d4a4e}
 .job-card[data-phase=review]{--task-accent:#e2b77a;--task-edge:#69543f;--task-shadow:#44352d}
 .job-card h2{
  display:flex;align-items:center;gap:6px;font-size:15px;font-weight:690;letter-spacing:-.016em;
  margin:0;color:#f0f8fc;
 }
 .job-card h2::before{
  content:'';flex:0 0 14px;height:12px;border:1px solid var(--task-accent);border-radius:3px;
  background:linear-gradient(var(--task-accent),var(--task-accent)) center 35%/6px 1px no-repeat,
   linear-gradient(var(--task-accent),var(--task-accent)) center 65%/6px 1px no-repeat;
 }
 #jobProgress{margin:3px 0 8px;color:#c0d5df;font-size:12px;font-variant-numeric:tabular-nums}
 #jobTiming{margin:0 0 8px;color:#a7bfcc;font-size:12px;line-height:1.5;font-variant-numeric:tabular-nums}
 #jobTiming>span:not([hidden]){display:block}
 #jobBar{display:block;width:100%;height:5px;margin:0 0 8px;border:0;border-radius:8px;overflow:hidden;background:#2b4657;appearance:none}
 #jobBar::-webkit-progress-bar{background:#2b4657}
 #jobBar::-webkit-progress-value{background:var(--task-accent);border-radius:8px}
 #jobBar::-moz-progress-bar{background:var(--task-accent);border-radius:8px}
 .job-actions{display:flex;justify-content:flex-end;gap:7px}
 .job-actions button{min-height:32px;border-radius:7px}
 .job-actions .primary{
  width:100%;background:linear-gradient(155deg,#a3e4ec,#74becf);
  color:#081e2b;font-weight:740;border-color:transparent;padding:6px 10px;
 }
 .job-actions .primary:disabled{opacity:1;color:#b3cbd6;background:#264351;border-color:#385763}
 #runJobs:not(:disabled):hover{background:#b2edf2}
 #stopJobs{padding-inline:12px;background:#10303e;border-color:#628390;color:#dcf1f4}
 #runJobsReason{display:block;margin:5px 0 0;line-height:1.4}
 #runJobsReason:empty,#notice:empty{display:none}
 #autoMarketState{color:var(--muted);font-size:11px;margin:3px 0 0}
 .job-schedule{margin:9px 0 7px;padding:8px 0 4px;border-top:1px solid var(--rule)}
 .job-schedule .check{margin:0;color:var(--ink);font-weight:590}
 #marketHeading{margin:12px 0 5px;font-size:12px;color:var(--ink);font-weight:670}
 .market-times{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;font-size:11px;font-variant-numeric:tabular-nums}
 .market-entry{
  --faction-accent:#94d3e3;
  min-width:0;display:grid;align-content:start;gap:4px;padding:6px 7px;
  border:1px solid #2d4959;border-radius:8px;background:#11212d;
 }
 .market-entry:nth-child(2){--faction-accent:#c6afe8}
 .market-entry:nth-child(3){--faction-accent:#eca992}
 .market-entry:nth-child(4){--faction-accent:#9fbee9}
 .market-label,.market-reputation{display:flex;align-items:baseline;flex-wrap:wrap;gap:1px 6px}
 .market-label{align-items:center}
 .market-icon{width:20px;height:20px;object-fit:contain;flex:none}
 .market-label strong{color:var(--faction-accent);font:700 11px ui-monospace,Consolas,monospace}
 .market-flag{color:#e5c595;font-size:10px}
 .market-flag[data-max]{color:#a7d8c4}
 .market-reputation{color:#d5e5ec}
 .market-level,.market-xp{max-width:100%}
 .market-progress{display:block;width:100%;height:3px;border:0;border-radius:9px;overflow:hidden;background:#2a4050;appearance:none}
 .market-progress::-webkit-progress-bar{background:#2a4050}
 .market-progress::-webkit-progress-value{background:var(--faction-accent)}
 .market-progress::-moz-progress-bar{background:var(--faction-accent)}
 .market-reset{color:var(--muted);font-size:10px}
 .task-disclosure,.ops-section{margin:0;padding:0;border-top:1px solid var(--rule)}
 .task-disclosure>summary,.ops-section>summary{
  display:flex;align-items:center;gap:8px;list-style:none;min-height:34px;padding:6px 4px;
  color:var(--ink);border-radius:7px;transition:background-color var(--feedback),color var(--feedback);
 }
 .task-disclosure>summary::-webkit-details-marker,.ops-section>summary::-webkit-details-marker{display:none}
 .task-disclosure>summary::after,.ops-section>summary::after{
  content:'';flex:none;margin-inline-start:auto;width:6px;height:6px;margin-inline-end:3px;
  border:solid #81b8c7;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg);transition:transform var(--feedback);
 }
 .task-disclosure[open]>summary::after,.ops-section[open]>summary::after{transform:rotate(45deg)}
 .task-disclosure>summary:hover,.ops-section>summary:hover{background:#172d38}
 .task-disclosure>div{padding:2px 4px 6px}
 #jobResults{max-height:min(260px,44vh);overflow:auto;scrollbar-width:thin;scrollbar-color:#456673 transparent}
 #jobResults:focus-visible{outline:2px solid var(--focus);outline-offset:-2px;border-radius:6px}
 #jobResults p{
  position:relative;margin:0;padding:5px 0 5px 13px;border-bottom:1px solid #223b46;color:#c4dce4;
  --result-color:#607c89
 }
 #jobResults p::before{
  content:'';position:absolute;inset-block-start:.9em;inset-inline-start:1px;
  width:5px;height:5px;background:var(--result-color);border-radius:50%;
 }
 #jobResults p[data-result=running]{--result-color:#86d9e4}
 #jobResults p[data-result=done]{--result-color:#8cd1ad}
 #jobResults p[data-result=failed]{--result-color:#f08a87}
 #jobResults p:is([data-result=unconfirmed],[data-result=start-unconfirmed],[data-result=unknown]){--result-color:#dfb57c}
 #jobResults p:last-child{border:0}
 @media (max-height:380px){
  :host([data-view=tasks]) #panel:not([hidden]){display:flex;flex-direction:column}
  :host([data-view=tasks]) #jobsArea:not([hidden]){display:contents}
  :host([data-view=tasks]) #jobCard{order:-1}
  :host([data-view=tasks]) #notice{order:-2}
 }
 @container (max-width:255px){
  .market-times{grid-template-columns:1fr}
 }
 @container (max-width:300px){.grid,.task-grid{grid-template-columns:1fr}}

 .ops-refresh{
  min-width:0;margin:0 0 9px;padding:8px;
  background:linear-gradient(155deg,#162f3a,#101f2a 68%);
  border:1px solid #2b4956;border-radius:11px;
 }
 .ops-refresh h2{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--ink);margin:0 0 7px}
 .ops-refresh h2::after{content:'';flex:1;height:1px;background:linear-gradient(90deg,#486976,transparent)}
 .operation-actions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-rows:1fr;gap:4px}
 .operation-actions button{
  display:grid;grid-template-columns:12px minmax(0,1fr);align-items:center;gap:5px;min-width:0;min-height:35px;
  padding:5px 6px;border:1px solid #284653;border-radius:7px;background:#142a35;color:#cfe5eb;
  font-size:11px;line-height:1.3;text-align:start;overflow-wrap:anywhere
 }
 .operation-actions button:not(:disabled):hover{background:#1e3a48;border-color:#5d8999}
 .operation-actions button:focus-visible{outline-offset:-2px}
 .operation-actions button::before{
  content:'';height:10px;width:10px;justify-self:center;color:#95cbd9;
  border:1px solid currentColor;border-radius:2px
 }
 .operation-actions #state::before{
  border-radius:50%;background:radial-gradient(circle,currentColor 0 1.5px,transparent 2px)
 }
 .operation-actions [data-refresh=markets]::before{
  background:linear-gradient(90deg,transparent 41%,currentColor 42% 57%,transparent 58%),
   linear-gradient(0deg,transparent 41%,currentColor 42% 57%,transparent 58%)
 }
 .operation-actions [data-refresh=loadout]::before{box-shadow:inset 0 0 0 2px #142a35,inset 0 0 0 3px currentColor}
 .operation-actions [data-refresh=expeditions]::before{height:8px;width:8px;transform:rotate(45deg);border-radius:1px}
 .operation-actions [data-refresh=drone]::before{height:7px;border-inline-width:2px;transform:skewX(-12deg)}
 .operation-actions [data-refresh=daily]::before{
  background:linear-gradient(currentColor,currentColor) left 1px top 2px / 6px 1px no-repeat
 }
 #autoRead{color:var(--muted);margin:6px 0 0}
 #autoRead:empty{display:none}
 #operationsArea .ops-section{
  --ops-edge:#8ac5d4;
  margin:0 0 6px;
  background:linear-gradient(150deg,#172c38,#101f29 76%);
  border:1px solid #29434f;border-radius:10px;
 }
 #operationsArea #mercSection{--ops-edge:#ddbf8e}
 #operationsArea #droneSection{--ops-edge:#a4cadf}
 #operationsArea #cacheSection{--ops-edge:#91a6bd}
 #operationsArea .ops-section>summary{
  min-height:35px;padding:5px 8px;gap:6px;border-radius:9px;
 }
 #operationsArea .ops-section>summary::before{
  content:'';flex:0 0 11px;height:11px;color:var(--ops-edge);
  border:1px solid currentColor;border-radius:3px;
  background:radial-gradient(circle,currentColor 0 1.5px,transparent 2px)
 }
 #operationsArea #mercSection>summary::before{width:8px;flex-basis:8px;height:8px;margin-inline:1.5px;transform:rotate(45deg);border-radius:1px}
 #operationsArea #droneSection>summary::before{height:7px;transform:skewX(-12deg);border-inline-width:2px}
 #operationsArea #cacheSection>summary::before{
  background:repeating-linear-gradient(to bottom,transparent 0 2px,currentColor 2px 3px,transparent 3px 5px)
 }
 #operationsArea .ops-section[open]>summary{
  border-radius:9px 9px 0 0;border-bottom:1px solid #335161;background:#1a3340;
 }
 #operationsArea .ops-section>summary:focus-visible{outline-offset:-2px}
 .ops-section-body{min-width:0;padding:7px 8px 8px}
 .ops-summary-name{flex:1 1 auto;min-width:0;font-weight:665}
 .ops-saved,.equipment-badge{
  border-radius:999px;background:#263845;color:#b9cdd6;padding:2px 7px;font-size:10px;font-weight:650;line-height:1.35;
 }
 .ops-saved{flex:0 1 auto;max-width:56%;min-width:0;text-align:center}
 .ops-saved[data-tone=enabled],.equipment-badge{color:#ace0c6;background:#1b3b38}
 .ops-saved[data-tone=paused]{color:#f3d19c;background:#392e24}
 .ops-fields{min-width:0;padding:8px 0;border-top:1px solid var(--rule)}
 .ops-fields h3{margin:0 0 3px;color:#c1dee6;font-size:11px;font-weight:680}
 .ops-fields .grid{gap:1px 8px;grid-template-columns:repeat(2,minmax(0,1fr))}
 .ops-fields .grid>.check{min-width:0;margin:2px 0;min-height:25px;align-items:flex-start;line-height:1.35}
 .ops-fields input[type=checkbox]{flex:none}
 .ops-fields label:not(.check){min-width:0;color:#bdd0d8}
 .ops-fields .choice{display:grid;grid-template-columns:minmax(55px,30%) minmax(0,1fr);align-items:center;gap:4px 7px;margin-top:6px}
 .ops-fields .choice label{margin:0;color:var(--muted)}
 .ops-fields .choice-list{grid-column:2}
 .ops-fields.ops-budget .grid{align-items:end}
 .ops-budget label:not(.check){font-size:11px;line-height:1.4}
 .ops-budget small{display:block}
 .ops-budget small:empty{display:none}
 .ops-budget input[type=number]{min-height:32px;margin-top:4px;color:var(--ink);font-variant-numeric:tabular-nums}
 .ops-budget input[type=number]:focus-visible{outline-offset:-2px}
 .ops-main-switch{
  padding:7px 8px;margin:0 0 5px;font-weight:665;color:var(--ink);
  border-inline-start:2px solid var(--ops-edge,var(--accent));border-radius:0 6px 6px 0;background:#172f3a
 }
 :is(.ops-main-switch,.job-schedule .check,.ops-background .check) input[type=checkbox]{
  appearance:none;display:inline-flex;align-items:center;flex:none;width:27px;height:16px;margin:0;padding:2px;
  border:1px solid #6a8592;border-radius:20px;background:#1c343f;cursor:pointer;
  transition:background-color var(--feedback),border-color var(--feedback)
 }
 :is(.ops-main-switch,.job-schedule .check,.ops-background .check) input[type=checkbox]::before{
  content:'';width:10px;height:10px;border-radius:50%;background:#a9bbc3;transform:translateX(0);transition:transform var(--feedback)
 }
 :is(.ops-main-switch,.job-schedule .check,.ops-background .check) input[type=checkbox]:checked:not(:indeterminate){
  border-color:#8dd3db;background:#8dd3db
 }
 :is(.ops-main-switch,.job-schedule .check,.ops-background .check) input[type=checkbox]:checked:not(:indeterminate)::before{
  background:#173740;transform:translateX(11px)
 }
 :is(.ops-main-switch,.job-schedule .check,.ops-background .check) input[type=checkbox]:indeterminate::before{
  height:2px;transform:translateX(5px);background:#b4c9d0
 }
 :is(.ops-main-switch,.job-schedule .check,.ops-background .check) input[type=checkbox]:disabled{cursor:default}
 .ops-availability{margin:0 0 7px;color:var(--muted);font-size:11px}
 .ops-form-footer{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:5px 8px;padding-top:8px;border-top:1px solid var(--rule)}
 .ops-form-footer button,.equipment-actions button{
  min-width:0;min-height:31px;padding-inline:12px;border-radius:999px;background:#234653;border-color:#477281;color:#e4f5f7
 }
 .ops-form-footer:has(.ops-draft:not(:empty)) button:not(:disabled){background:#91dce6;border-color:transparent;color:#0b2430;font-weight:650}
 .ops-form-footer:has(.ops-draft:not(:empty)) button:not(:disabled):hover{background:#b2edf2}
 .ops-draft{min-width:0;flex:1 1 auto;margin:0;color:#f1ca89;line-height:1.35}
 .ops-draft:empty,.ops-background p:empty{display:none}
 .ops-background{
  margin:8px 0;padding:6px 7px 7px;
  border-block:1px solid #263f4c;background:linear-gradient(90deg,#122632,transparent);
 }
 .ops-background label{margin:0 0 3px}
 .ops-background small,.ops-background p{margin-block:4px 0}
 .ops-background p:not(:empty){color:#b4d4dd}
 .reward-sale-price{min-width:0;margin:7px 0 0;padding:6px 8px;border:1px solid var(--rule);border-radius:6px}
 .reward-sale-price-values{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 8px;margin:5px 0}
 .reward-sale-price-values[hidden]{display:none}
 .reward-sale-price-values label{display:grid;min-width:0;gap:3px}
 .reward-sale-price-values input{box-sizing:border-box;min-width:0;width:100%;padding:4px 6px;border:1px solid var(--rule);border-radius:4px;background:var(--input);color:var(--ink);font:inherit}
 .reward-sale-tiers{min-width:0;margin:8px 0 0;padding:6px 8px 4px;border:1px solid var(--rule);border-radius:6px}
 .reward-sale-tiers .checks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px 8px}
 .reward-sale-tiers label{min-width:0;display:flex;align-items:flex-start;gap:6px;overflow-wrap:anywhere}
 .reward-sale-tiers input{flex:none;margin:2px 0 0;accent-color:var(--accent)}
 .reward-keep-fields{padding:1px 5px 4px}
 .reward-keep-fields label,.reward-keep-fields small{display:block}
 .reward-keep-fields textarea{
  display:block;box-sizing:border-box;inline-size:100%;min-block-size:4.8em;resize:vertical;
  margin-block:6px;padding:6px 8px;border:1px solid #395763;border-radius:8px;
  color:var(--ink);background:var(--input);font:inherit;line-height:1.45
 }
 .reward-keep-fields textarea:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
 .loadout>summary{font-size:13px}
 #loadoutAt{display:block;margin:0 0 7px;color:var(--muted);font-variant-numeric:tabular-nums}
 .equipment-section{padding:7px 0;border-top:1px solid var(--rule)}
 .equipment-section:first-of-type{border-top:0;padding-top:1px}
 .equipment-section .type-filter{
  display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,46px),1fr));gap:3px;
  padding:3px;background:#0c202a;border:1px solid #29424e;border-radius:8px
 }
 .equipment-section .type-filter:empty{display:none}
 .equipment-section .type-filter button{
  min-width:0;min-height:26px;margin:0;padding:3px 2px;border:1px solid transparent;
  border-radius:5px;background:transparent;color:#b1c8d2;line-height:1.25;overflow-wrap:anywhere
 }
 .equipment-section .type-filter button[aria-pressed=true]{background:#224451;color:#e3f8fa;border-color:#4c7f8e;font-weight:650}
 #operation:not(:empty){margin:7px 0;padding:5px 7px;background:#142b35;border-inline-start:2px solid var(--accent);border-radius:0 7px 7px 0;color:#bddbe3}
 .equipment-section h3{color:#c5e9ef;font-size:12px;margin:0 0 5px}
 .equipment-list{display:grid;align-content:start;gap:3px;max-height:min(281px,39vh);overflow:auto;scrollbar-width:thin;scrollbar-gutter:stable}
 .equipment-card{
  display:grid;grid-template-columns:32px minmax(0,1fr) auto;align-items:start;gap:8px;width:100%;min-height:47px;
  padding:6px 7px;text-align:left;background:#142a34;border:1px solid #233d49;border-radius:8px;scroll-margin-block:3px
 }
 .equipment-card[aria-pressed=true],.equipment-card[aria-pressed=true]:not(:disabled):hover{
  background:linear-gradient(110deg,#204551,#18333e 72%);border-color:#598f9d;box-shadow:inset 2px 0 #a4dbe3
 }
 .equipment-card:focus-visible,.type-filter button:focus-visible{outline-offset:-2px}
 .equipment-icon{display:grid;place-items:center;width:100%;aspect-ratio:1;background:#0c1f29;border-radius:6px;color:#a1ceda;overflow:hidden}
 .equipment-icon>img,.equipment-icon>svg{grid-area:1/1;pointer-events:none}
 .equipment-icon>img{width:100%;height:100%;object-fit:contain}
 .equipment-icon>svg{width:72%;height:72%}
 .equipment-name{display:block;font-weight:650;color:var(--ink)}
 .equipment-metrics{display:flex;flex-wrap:wrap;gap:2px 8px;margin-top:2px;color:#aac7d1;font-size:11px;font-variant-numeric:tabular-nums}
 .equipment-metrics span{max-width:100%}
 .equipment-badge{align-self:start;max-width:100%}
 .equipment-empty{padding:4px 0;color:var(--muted);margin:4px 0}
 .equipment-actions{display:flex;justify-content:flex-end;gap:6px;margin:6px 0 0}
 .equipment-actions #unequipSoftware{background:#162a34;border-color:#49606c}
 .equipment-info{margin:0;min-width:0}
 .equipment-info:empty,#operation:empty{display:none}
 .ops-subsection{margin:6px 0 0;padding:0;border-top:1px solid #263f4a}
 .ops-subsection>summary{
  display:flex;justify-content:space-between;align-items:center;gap:7px;min-height:30px;padding:4px 5px;
  border-radius:7px;color:#bbdce5;list-style:none;transition:background-color var(--feedback)
 }
 .ops-subsection>summary::-webkit-details-marker{display:none}
 .ops-subsection>summary::after,.choice-trigger::after{
  content:'';flex:none;width:6px;height:6px;margin-inline:2px;border:solid #81b8c7;
  border-width:0 1.5px 1.5px 0;transform:rotate(-45deg);transition:transform var(--feedback)
 }
 .ops-subsection[open]>summary::after,.choice-trigger[aria-expanded=true]::after{transform:rotate(45deg)}
 .ops-subsection>summary:focus-visible{outline-offset:-2px}
 @media (hover:hover){.ops-subsection>summary:hover{background:#172d38}}
 .preset-panel{display:grid;gap:6px;padding:3px 5px 9px}
 .kit-finder{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;padding:4px 7px 10px;line-height:1.5;overflow-wrap:anywhere}
 .kit-tabs,.kit-actions,.kit-roles,.kit-variants{display:flex;flex-wrap:wrap;gap:5px}
 .kit-finder button{height:auto;min-height:30px;white-space:normal;overflow-wrap:anywhere;text-align:center;line-height:1.4;padding:5px 8px}
 .kit-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
 .kit-tabs:lang(zh){grid-template-columns:1fr 1fr 1.9fr 1.55fr}
 @container (max-width:270px){.kit-tabs:lang(zh){grid-template-columns:repeat(2,minmax(0,1fr))}}
 .kit-tabs button{width:auto;min-width:0;border-radius:14px;background:#102734;color:#b6d2db;padding-inline:4px}
 .kit-tabs button:hover,.kit-roles button:hover,.kit-variants button:hover{background:#244653}
 .kit-actions button,.kit-roles button,.kit-variants button{width:auto;background:#193743;color:#d0ecf1;border:1px solid #345969}
 .kit-actions button:first-child{color:#082029;background:#89d7e3}
 .kit-finder p{margin:0}
 .kit-finder .kit-target{display:grid;gap:6px;grid-template-columns:minmax(0,1fr);padding:0;border:0}
 .kit-prompt,.kit-variants small{color:#b5d2d9}
 .kit-roles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
 .kit-finder[data-purpose=files] .kit-roles{grid-template-columns:repeat(3,minmax(0,1fr))}
 .kit-roles button,.kit-variants button{min-width:0;padding:4px 5px;font-size:inherit}
 .kit-variants:empty{display:none}
 .kit-variants small{flex-basis:100%}
 .kit-variants button{flex:1 1 42%}
 .kit-overview{display:grid;gap:3px;grid-template-columns:minmax(0,1fr);padding:8px 10px;border-radius:8px;background:#102b36;color:#d6e8ec}
 .kit-overview strong{color:#a4edf0}
 .kit-overview small{color:#b4cfd6;font-size:inherit}
 .kit-finder button[aria-pressed="true"]{color:#061a22;background:#97e4e6;border-color:#97e4e6}
 .kit-actions button{flex:1 1 29%;min-width:0}
 .kit-price{font-weight:650;color:#b4ece4}
 .kit-row{display:grid;align-items:center;grid-template-columns:minmax(0,1fr) minmax(58px,32%);gap:6px;border-bottom:1px solid #284354;padding:6px 0}
 .kit-row small{display:block;color:#a5c4cc}
 .kit-row>span{text-align:right;color:#f5c989}
 .kit-row[data-state=owned]>span{color:#95dfbf}
 .kit-row button{color:#b2f5ff;border-color:#58a5b9;background:#123948}
 .kit-row>.preset-status{grid-column:1/-1;color:#c2ecf2;background:#10323e;border-left:2px solid #75ced8;border-radius:4px;padding:5px 8px;scroll-margin-block:8px;line-height:1.55}
 .kit-finder p:empty,.kit-finder ul:empty,.kit-finder small:empty{display:none}
 .kit-finder>.preset-status{white-space:pre-line}
 .kit-finder>small,.kit-row small{font-size:12px;line-height:1.55}
 .preset-save{display:flex;align-items:stretch;flex-wrap:wrap;gap:5px}
 .preset-save label{margin:0;flex:1 1 134px}
 .preset-save input{display:block;min-width:0;width:100%;padding:6px 8px;margin-top:3px;border:1px solid #395763;background:var(--input);border-radius:8px}
 .preset-save button{align-self:flex-end}
 .preset-options{max-height:min(150px,28vh)}
 .preset-options:empty,.preset-steps:empty,.preset-status:empty{display:none}
 .preset-status,.preset-steps{margin:0;color:var(--muted)}
 .preset-steps{
  max-height:min(175px,32vh);overflow:auto;scrollbar-width:thin;list-style:none;
  padding:0 6px;border-inline-start:1px solid #4a7383;background:#102630;border-radius:0 6px 6px 0
 }
 .preset-steps li{display:grid;grid-template-columns:minmax(67px,37%) minmax(0,1fr);align-items:start;gap:7px;padding:4px 0;border-bottom:1px solid var(--rule)}
 .preset-steps li:last-child{border-bottom:0}
 .preset-steps .action-label{color:#abdce6}
 .preset-actions{display:flex;flex-wrap:wrap;gap:5px;justify-content:flex-end}
 .preset-actions #presetDelete{color:#edb29f}
 .preset-actions #presetApply{font-weight:650;background:#1f4450}
 .preset-suggestion{display:grid;gap:5px;padding-block:5px}
 .preset-plan-options{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:8px;align-items:end}
 .preset-plan-options label{display:grid;gap:4px;min-width:0;font-size:13px;line-height:1.4;color:var(--muted)}
 .preset-plan-options .plan-buttons{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px}
 .preset-plan-options button{white-space:normal;overflow-wrap:anywhere;line-height:1.35;padding:5px 4px;min-height:32px}
 .preset-plan-options input{min-width:0;width:100%;box-sizing:border-box;min-height:32px}
 .preset-suggestion .choice-option{overflow-wrap:anywhere;text-align:start;white-space:normal}
 .preset-suggestion .choice-option span+span{margin-inline-start:5px;color:var(--muted)}
 .preset-suggestion-output{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:baseline;overflow-wrap:anywhere}
 .equipment-info summary{font-size:11px}
 .equipment-info .equipment-stats,.resource-rows{margin-top:2px}
 .resource-rows{padding:1px 5px;border-block:1px solid #213b48}
 .ops-records h3{margin:6px 0 3px;color:#b6d5df;font-size:11px;font-weight:650}
 .ops-records pre{
  margin:0 0 7px;padding:2px 7px;border-inline-start:1px solid #345360;color:#acc5d0;
  font:11px/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums
 }
 .ops-records pre:empty{display:none}
 .ops-records #logs{background:#0d1e28;border-radius:0 8px 8px 0;padding-block:5px}
 @container (max-width:240px){
  .ops-fields .choice{grid-template-columns:minmax(0,1fr)}
  .ops-fields .choice-list{grid-column:1}
 }
 @media (prefers-reduced-motion:reduce){:host{--feedback:0ms}}
 .resource-row{display:grid;grid-template-columns:minmax(78px,28%) minmax(30px,1fr) clamp(91px,43%,125px);gap:6px;padding:5px 1px;align-items:center;font-size:11px;line-height:1.32}
 .resource-row+.resource-row{border-top:1px solid #213b48}
 .resource-label{color:#b7d1da}
 .resource-value{grid-column:3;grid-row:1;text-align:right;color:#e0f3f7;font:500 11px/1.3 ui-monospace,Consolas,monospace;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
 .resource-value small{display:block;margin-top:2px;font:inherit;color:#a3c2cd}
 .resource-track{--step:calc(100% / 24);--cell:calc(var(--step) - min(1.5px,var(--step) * .35));--mark:#8ee8f4;--range:#3c8298;position:relative;height:10px;grid-column:2;grid-row:1;background:#2a5060;overflow:hidden;mask:repeating-linear-gradient(90deg,#000 0 var(--cell),transparent var(--cell) var(--step))}
 .resource-track[data-level=high]{--mark:#f3cb88;--range:#8c6e43}
 .resource-track[data-level=full]{--mark:#ff7c80;--range:#9e4c57}
 .resource-track>span{position:absolute;inset-block:0;inset-inline-start:0;background:var(--mark)}
 .resource-track .resource-range{background:var(--range)}
 .resource-track[data-level=unknown]{height:1px;background:#436570}
 @container (max-width:280px){.resource-track{--step:calc(100% / 16)}.resource-row{grid-template-columns:minmax(0,1fr) auto;gap:3px 6px}.resource-track{grid-column:1/-1;grid-row:2}.resource-value{grid-column:2;max-width:100%}.operation-actions{grid-template-columns:repeat(2,minmax(0,1fr))}}
 @container (max-width:285px){
  .equipment-card{grid-template-columns:27px minmax(0,1fr);gap:4px 7px}
  .equipment-badge{grid-column:2;justify-self:start}
  .ops-fields .grid{grid-template-columns:1fr}
  .ops-summary-name{flex-basis:38%}
 }
 @media (max-height:380px){
  .ops-refresh{padding:6px;margin-bottom:7px}
  .operation-actions button{min-height:32px}
  #operationsArea .ops-section>summary{min-height:32px}
 }
 :host(:lang(zh)){
  color:#e8f2f5;font-size:14px;line-height:1.55;--muted:#b5cbd4;
 }
 :host(:lang(zh)) .job-card h2{font-size:17px;letter-spacing:normal}
 :host(:lang(zh)) :is(#threeState,#queue,#jobProgress,#marketHeading,.ops-refresh h2,.ops-fields h3,.equipment-section h3,.ops-records h3,.loadout>summary){font-size:13px}
 :host(:lang(zh)) :is(small,pre,#autoMarketState,.task-grid .task-type,.market-times,.market-flag,.market-reset,.operation-actions button,.ops-saved,.equipment-badge,.ops-budget label:not(.check),.ops-availability,.equipment-stats,.equipment-state,.equipment-metrics,.equipment-info summary,.resource-row,.resource-value){font-size:12px}
 :host(:lang(zh)) :is(pre,#queue,.ops-records pre){font-family:var(--c3-ui-font,system-ui,sans-serif);line-height:1.55}
 :host(:lang(zh)) #queue{font-variant-numeric:tabular-nums}
 :host(:lang(zh)) .market-label strong{font-size:12px}
 :host(:lang(zh)) .equipment-actions{flex-wrap:wrap}


 .c3-context{padding:4px 2px 10px;display:grid;gap:3px}
 #panel .c3-context > *{margin:0;line-height:1.5}
 #panel #identity{font-size:13px;letter-spacing:.01em;color:#ecf8fb}
 #panel #threeState{color:#adc4cf}
 #panel .job-card{padding:12px;border-radius:5px 15px 15px 5px}
 .job-card[data-phase=active] #jobProgress{color:#def9f6}
 #jobTiming:not([hidden]){display:flex;flex-wrap:wrap;gap:4px 10px}
 #jobTiming span{font-size:12px;line-height:1.55}
 #jobCurrentTime{color:#abebde}
 #jobBar{height:6px;margin:7px 0 11px}
 #panel .job-actions button{min-height:36px;font-weight:620}
 #resultFilters{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin:1px 0 7px}
 #resultFilters button{border-radius:16px;padding:4px 10px;background:transparent;min-height:29px;font:550 12px/1.4 system-ui,sans-serif;font-variant-numeric:tabular-nums;color:#bad0dc}
 #resultFilters [data-show=review]{color:#f0be91}
 #resultFilters button[aria-pressed=true]{color:#d7f6fa;border-color:#508b96;background:#1b3b48}
 #jobResults{scrollbar-gutter:stable;overscroll-behavior:contain}
 #jobResults p{padding:7px 7px 7px 18px;line-height:1.5;font:13px/1.5 system-ui,sans-serif}
 #jobResults p::before{top:14px;left:5px;width:6px;height:6px}
 #jobResults p[data-result=running]{border-radius:7px;background:#143440;color:#ccf6fa;font-weight:600}
 #jobResults p[data-result=running]::before{box-shadow:0 0 0 3px #83e1d028}
 #jobResults p[data-result=failed]{color:#ffc5be}
 #jobResults p[data-result=pending]{color:#9fb7c4}
 #jobResults p:is([data-result=skipped],[data-result=bugged]){--result-color:#c9aa74}
 #panel .market-entry{padding:9px;gap:6px;border-radius:11px;background:linear-gradient(125deg,color-mix(in srgb,var(--faction-accent) 8%,#0c1c26),#0e1e29)}
 #panel .market-label{gap:6px}
 #panel .market-label strong{font:700 13px/1.4 system-ui,sans-serif}
 .market-progress{height:4px}
 #panel .market-reputation{font-size:12px;gap:2px 6px}
 #panel .market-reset{font-size:12px;line-height:1.4}
 .market-level,.market-xp{font-variant-numeric:tabular-nums}
 #panel .ops-section>summary{min-height:42px}
 .operation-actions button{border-radius:9px;min-height:39px}
 .ops-fields .check,.task-grid .task-type{min-height:32px}
 #panel :is(.equipment-card,.ops-section>summary,.market-entry){transition:border-color var(--feedback),background-color var(--feedback)}
 @container (max-width:345px){.operation-actions{grid-template-columns:repeat(2,minmax(0,1fr))}}
 @container (max-width:300px){.market-times{grid-template-columns:1fr}}
 @media (prefers-reduced-motion:no-preference){
  #jobBar::-webkit-progress-value{transition:width .22s ease}
  #jobResults p[data-result=running]::before{animation:signal 1.5s ease-out 2}
  @keyframes signal{50%{box-shadow:0 0 0 5px #83e1d005}}
 }
 /* Shared operations controls. Use native disclosure state without rebuilding form fields. */
 #operationsArea{--section-pad:11px;container-type:inline-size}
 #operationsArea .ops-refresh{padding:4px 0 10px;background:none;border:0;margin-bottom:3px}
 #operationsArea .ops-refresh h2{margin-bottom:8px;color:var(--muted);font-weight:600}
 #operationsArea .operation-actions{gap:6px}
 #operationsArea .operation-actions button{justify-content:center;display:flex;min-height:36px;gap:7px;font-size:13px}
 #operationsArea .operation-actions button:before{flex:none}
 #operationsArea :is(.daily-status,#autoRead){margin:6px 0 0;color:var(--muted);font-size:12px}
 #operationsArea :is(.daily-status,#autoRead,.ops-availability):empty{display:none}
 #operationsArea .ops-section{margin-bottom:7px;border-radius:11px;background:#10242e}
 #operationsArea .ops-section>summary{min-height:43px;padding:9px var(--section-pad);gap:9px;font-size:14px}
 #operationsArea .ops-section-body{padding:9px var(--section-pad) 10px}
 #operationsArea #storageSection{--ops-edge:#9ad6bd}
 #operationsArea #storageSection>summary::before{height:9px;background:linear-gradient(to bottom,transparent 2px,currentColor 2px 3px,transparent 3px)}
 #operationsArea .ops-saved{font:600 12px/1.5 var(--c3-ui-font,system-ui,sans-serif);padding:2px 9px}
 #operationsArea .ops-saved[data-dirty=true]{background:#403125;color:#ffda9b}
 #operationsArea .ops-fields h3{font-size:12px;margin-block:0 6px}
 #operationsArea .ops-fields .grid{gap:4px 10px}
 #operationsArea .ops-fields .grid>.check{align-items:center;margin-block:0;padding-block:4px}
 #operationsArea .ops-fields small{line-height:1.55;color:var(--muted)}
 #operationsArea .settings-group{padding-block:0}
 #operationsArea .settings-group[open]{padding-bottom:10px}
 #operationsArea .settings-group>summary{
  display:flex;align-items:center;justify-content:space-between;gap:9px;cursor:pointer;list-style:none;
  min-height:38px;font-size:13px;color:#c1dee6;font-weight:620;outline-offset:-1px
 }
 #operationsArea .settings-group>summary::-webkit-details-marker{display:none}
 #operationsArea .settings-group>summary::after{
  content:"";flex:none;width:6px;height:6px;margin-right:4px;
  border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(-45deg);transition:transform var(--feedback)
 }
 #operationsArea .settings-group[open]>summary::after{transform:rotate(45deg)}
 #operationsArea .settings-group>summary:hover{color:var(--accent)}
 #operationsArea .ops-form-footer{padding-block:9px 2px;background:#10242e}
 #operationsArea .ops-form-footer:has(.ops-draft:not(:empty)){position:sticky;bottom:0;z-index:1}
 #operationsArea .ops-form-footer button{min-height:34px;border-radius:9px}
 #operationsArea #storageSection .ops-background{margin:0;border:0;background:none}
 #operationsArea .page-recovery{padding:9px var(--section-pad);border:0;background:none}
 #operationsArea .page-recovery small{display:block;line-height:1.55}
 #operationsArea .ops-mail-note{padding:7px 10px;background:#372b20;color:#ffdb9e;border-radius:7px}
 #operationsArea #cacheSection:not([open]){background:none;border-color:transparent;border-top:1px solid var(--rule);border-radius:0}
 #operationsArea #cacheSection>summary{color:var(--muted);font-size:13px}
 #operationsArea :is(input,textarea,button){font-family:var(--c3-ui-font,system-ui,sans-serif)}
 #operationsArea input[type=number]{appearance:textfield;-moz-appearance:textfield}
 #operationsArea input[type=number]::-webkit-inner-spin-button,
 #operationsArea input[type=number]::-webkit-outer-spin-button{appearance:none;margin:0}
 #operationsArea .ops-fields input[aria-invalid=true]{border-color:#ffc477}
 /* Stable geometry for comparisons, clear focus and a small amount of depth. */
 .c3-context{border-bottom-color:color-mix(in srgb,var(--accent) 25%,var(--surface))}
 #panel .job-card{
  position:relative;isolation:isolate;margin-bottom:14px;
  box-shadow:0 4px 0 -2px var(--surface),0 5px 0 -2px var(--task-edge),0 9px 18px -10px #000b
 }
 #panel .job-card[data-phase=idle]{--task-accent:var(--accent)}
 .job-card .relay-sparks{top:20px!important;right:22px!important}
 #panel .market-times{gap:8px}
 #panel .market-entry{box-shadow:inset 0 1px #c2eff70a,0 2px 4px #020b101f}
 #panel .market-entry:hover{border-color:color-mix(in srgb,var(--faction-accent) 54%,var(--rule))}
 #panel .market-progress{height:5px}
 #panel #resultFilters button{min-height:31px}
 #operationsArea .ops-section{
  background:linear-gradient(118deg,color-mix(in srgb,var(--accent) 11%,var(--surface)),color-mix(in srgb,var(--accent) 6%,var(--surface)));
  border-color:color-mix(in srgb,var(--ops-edge) 23%,var(--surface));border-radius:12px
 }
 #operationsArea .ops-section[open]{
  border-color:color-mix(in srgb,var(--ops-edge) 44%,var(--surface));box-shadow:0 4px 10px #030d141f
 }
 #operationsArea .ops-section[open]>summary{background:color-mix(in srgb,var(--ops-edge) 14%,var(--surface))}
 #operationsArea .ops-section>summary:hover{background:color-mix(in srgb,var(--ops-edge) 18%,var(--surface))}
 #operationsArea .ops-form-footer{background:color-mix(in srgb,var(--surface) 94%,var(--accent))}
 #operationsArea .choice-trigger[aria-expanded=true]{border-color:var(--accent);background:var(--hover)}
 .choice-list{overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#487682 transparent}
 #operationsArea .choice>.choice-list{background:var(--surface);box-shadow:0 6px 16px #0002;border-color:var(--rule)}
 .choice>.choice-list .choice-option{min-height:32px;padding-inline:8px}
 #operationsArea .choice-option[aria-pressed=true]{color:var(--ink);background:var(--hover);box-shadow:inset 2px 0 var(--accent)}
 .kit-finder{gap:10px;padding-inline:4px}
 .kit-tabs{gap:3px;padding:3px;border-radius:12px;background:var(--surface);box-shadow:inset 0 0 0 1px var(--rule)}
 .kit-finder .kit-tabs button{border:0;background:transparent;border-radius:9px;min-height:32px}
 .kit-finder .kit-tabs button:hover{background:var(--input)}
 .kit-finder .kit-tabs button[aria-pressed=true]{background:var(--hover);color:var(--ink);box-shadow:inset 0 -2px var(--accent)}
 .kit-finder .kit-target{gap:7px}
 .kit-prompt{color:var(--muted);font-size:13px}
 .kit-finder :is(.kit-roles,.kit-variants) button{min-height:32px;border-radius:9px}
 .kit-finder :is(.kit-roles,.kit-variants) button[aria-pressed=true]{color:#081a21;background:var(--accent);border-color:var(--accent)}
 .kit-overview{
  padding:10px 12px;gap:4px;border-radius:6px 12px 12px 6px;border-inline-start:2px solid var(--accent);
  background:linear-gradient(118deg,color-mix(in srgb,var(--accent) 16%,var(--surface)),color-mix(in srgb,var(--accent) 8%,var(--surface)));
  box-shadow:inset 0 1px #d0fbff0a
 }
 .kit-overview strong{color:color-mix(in srgb,var(--accent) 78%,white)}
 .kit-finder .kit-overview small{color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
 .kit-row{padding:9px 1px;gap:8px}
 .kit-row button{min-height:33px}
 .kit-row small{margin-top:2px;line-height:1.55;font-variant-numeric:tabular-nums}
 .kit-row[data-state=owned]>span{display:inline-block;justify-self:end;border-radius:12px;padding:2px 8px;background:#173835}
 #panel :is(button,summary):focus-visible{outline:2px solid var(--focus);outline-offset:-2px}
 @media (prefers-reduced-motion:no-preference) and (forced-colors:none){
  .job-card[data-phase=active]::after,#operationsArea .ops-section[open]>summary::before {
   animation:c3-edge-in 520ms ease-out both
  }
  .job-card[data-phase=active]::after{
   content:'';position:absolute;inset:-1px;border-radius:inherit;padding:1px;pointer-events:none;
   background:linear-gradient(115deg,transparent 40%,#d2fff7 49%,transparent 58%) 100% 0 / 260% 100%;
   mask:linear-gradient(#fff 0 0) content-box,linear-gradient(#fff 0 0);mask-composite:exclude
  }
  @keyframes c3-edge-in{to{background-position:0 0;opacity:0}}
  #operationsArea .ops-section[open]>summary::before{animation-name:c3-press}
  @keyframes c3-press{0%{scale:.87}40%{scale:1.12}70%{scale:.96}}
  #operationsArea .ops-section{transition:border-color var(--feedback),box-shadow var(--feedback)}
  @keyframes c3-select{0%{scale:.97 .94}42%{scale:1.01 1.055}72%{scale:.997 .985}}
  #operationsArea .kit-finder[data-purpose] .kit-tabs button[aria-pressed=true]{animation:c3-select 235ms ease-out}
  #operationsArea .kit-variants:not(:empty){transition:opacity var(--feedback),translate 165ms ease-out}
  @starting-style{#operationsArea .kit-variants:not(:empty){opacity:0;translate:0 -3px}}
  :is(.ops-main-switch,.job-schedule .check,.ops-background .check) input[type=checkbox]::before{
   transition:transform 205ms cubic-bezier(.25,1.46,.45,1),scale 160ms ease-out,background-color 125ms ease-out
  }
  :is(.ops-main-switch,.job-schedule .check,.ops-background .check) input[type=checkbox]:enabled:not(:indeterminate):active::before{scale:1.23 .9}
 }
 @container(max-width:336px){
  #operationsArea .operation-actions{grid-template-columns:repeat(2,minmax(0,1fr))}
  #operationsArea .ops-fields .grid,.reward-sale-price-values{grid-template-columns:minmax(0,1fr)}
  #operationsArea .ops-section>summary{gap:6px}
 }
 </style>
 <section id="panel" aria-label="COR3 Relay 页内面板" data-i18n-aria-label-key="c3.panel.controls" hidden inert>
 <header class="c3-context">
  <p id="identity" data-i18n-key="c3.label.account-not-read">账号未读取</p>
  <p id="threeState" data-i18n-key="c3.label.puzzle-permission-not-read">解密许可未读取</p>
  <pre id="queue" data-i18n-key="c3.label.operation-status-not-read">操作状态未读取</pre>
 </header>
 <p id="notice" class="notice" role="status" aria-live="polite"></p>
 <div id="jobsArea">
  <section id="jobCard" class="job-card" aria-labelledby="jobHeading">
   <h2 id="jobHeading" data-i18n-key="c3.heading.contracts">市场委托</h2>
   <p id="jobProgress" role="status" aria-live="polite" data-i18n-key="c3.launcher.full.refreshing">正在读取</p>
   <p id="jobTiming" hidden><span id="jobBatchTime" hidden></span><span id="jobCurrentTime" hidden></span></p>
   <progress id="jobBar" aria-label="本轮任务进度" data-i18n-aria-label-key="c3.label.market-batch-progress" max="1" value="0" hidden></progress>
   <div class="job-actions"><button id="runJobs" class="primary" aria-describedby="runJobsReason" disabled data-i18n-key="c3.label.run-one-market-batch">运行一轮市场任务</button><button id="stopJobs" hidden data-i18n-key="c3.label.stop-this-batch">停止本轮</button></div>
   <small id="runJobsReason"></small>
  </section>
  <details id="resultDetails" class="task-disclosure" hidden><summary id="resultTitle" data-i18n-key="c3.label.batch-results">本轮明细</summary><div id="resultFilters" hidden><button type="button" data-show="all"></button><button type="button" data-show="running"></button><button type="button" data-show="review"></button></div><div id="jobResults" role="region" aria-labelledby="resultTitle" tabindex="0"></div></details>
  <section class="job-schedule" aria-labelledby="marketHeading">
   <label class="check"><input id="autoMarket" type="checkbox" disabled> <span data-i18n-key="c3.label.run-automatically-after-a-market-refresh">市场刷新后自动运行</span></label>
   <p id="autoMarketState" role="status" data-i18n-key="c3.label.market-scheduling-status-will-appear-once-the-account-is-verified">账号确认后显示自动调度状态</p>
   <h3 id="marketHeading" data-i18n-key="c3.heading.marketExperience">市场等级与经验</h3>
   <div id="marketTimes" class="market-times" aria-labelledby="marketHeading"></div>
  </section>
  <details id="taskTypeSection" class="task-disclosure" data-remember><summary data-i18n-key="c3.label.task-types">任务类型</summary><div id="jobTypes" class="task-grid"></div></details>
 </div>
 <div id="operationsArea" hidden>
 <section class="ops-refresh" aria-labelledby="opsRefreshTitle">
 <h2 id="opsRefreshTitle" data-i18n-key="c3.ops.refresh">刷新数据</h2>
 <div class="operation-actions"><button id="state" type="button" data-i18n-title-key="c3.label.update-status" data-i18n-aria-label-key="c3.label.update-status" data-i18n-key="c3.ops.status">状态</button><button data-refresh="markets" type="button" data-i18n-title-key="c3.label.refresh-all-markets" data-i18n-aria-label-key="c3.label.refresh-all-markets" data-i18n-key="c3.ops.markets">市场</button><button data-refresh="loadout" type="button" data-i18n-title-key="c3.label.refresh-loadout" data-i18n-aria-label-key="c3.label.refresh-loadout" data-i18n-key="c3.ops.loadout">配装</button><button data-refresh="expeditions" type="button" data-i18n-title-key="c3.label.refresh-expeditions" data-i18n-aria-label-key="c3.label.refresh-expeditions" data-i18n-key="c3.ops.expeditions">远征</button><button data-refresh="drone" type="button" data-i18n-title-key="c3.label.refresh-drone" data-i18n-aria-label-key="c3.label.refresh-drone" data-i18n-key="c3.ops.drone">无人机</button><button data-refresh="daily" type="button" data-i18n-title-key="c3.label.refresh-daily" data-i18n-aria-label-key="c3.label.refresh-daily" data-i18n-key="c3.ops.daily">日常</button></div>
 <p id="autoRead" aria-live="polite"></p><p id="dailyCache" class="daily-status"></p>
 </section>
 <details id="loadoutSection" class="loadout ops-section" data-remember><summary><span class="ops-summary-name" data-i18n-key="c3.label.loadout">配装</span></summary>
 <div class="ops-section-body"><small id="loadoutAt"></small><p id="operation" role="status"></p>
 <details id="loadoutGuide" class="ops-subsection" data-remember><summary data-i18n-key="c3.kit.title">推荐套装与购买</summary></details>
 <details id="loadoutPresetsSection" class="ops-subsection" data-remember>
 <summary data-i18n-key="c3.label.loadout-presets">配装方案</summary>
 <div class="preset-panel">
  <div class="preset-save"><label for="presetName"><span data-i18n-key="c3.label.preset-name">方案名称</span><input id="presetName" type="text" maxlength="48" autocomplete="off" spellcheck="false"></label><button id="presetSave" type="button" disabled data-i18n-key="c3.label.save-current-loadout">保存当前配装</button></div>
  <div id="presetChoices" class="choice-list preset-options" role="group" aria-label="已保存的配装方案" data-i18n-aria-label-key="c3.label.saved-loadout-presets"></div>
  <p id="presetStatus" class="preset-status" role="status" aria-live="polite"></p>
  <ul id="presetSteps" class="preset-steps" aria-label="预览配装变更" data-i18n-aria-label-key="c3.label.preview-equipment-changes"></ul>
  <div class="preset-actions"><button id="presetRestore" type="button" hidden data-i18n-key="c3.label.previous-loadout">上次配装</button><button id="presetDelete" type="button" hidden data-i18n-key="c3.label.delete-preset">删除方案</button><button id="presetApply" type="button" disabled data-i18n-key="c3.label.apply-preset">应用方案</button></div>
  <details id="presetSuggestSection" class="ops-subsection"><summary data-i18n-key="c3.label.loadout-suggestions">配装建议</summary><div class="preset-suggestion">
   <div class="preset-plan-options">
    <div><span id="planStrategyLabel" data-i18n-key="c3.planStrategy">搭配策略</span><div class="plan-buttons" role="group" aria-labelledby="planStrategyLabel">
     <button type="button" class="choice-option" id="presetBest" aria-pressed="true" data-i18n-key="c3.planBest">优先性能</button>
     <button type="button" class="choice-option" id="presetWeakest" aria-pressed="false" data-i18n-key="c3.planWeak">满足要求即可</button>
    </div></div>
    <label><span id="presetPowerLabel" data-i18n-key="c3.planPower">能力要求（0 取最高）</span><input id="presetPower" type="number" min="0" max="99999" step="1" value="0" required></label>
   </div>
   <div id="presetSuggestRoles" class="choice-list preset-options" role="group" aria-label="选择配装用途" data-i18n-aria-label-key="c3.label.choose-a-loadout-role"></div>
   <p id="presetSuggestStatus" class="preset-status" role="status"></p>
   <div class="preset-suggestion-output"><strong id="presetSuggestName" data-language-raw></strong><small id="presetSuggestPower"></small></div>
   <ul id="presetSuggestSteps" class="preset-steps" aria-label="建议的配装变更" data-i18n-aria-label-key="c3.label.suggested-equipment-changes"></ul>
   <button id="presetApplySuggestion" type="button" hidden disabled data-i18n-key="c3.applySuggestion">应用建议</button>
  </div></details>
 </div></details>
 <section class="equipment-section" aria-labelledby="hardwareHeading">
 <h3 id="hardwareHeading" data-i18n-key="c3.label.hardware">硬件</h3>
 <div id="hardwareTypes" class="type-filter" role="group" aria-label="硬件类型" data-i18n-aria-label-key="c3.label.hardware-types"></div>
 <input id="hardware" type="hidden"><div id="hardwareChoices" class="equipment-list" role="group" aria-label="已有硬件" data-i18n-aria-label-key="c3.label.owned-hardware" hidden></div><p id="hardwareEmpty" class="equipment-empty" role="status" data-i18n-key="c3.label.not-read">未读取</p>
 <div id="hardwareInfo" class="equipment-info"></div><div class="equipment-actions"><button id="equipHardware" data-i18n-key="c3.label.equip-hardware">更换硬件</button></div>
 </section>
 <section class="equipment-section" aria-labelledby="softwareHeading">
 <h3 id="softwareHeading" data-i18n-key="c3.label.software">软件</h3>
 <div id="softwareTypes" class="type-filter" role="group" aria-label="软件类型" data-i18n-aria-label-key="c3.label.software-types"></div>
 <input id="software" type="hidden"><div id="softwareChoices" class="equipment-list" role="group" aria-label="已有软件" data-i18n-aria-label-key="c3.label.owned-software" hidden></div><p id="softwareEmpty" class="equipment-empty" role="status" data-i18n-key="c3.label.not-read">未读取</p>
 <div id="softwareInfo" class="equipment-info"></div><div class="equipment-actions"><button id="equipSoftware" data-i18n-key="c3.label.install-software">安装软件</button><button id="unequipSoftware" data-i18n-key="c3.label.uninstall-software">卸下软件</button></div>
 </section>
 <details id="systemOverview" class="ops-subsection" data-remember><summary data-i18n-key="c3.label.system-overview">系统概览</summary><div id="systemUsage"></div></details>
 </div></details>
 <details id="mercSection" class="ops-section" data-remember>
 <summary><span class="ops-summary-name" data-i18n-key="c3.label.mercenary-expeditions">雇佣兵远征</span><small id="mercSaved" class="ops-saved" data-i18n-key="c3.label.not-read">未读取</small></summary>
 <div class="ops-section-body"><fieldset id="mercForm">
 <label class="check ops-main-switch"><input id="mercEnabled" type="checkbox"><span data-i18n-key="c3.label.automatic-mercenary-expeditions">雇佣兵自动远征</span></label>
 <p id="mercAvailability" class="ops-availability"></p>
 <p id="mercDispatch" class="ops-availability"></p>
 <p id="mercDecision" class="ops-availability" hidden></p>
 <div class="ops-fields" role="group" aria-labelledby="mercOptionsTitle"><h3 id="mercOptionsTitle" data-i18n-key="c3.label.automation-options">自动选项</h3>
 <div class="grid"><label class="check"><input id="mercClaim" type="checkbox"><span data-i18n-key="c3.label.auto-claim">自动领取</span></label><label class="check"><input id="mercDecide" type="checkbox"><span data-i18n-key="c3.label.auto-decide">自动决策</span></label><label class="check"><input id="mercAutoInsurance" type="checkbox"><span data-i18n-key="c3.mercAutoCover">逐趟判断保险</span></label><label class="check" id="mercFixedCover"><input id="mercInsurance" type="checkbox"><span data-i18n-key="c3.label.buy-expedition-insurance">购买远征保险</span></label></div>
 <small id="mercAutoHelp" data-i18n-key="c3.mercAutoHelp" hidden>按预付额和死亡风险估算保费上限，超过预算或资料不足就不投保。</small>
 </div>
 <div class="ops-fields" role="group" aria-labelledby="mercSelectionTitle"><h3 id="mercSelectionTitle" data-i18n-key="c3.label.dispatch-preferences">派遣偏好</h3>
 <div class="grid"><label class="check"><input id="mercUsol" type="checkbox"><span data-i18n-key="c3.label.prefer-usol">USOL 优先</span></label><label class="check"><input id="mercCheapest" type="checkbox"><span data-i18n-key="c3.label.prefer-the-lowest-cost">优先最便宜</span></label><label class="check"><input id="mercIgnoreElite" type="checkbox"><span data-i18n-key="c3.label.ignore-elite-mercenaries">忽略精英雇佣兵</span></label></div>
 <div class="choice"><label id="mercGoalLabel" data-i18n-key="c3.label.expedition-goal">远征目标</label><button id="mercGoal" type="button" class="choice-trigger" aria-label="远征目标" data-i18n-aria-label-key="c3.label.expedition-goal" aria-controls="mercGoalChoices" aria-expanded="false"></button><div id="mercGoalChoices" class="choice-list" role="group" aria-labelledby="mercGoalLabel" hidden></div></div>
 <small id="mercValueHelp" data-i18n-key="c3.mercValueHelp" hidden>比较总价、完成机会和耗时。数据不足时按风险分与价格选择。</small>
 <small id="mercSprintHint" data-i18n-key="c3.label.mercenary-sprint-help" hidden>优先低风险，再比较耗时和费用。仍按已设预算派遣。</small>
 <div class="choice"><label id="mercenaryLabel" data-i18n-key="c3.label.mercenary">雇佣兵</label><button id="mercenary" type="button" class="choice-trigger" aria-label="远征雇佣兵" data-i18n-aria-label-key="c3.label.expedition-mercenary" aria-controls="mercenaryChoices" aria-expanded="false"></button><div id="mercenaryChoices" class="choice-list" role="group" aria-labelledby="mercenaryLabel" hidden></div></div>
 <div class="choice"><label id="destinationLabel" data-i18n-key="c3.label.destination">目的地</label><button id="destination" type="button" class="choice-trigger" aria-label="远征目的地" data-i18n-aria-label-key="c3.label.expedition-destination" aria-controls="destinationChoices" aria-expanded="false"></button><div id="destinationChoices" class="choice-list" role="group" aria-labelledby="destinationLabel" hidden></div></div>
 <small data-i18n-key="c3.label.a-pinned-mercenary-takes-priority-when-eligible-automatic-selection-considers-the">指定的雇佣兵符合预算和筛选时优先。自动选择先看远征目标，开启 USOL 优先也会影响费用排序。</small>
 </div>
 <details id="mercBudgetSettings" class="ops-fields ops-budget settings-group" data-remember><summary id="mercBudgetTitle" data-i18n-key="c3.label.budget-and-interval">预算与间隔</summary>
 <label class="check"><input id="mercSmartBudget" type="checkbox" aria-describedby="mercSmartBudgetHelp"><span data-i18n-key="c3.label.smart-expedition-budget">智能预算</span></label><small id="mercSmartBudgetHelp" data-i18n-key="c3.label.uses-more-of-your-available-credits-as-they-grow-up-to">根据可用余额分配单次预算，余额较高时可使用全部可支配额度。沿用远征目标，并遵守已启用的费用上限和余额保护。</small>
 <div class="grid">
 <div><label class="check"><input id="mercCostLimit" type="checkbox"><span data-i18n-key="c3.label.limit-cost-per-expedition">限制每次费用</span></label><label><span data-i18n-key="c3.label.total-cost-cap-per-expedition-cr">每次总费用上限（CR）</span><input id="maxCost" type="number" min="0" max="999999" step="1"></label></div>
 <div><label class="check"><input id="mercBalanceGuard" type="checkbox"><span data-i18n-key="c3.label.protect-account-balance">保护账户余额</span></label><label><span data-i18n-key="c3.label.minimum-balance-after-dispatch-cr">派遣后最低余额（CR）</span><input id="minCredits" type="number" min="0" max="999999999" step="1"></label></div>
 </div>
 <small data-i18n-key="c3.label.enter-an-amount-for-each-protection-you-enable">开启相应保护后才需要填写金额。</small>
 <label><span data-i18n-key="c3.label.expedition-fallback-check-interval-minutes">远征兜底检查间隔（分钟）</span><input id="mercInterval" type="number" min="5" max="1440" step="1" value="30"></label><small id="mercRetry"></small>
 </details>
 <details id="mercDecisionSettings" class="ops-fields ops-budget settings-group" data-remember><summary id="mercDecisionTitle" data-i18n-key="c3.label.expedition-events">远征事件</summary>
 <label class="check"><input id="mercManualEvents" type="checkbox"><span data-i18n-key="popup.decideWhenManual">关闭自动派遣后仍处理事件</span></label>
 <label class="check"><input id="mercWeights" type="checkbox"><span data-i18n-key="c3.label.custom-event-weights">自定义事件权重</span></label>
 <div class="grid"><label><span data-i18n-key="c3.label.loot-weight">战利品权重</span><input id="mercLootWeight" type="number" min="-99" max="99" step="1"></label><label><span data-i18n-key="c3.label.risk-weight">风险权重</span><input id="mercRiskWeight" type="number" min="-99" max="99" step="1"></label></div>
 <small data-i18n-key="c3.label.negative-weights-avoid-risk-positive-weights-favour-risk">风险权重为负时规避风险，为正时偏好风险。</small>
 <label class="check"><input id="mercVeterans" type="checkbox"><span data-i18n-key="c3.label.favour-high-risk-choices-for-veteran-expeditions">老兵远征偏向高风险选项</span></label>
 <small data-i18n-key="c3.label.veteran-events-use-loot-1-and-risk-10-overriding-custom-weights">老兵事件使用战利品 1、风险 +10，覆盖自定义权重。</small>
 </details>
 <div class="ops-form-footer"><p id="mercDirty" class="ops-draft" role="status"></p><button id="saveMerc" data-i18n-key="c3.label.save-mercenary-settings">保存雇佣兵设置</button></div>
 </fieldset></div></details>
 <details id="droneSection" class="ops-section" data-remember>
 <summary><span class="ops-summary-name" data-i18n-key="c3.label.drone-expeditions">无人机远征</span><small id="droneSaved" class="ops-saved" data-i18n-key="c3.label.not-read">未读取</small></summary>
 <div class="ops-section-body"><fieldset id="droneForm">
 <label class="check ops-main-switch"><input id="droneEnabled" type="checkbox"><span data-i18n-key="c3.label.automatic-drone-expeditions">无人机自动远征</span></label>
 <p id="droneAvailability" class="ops-availability" data-i18n-key="c3.label.drone-not-read">无人机未读取</p>
 <p id="droneDispatch" class="ops-availability"></p>
 <div class="ops-fields" role="group" aria-labelledby="droneOptionsTitle"><h3 id="droneOptionsTitle" data-i18n-key="c3.label.automation-options">自动选项</h3>
 <div class="grid"><label class="check"><input id="dronePaused" type="checkbox"><span data-i18n-key="c3.label.pause-drone">暂停无人机</span></label><label class="check"><input id="droneClaim" type="checkbox"><span data-i18n-key="c3.label.auto-claim-drone-rewards">无人机自动领取</span></label><label class="check"><input id="droneCharge" type="checkbox"><span data-i18n-key="c3.label.dispatch-when-fully-charged">满电后派遣</span></label></div>
 </div>
 <div class="ops-fields" role="group" aria-labelledby="droneSelectionTitle"><h3 id="droneSelectionTitle" data-i18n-key="c3.label.mission-selection">任务选择</h3>
 <label class="check"><input id="droneAuto" type="checkbox"><span data-i18n-key="c3.label.automatically-select-missions">自动选择任务</span></label>
 <div id="droneAutoChoices"><div class="choice"><label id="droneGoalLabel" data-i18n-key="c3.label.expedition-goal">远征目标</label><button id="droneGoal" type="button" class="choice-trigger" aria-label="远征目标" data-i18n-aria-label-key="c3.label.expedition-goal" aria-controls="droneGoalChoices" aria-expanded="false"></button><div id="droneGoalChoices" class="choice-list" role="group" aria-labelledby="droneGoalLabel" hidden></div></div><small id="droneGoalHint" data-i18n-key="c3.label.automatic-mission-selection-ranks-by-the-goal-and-checks-battery-current">自动选择时按目标排序，并核对电量。缺少可比数据时按原规则选。</small><small id="droneSprintHint" data-i18n-key="c3.label.drone-sprint-help" hidden>优先低风险，再比较飞行和回充用时。回充时间未知时比较耗电。</small></div>
 <div id="droneManualChoices" hidden>
 <div class="choice"><label id="droneLocationLabel" data-i18n-key="c3.label.destination">目的地</label><button id="droneLocation" type="button" class="choice-trigger" aria-label="无人机目的地" data-i18n-aria-label-key="c3.label.drone-destination" aria-controls="droneLocationChoices" aria-expanded="false"></button><div id="droneLocationChoices" class="choice-list" role="group" aria-labelledby="droneLocationLabel" hidden></div></div>
 <div class="choice"><label id="droneMissionLabel" data-i18n-key="c3.label.drone-mission">无人机任务</label><button id="droneMission" type="button" class="choice-trigger" aria-label="无人机任务" data-i18n-aria-label-key="c3.label.drone-mission" aria-controls="droneMissionChoices" aria-expanded="false"></button><div id="droneMissionChoices" class="choice-list" role="group" aria-labelledby="droneMissionLabel" hidden></div></div>
 </div></div>
 <details id="droneRepairSettings" class="ops-fields ops-budget settings-group" data-remember><summary id="droneRepairTitle" data-i18n-key="c3.label.drone-repair">无人机维修</summary>
 <div class="grid"><label class="check"><input id="droneRepair" type="checkbox"><span data-i18n-key="c3.label.auto-repair">自动维修</span></label><label class="check"><input id="droneRepairFail" type="checkbox"><span data-i18n-key="c3.label.pause-if-repair-fails">维修失败时暂停</span></label></div>
 <div class="grid">
  <label><span data-i18n-key="c3.label.repair-durability-threshold-pts">维修耐久阈值（点）</span><input id="droneDurability" type="number" min="1" max="99" step="1" aria-describedby="droneRepairHelp droneTargetWarning"></label>
  <label><span data-i18n-key="drone.repair.target">修到耐久（点）</span><input id="droneTarget" type="number" min="2" max="100" step="1" aria-describedby="droneRepairHelp droneTargetWarning"></label>
 </div>
 <small hidden id="droneTargetWarning" role="alert" style="color:#ffd491" data-i18n-key="drone.repair.invalid">维修目标须高于触发阈值，最高 100 点。</small>
 <div class="grid">
  <label class="check"><input id="droneLowBattery" type="checkbox"><span data-i18n-key="c3.label.repair-when-battery-is-low">低电量时自动维修</span></label>
  <label><span data-i18n-key="c3.label.repair-battery-threshold-pts">维修电量阈值（点）</span><input id="droneBattery" type="number" min="1" max="99" step="1" aria-describedby="droneRepairHelp"></label>
 </div>
 <small id="droneRepairHelp" data-i18n-key="drone.repair.hint">耐久达到或低于阈值时维修。低电量也可触发维修，修到目标或无人机耐久上限即停止。</small>
 </details>
 <details id="droneDecisionSettings" class="ops-fields ops-budget settings-group" data-remember><summary id="droneDecisionTitle" data-i18n-key="c3.label.mission-events">任务事件</summary>
 <label class="check"><input id="droneManualEvents" type="checkbox"><span data-i18n-key="popup.decideWhenManual">关闭自动派遣后仍处理事件</span></label>
 <div class="grid"><label class="check"><input id="droneDecide" type="checkbox"><span data-i18n-key="c3.label.auto-decide-drone-events">无人机自动决策</span></label><label class="check"><input id="droneWeights" type="checkbox"><span data-i18n-key="c3.label.custom-event-weights">自定义事件权重</span></label></div>
 <div class="grid"><label><span data-i18n-key="c3.label.loot-weight">战利品权重</span><input id="droneLoot" type="number" min="-99" max="99" step="1" aria-describedby="droneDecisionHelp"></label><label><span data-i18n-key="c3.label.risk-weight">风险权重</span><input id="droneRisk" type="number" min="-99" max="99" step="1" aria-describedby="droneDecisionHelp"></label></div>
 <small id="droneDecisionHelp" data-i18n-key="c3.label.higher-loot-weight-favours-loot-a-negative-risk-weight-avoids-risk">战利品权重越高越优先。风险权重为负时避险，为正时偏好风险。</small>
 </details>
 <div class="ops-form-footer"><p id="droneDirty" class="ops-draft" role="status"></p><button id="saveDrone" data-i18n-key="c3.label.save-drone-settings">保存无人机设置</button></div>
 </fieldset>
 </div></details>
 <details id="storageSection" class="ops-section" data-remember><summary><span class="ops-summary-name" data-i18n-key="c3.ops.storage">仓库与领奖</span><small class="ops-saved" id="storageSaved" data-i18n-key="c3.label.not-read">未读取</small></summary>
 <div class="ops-background ops-section-body"><label class="check"><input id="autoSellRewardSpace" type="checkbox"><span data-i18n-key="c3.label.sell-low-value-items-when-reward-storage-is-full">领奖满仓时出售低价值物品</span></label>
 <fieldset id="rewardSalePrice" class="reward-sale-price">
 <label class="check"><input id="rewardSalePriceEnabled" type="checkbox" aria-controls="rewardSalePriceValues"><span data-i18n-key="c3.label.reward-sale-price-limit">限制出售价格</span></label>
 <div class="reward-sale-price-values" id="rewardSalePriceValues" hidden>
 <label><span data-i18n-key="c3.label.reward-sale-unit-limit">单件上限（CR）</span><input id="rewardSaleUnitCredits" type="number" min="1" max="9007199254740991" step="1" inputmode="numeric"></label>
 <label><span data-i18n-key="c3.label.reward-sale-stack-limit">整组上限（CR）</span><input id="rewardSaleStackCredits" type="number" min="1" max="9007199254740991" step="1" inputmode="numeric"></label>
 </div>
 <div class="ops-form-footer"><p id="rewardSalePriceStatus" class="ops-draft" role="status"></p><button id="saveRewardSalePrice" type="button" data-i18n-key="c3.label.save-reward-sale-price">保存价格上限</button></div>
 </fieldset>
 <fieldset id="rewardSaleTiers" class="reward-sale-tiers">
 <legend data-i18n-key="popup.rarity">品质</legend><div class="checks">
 <label><input type="checkbox" value="COMMON"><span data-i18n-key="popup.common">普通</span></label>
 <label><input type="checkbox" value="RARE"><span data-i18n-key="popup.rare">稀有</span></label>
 <label><input type="checkbox" value="SUPERRARE"><span data-i18n-key="popup.superrare">超稀有</span></label>
 <label><input type="checkbox" value="EPIC"><span data-i18n-key="popup.epic">史诗</span></label>
 </div></fieldset>
 <details id="rewardKeepSection" class="ops-subsection" data-remember><summary data-i18n-key="c3.label.minimum-quantities-to-keep">物品最低保留量</summary><div class="reward-keep-fields">
 <label for="rewardKeepRules" data-i18n-key="c3.label.rules-by-full-item-name">按物品全名设置</label>
 <small id="rewardKeepHint" data-i18n-key="c3.label.enter-one-rule-per-line-as-full-item-name-quantity-up">每行填写「物品全名 = 数量」，最多 20 条。同名物品跨堆计算。</small>
 <textarea id="rewardKeepRules" maxlength="2000" rows="3" spellcheck="false" aria-describedby="rewardKeepHint rewardKeepStatus"></textarea>
 <div class="ops-form-footer"><p id="rewardKeepStatus" class="ops-draft" role="status"></p><button id="saveRewardKeepRules" type="button" data-i18n-key="c3.label.save-keep-rules">保存保留规则</button></div>
 </div></details></div></details>
 <p class="ops-mail-note" id="expeditionMailNotice" role="status" hidden></p>
 <div class="ops-background page-recovery"><label class="check"><input id="autoReload" type="checkbox"><span data-i18n-key="c3.label.automatically-reload-game-page">自动刷新游戏页</span></label><small id="reloadHelp"></small></div>
 <details id="cacheSection" class="ops-section" data-remember><summary><span class="ops-summary-name" data-i18n-key="c3.label.cache-and-logs">缓存与日志</span></summary><div class="ops-section-body ops-records"><pre id="savedSettings"></pre><h3 data-i18n-key="c3.status.cache">数据缓存</h3><pre id="cache" data-i18n-key="c3.label.not-read">未读取</pre><h3 data-i18n-key="c3.label.runtime-logs">运行日志</h3><pre id="logs" data-i18n-key="c3.label.no-runtime-logs-for-this-page">当前页面暂无运行日志</pre></div></details>
 </div></section>`;
 shell.mount('controls',host);
 const el=id=>shadow.getElementById(id),panel=el('panel');
 el('resultFilters').addEventListener('click',event=>{
  const filters=el('resultFilters'),key=event.target.dataset.show;
  if(!key||key===filters.dataset.filter)return;
  filters.dataset.filter=key;
  const list=el('jobResults');
  updateResultFilters(list,filters.dataset.owner);
  list.scrollTop=0;
 });
 let current=null,stale=false,busy=false,dirtyMerc=false,dirtyDrone=false,timer=null,resultsKey=null;
 let actionGeneration=0,statusTimer=null,historyParked=false,disposed=false,dirtyRewardKeep=false,dirtyRewardSalePrice=false;
 host.dataset.view='closed';
 rememberSections(shadow.querySelectorAll('details[data-remember]'),()=>window.sessionStorage);
 // An awaited panel action can be the very batch that is stuck on the connection screen.
 globalThis.Cor3ControlDraftOpen=(connectionWait=false)=>dirtyMerc||dirtyDrone||dirtyRewardKeep||dirtyRewardSalePrice||(!connectionWait&&busy);
 for(const name of globalThis.Cor3JobBatchFactory?.types||[]){
  const label=document.createElement('label'),input=document.createElement('input'),caption=document.createElement('span');
  label.className='check task-type';
  input.type='checkbox';
  input.checked=true;
  input.dataset.jobType=name;
  caption.textContent=name;
  label.append(input,caption);
  el('jobTypes').append(label);
 }
 const client=()=>globalThis.Cor3InPageControls;
 const localizedText=new Map();
 function writeText(node,value){
  if(node.hasAttribute?.('data-i18n-key'))node.removeAttribute('data-i18n-key');
  const text=String(value??'');
  if(globalThis.Cor3UiLanguage?.setText)globalThis.Cor3UiLanguage.setText(node,text);
  else if(node.textContent!==text)node.textContent=text;
 }
 function setText(node,value){localizedText.delete(node);writeText(node,value);}
 function setLocalized(node,render){localizedText.set(node,render);writeText(node,render());}
 const dateFormats=new Map();
 const fallbackFormatTags=Object.freeze({zh:'zh-CN',en:'en-GB'});
 function setCopy(node,id,fallback,values){
  localizedText.delete(node);
  const language=globalThis.Cor3UiLanguage;
  if(language?.setMessage)language.setMessage(node,id,values);
  else setText(node,c3Copy(id,fallback,values));
 }
 function formatTag(fallback,locale=globalThis.Cor3UiLanguage?.locale?.()){
  if(locale?.formatTag)return locale.formatTag;
  const selected=globalThis.Cor3UiLanguage?.get?.();
  return Object.hasOwn(fallbackFormatTags,selected)?fallbackFormatTags[selected]:fallback;
 }
 function date(value){
  if(!Number.isFinite(value)||value<=0||value>8.64e15)return c3Copy("c3.label.not-read","未读取");
  const tag=formatTag('zh-CN');
  if(!dateFormats.has(tag))dateFormats.set(tag,new Intl.DateTimeFormat(tag,{year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',hour12:false,timeZone:'Asia/Shanghai'}));
  return dateFormats.get(tag).format(value);
 }
 const errors={
  get PAGE_JOB_ALREADY_RUNNING(){return c3Copy("c3.copy.jobs-are-already-running-or-their-status-is-unconfirmed","当前已有委托或执行状态尚未确认");},
  get PAGE_JOB_BATCH_RUNNING(){return c3Copy("c3.copy.this-batch-is-running","本轮任务正在执行");},
  get PAGE_TASK_BUSY(){return c3Copy("c3.copy.another-operation-is-running-wait-until-it-finishes","当前还有操作在运行，请等空闲后再启动");},
  get PAGE_QUEUE_UNREAD(){return c3Copy("c3.copy.operation-status-has-not-been-read","操作状态尚未读取");},
  get PAGE_JOB_LOOP_ENABLED(){return c3Copy("c3.copy.turn-off-continuous-jobs-before-starting-a-single-batch","请先关闭自动完成所有任务，再使用单轮模式");},
  get PAGE_JOB_TYPES_EMPTY(){return c3Copy("c3.copy.select-at-least-one-task-type","请至少选择一种任务");},
  get PAGE_JOB_REFRESH_UNCONFIRMED(){return c3Copy("c3.copy.market-refresh-is-unconfirmed-this-batch-has-not-started","市场刷新尚未确认，本轮没有启动任务");},
  get PAGE_JOB_START_UNCONFIRMED(){return c3Copy("c3.copy.task-start-is-unconfirmed-check-status","任务启动未确认，请查看状态");},
  get PAGE_CHANGED(){return c3Copy("c3.copy.the-page-or-account-changed-read-the-current-status-again","页面或账号已变化，请重新读取");},
  get PAGE_ACCOUNT_UNAVAILABLE(){return c3Copy("c3.copy.current-page-account-is-unconfirmed","当前页面账号未确认");},
  get PAGE_BINDING_UNAVAILABLE(){return c3Copy("c3.copy.account-binding-is-not-confirmed-yet","当前账号绑定尚未确认");},
  get PAGE_AUTOMATION_PAUSED(){return c3Copy("c3.copy.automation-is-paused-settings-were-not-changed","自动操作已暂停，设置未更改");},
  get PAGE_SETTING_INVALID(){return c3Copy("c3.copy.check-the-setting-and-its-allowed-range","设置格式有误，请检查输入范围");},
  get PAGE_REWARD_KEEP_INVALID(){return c3Copy("c3.copy.check-the-keep-rules-for-format-quantities-and-duplicate-names","请核对保留规则的格式、数量和重复名称");},
  get PAGE_BUDGET_REQUIRED(){return c3Copy("c3.copy.enter-an-amount-for-each-active-budget-protection","请填写已开启保护项的金额");},
  get PAGE_BUDGET_INVALID(){return c3Copy("c3.copy.enter-a-valid-non-negative-whole-amount","请输入有效的非负整数金额");},
  get PAGE_DRONE_UNAVAILABLE(){return c3Copy("c3.copy.the-drone-is-unavailable-and-was-not-enabled","无人机尚未可用，未启用");},
  get PAGE_SELECTION_UNAVAILABLE(){return c3Copy("c3.copy.this-choice-is-unavailable-read-expeditions-again","选择已不可用，请重新读取远征");},
  get PAGE_DRONE_LOCATION_CHANGED(){return c3Copy("c3.copy.the-destination-or-mission-changed-select-the-mission-again","目的地或任务已变化。请重新选择任务。");},
  get PAGE_EQUIPMENT_NOT_OWNED(){return c3Copy("c3.copy.the-selected-item-was-not-found-in-this-account-s-loadout","未在当前账号配装中找到所选装备");},
  get PAGE_EQUIPMENT_NOT_APPLIED(){return c3Copy("c3.kit.notApplied","两次复查都显示配装未变，可以重试");},
  get PAGE_EQUIPMENT_PENDING(){return c3Copy("c3.copy.an-equipment-change-is-awaiting-confirmation-do-not-submit-it-again","已有配装操作等待确认，请勿重复提交");},
  get PAGE_LOADOUT_UNAVAILABLE(){return c3Copy("c3.copy.no-fresh-loadout-state-was-received","未收到新的配装状态");},
  get PAGE_ACTION_REJECTED(){return c3Copy("c3.copy.the-extension-did-not-accept-this-operation","插件未接受此操作");},
  get PAGE_ACTION_TIMEOUT(){return c3Copy("c3.copy.operation-timed-out-verify-the-result","操作等待超时，结果待核对");},
  get CENTER_STORE_TIMEOUT(){return c3Copy("c3.copy.background-read-timed-out-retrying","后台读取超时，正在重试…");},
  get PAGE_SAVE_UNCONFIRMED(){return c3Copy("c3.copy.saving-is-unconfirmed-read-status-to-check","设置保存尚未确认，请读取状态核对");}
 };
 const presetErrors={
  get PAGE_PRESET_NOT_FOUND(){return c3Copy("c3.copy.loadout-preset-not-found","找不到配装方案");},
  get PAGE_PRESET_NAME_INVALID(){return c3Copy("c3.copy.enter-a-valid-preset-name","请输入有效的方案名称");},
  get PAGE_PRESET_LIMIT(){return c3Copy("c3.copy.the-preset-limit-has-been-reached","已达到方案数量上限");},
  get PAGE_PRESET_LOADOUT_INCOMPLETE(){return c3Copy("c3.copy.refresh-loadout-to-get-complete-equipment-details","当前配装数据不完整，请先刷新配装");},
  get PAGE_PRESET_LOADOUT_STALE(){return c3Copy("c3.copy.refresh-loadout-before-using-its-equipment-details","配装数据已过期，请先刷新配装");},
  get PAGE_PRESET_RESTORE_UNAVAILABLE(){return c3Copy("c3.copy.there-is-no-previous-loadout-to-restore","暂无可恢复的上次配装");},
  get PAGE_PRESET_ITEM_UNAVAILABLE(){return c3Copy("c3.copy.some-equipment-required-by-this-preset-is-unavailable","方案所需装备已不可用");},
  get PAGE_PRESET_CAPACITY_UNKNOWN(){return c3Copy("c3.copy.cannot-verify-this-preset-s-resource-needs-yet","暂时无法确认方案的资源需求");},
  get PAGE_PRESET_CAPACITY_INSUFFICIENT(){return c3Copy("c3.copy.the-preset-needs-more-resources-than-are-available","配装方案超出可用资源");},
  get PAGE_PRESET_INTERMEDIATE(){return c3Copy("c3.copy.no-valid-order-for-the-equipment-changes","无法找到可依次完成的换装顺序");},
  get PAGE_PRESET_CHANGED(){return c3Copy("c3.copy.the-preset-has-changed-review-it-again","方案已变化，请重新预览");},
  get PAGE_PRESET_NAME_TAKEN(){return c3Copy("c3.copy.a-preset-with-this-name-already-exists-confirm-replacement","已有同名方案，请确认覆盖");},
  get PAGE_PRESET_GAME_REJECTED(){return c3Copy("c3.copy.the-game-rejected-the-equipment-change","游戏拒绝了配装变更");},
  get PAGE_PRESET_SUGGEST_UNAVAILABLE(){return c3Copy("c3.copy.no-suitable-loadout-found-in-owned-equipment","没有找到可用的已拥有配装");},
  get PAGE_PRESET_POWER_SHORT(){return c3Copy("c3.planShort","现有装备达不到最低能力");},
  get PAGE_PRESET_SUGGEST_LIMIT(){return c3Copy("c3.copy.too-many-equipment-combinations-to-generate-a-suggestion","可组合的装备太多，暂时无法生成建议");},
  get PAGE_ACTION_FAILED(){return c3Copy("c3.copy.equipment-change-failed-check-the-current-status","配装操作失败，请查看状态");},
 };
 Object.defineProperties(errors,Object.getOwnPropertyDescriptors(presetErrors));
 let presetSelection=null,presetDeleteArmed=false,presetListKey='',presetPreviewRead=null,presetPreview=null;
 let suggestionResult=null;
 let suggestionKey='',suggestionAt='',suggestionChoice=null,suggestionAttempt=null,suggestionWasPending=false;
 function clearLoadoutSuggestion(){
  suggestionResult=null;
  el('presetApplySuggestion').hidden=true;
  el('presetApplySuggestion').disabled=true;
  suggestionAttempt=null;
  suggestionChoice=null;
  suggestionWasPending=false;
  setText(el('presetSuggestStatus'),'');
  if(el('presetSuggestName').textContent)el('presetSuggestName').textContent='';
  setText(el('presetSuggestPower'),'');
  if(el('presetSuggestSteps').firstChild)el('presetSuggestSteps').replaceChildren();
 }
 function invalidatePresetPreview(){
  presetPreviewRead=null;
  presetPreview=null;
  if(el('presetSteps').firstChild)el('presetSteps').replaceChildren();
  setText(el('presetStatus'),'');
 }
 let kitGuide;
 function resetPresets(){
  kitGuide?.reset();
  presetSelection=null;
  presetDeleteArmed=false;
  presetListKey='';
  el('presetName').value='';
  el('presetChoices').replaceChildren();
  invalidatePresetPreview();
  clearLoadoutSuggestion();
 }
 const presetDraftName=()=>el('presetName').value.normalize('NFC').trim();
 const willReplacePreset=(name)=>current?.loadout.presets?.some(row=>row.name===name)===true;
 const equipmentDetailKeys={
  "配装方案已停止，游戏拒绝了上一步":"c3.equipment.detail.preset-rejected",
  "配装方案已停止，上一步已确认":"c3.equipment.detail.preset-confirmed-step",
  "游戏返回配装错误":"c3.equipment.detail.game-rejected",
  "游戏配装已确认":"c3.equipment.detail.game-confirmed",
  "当前配装已满足选择":"c3.equipment.detail.already-matches",
  "配装请求已发出，等待游戏确认":"c3.equipment.detail.requested",
  "配装结果未确认，保留端点占用；读取配装后再次核对":"c3.equipment.detail.result-reserved-read",
  "配装结果未确认，端点仍被占用":"c3.equipment.detail.result-reserved",
  "配装操作已排队":"c3.equipment.detail.queued",
  "等待游戏确认方案配装步骤":"c3.equipment.detail.preset-wait-step",
  "游戏已确认方案配装":"c3.equipment.detail.preset-confirmed",
  "当前配装已满足方案":"c3.equipment.detail.preset-matches",
  "配装方案已停止，等待上一步确认":"c3.equipment.detail.preset-wait-confirm",
  "方案切换已排队":"c3.equipment.detail.preset-queued",
 };
 function renderEquipmentOperation(operation){
  const phases={queued:c3Copy("c3.copy.equipment-change-queued","配装已排队"),requested:c3Copy("c3.copy.equipment-change-in-progress","配装处理中"),observed:c3Copy("c3.copy.equipment-change-confirmed","配装已确认"),failed:c3Copy("c3.copy.equipment-change-failed","配装未完成"),partial:c3Copy("c3.copy.equipment-change-partly-completed","配装部分完成"),unconfirmed:c3Copy("c3.copy.equipment-change-unconfirmed","配装结果待确认")};
  const phase=phases[operation?.phase],raw=operation?.details;
  const detail=Object.hasOwn(equipmentDetailKeys,raw)?c3Copy(equipmentDetailKeys[raw],raw):
   errors[raw]||(/^PAGE_[A-Z_]+$/.test(raw)?c3Copy('c3.copy.operation-unconfirmed-read-status-and-logs','操作未确认，请读取状态与日志'):raw);
  setText(el('operation'),[phase,detail].filter(Boolean).join(' · '));
 }
 function presetEquipmentPending(){
  const queue=current?.queue,phase=current?.operation?.phase;
  return ['queued','requested','unconfirmed'].includes(phase)||queue?.active==='page-equip'||queue?.queued?.includes('page-equip');
 }
 function syncPresetControls(){
  const writable=Boolean(canReadPresetPreview()&&!busy);
  const pending=presetEquipmentPending();
  if(pending&&presetSelection&&canReadPresetPreview()){
   if(presetPreviewRead)invalidatePresetPreview();
   setLocalized(el('presetStatus'),()=>errors.PAGE_EQUIPMENT_PENDING);
  }
  const hasLoadout=current?.loadout.available===true;
  const saved=presetSelection?.kind==='saved';
  const restore=presetSelection?.kind==='restore';
  el('presetName').disabled=!writable;
  const name=presetDraftName();
  el('presetSave').disabled=!writable||!hasLoadout||pending||!name;
  setText(el('presetSave'),willReplacePreset(name)?c3Copy("c3.copy.replace-matching-preset","覆盖同名方案"):c3Copy("c3.label.save-current-loadout","保存当前配装"));
  el('presetRestore').hidden=!current?.loadout.canRestore;
  el('presetRestore').disabled=!writable;
  if(el('presetRestore').getAttribute('aria-pressed')!==String(restore))el('presetRestore').setAttribute('aria-pressed',String(restore));
  el('presetDelete').hidden=!saved;
  el('presetDelete').disabled=!writable||pending;
  setText(el('presetDelete'),presetDeleteArmed?c3Copy("c3.copy.confirm-preset-deletion","确认删除方案"):c3Copy("c3.label.delete-preset","删除方案"));
  el('presetApply').disabled=!writable||pending||!presetPreview?.steps?.length||!presetPreview.stamp||!!presetPreview.blocked;
  setText(el('presetApply'),restore?c3Copy("c3.copy.restore-previous-loadout","恢复上次配装"):c3Copy("c3.label.apply-preset","应用方案"));
  for(const row of el('presetChoices').children){
   row.disabled=!writable;
   const pressed=String(saved&&row.value===presetSelection.name);
   if(row.getAttribute('aria-pressed')!==pressed)row.setAttribute('aria-pressed',pressed);
  }
  syncSuggestionControls();
 }
 function renderPresetSteps(steps,list=el('presetSteps')){
  const rows=[];
  for(const step of steps){
   const row=document.createElement('li'),action=document.createElement('small'),name=document.createElement('span');
   action.className='action-label';
   if(step.kind==='hardware')setCopy(action,'c3.label.equip-hardware','更换硬件');
   else if(step.install)setCopy(action,'c3.label.install-software','安装软件');
   else setCopy(action,'c3.label.uninstall-software','卸下软件');
   name.setAttribute('data-language-raw','');
   name.textContent=step.name;
   row.append(action,name);
   rows.push(row);
  }
  list.replaceChildren(...rows);
 }
 function presetStamp(view,selection){
  const {kind,name}=selection;
  return JSON.stringify([view.scope.accountId,view.scope.documentId,view.loadout.at,kind,name,
   kind==='saved'?view.loadout.presets?.find(preset=>preset.name===name)?.updatedAt:(view.loadout.restoreRevision??view.loadout.canRestore)]);
 }
 function canReadPresetPreview(){
  return canPollPanel()&&host.dataset.view==='operations'&&el('loadoutSection').open&&el('loadoutPresetsSection').open&&
   !stale&&current?.allowed&&samePageScope(current.scope,currentScope());
 }
 const suggestionStamp=view=>JSON.stringify([view?.scope.accountId,view?.scope.documentId,view?.loadout.at,view?.loadout.suggestionRevision,view?.loadout.suggestionReady]);
 const canReadLoadoutSuggestion=()=>canReadPresetPreview()&&el('presetSuggestSection').open&&current?.loadout.suggestionReady===true;
 function syncSuggestionControls(){
  const pending=presetEquipmentPending(),ready=canReadLoadoutSuggestion()&&!pending;
  if(!ready&&(suggestionAttempt||suggestionChoice!==null))clearLoadoutSuggestion();
  if(pending&&canReadPresetPreview()&&el('presetSuggestSection').open){
   suggestionWasPending=true;
   setLocalized(el('presetSuggestStatus'),()=>errors.PAGE_EQUIPMENT_PENDING);
  }
  const writable=ready&&!busy&&!suggestionAttempt;
  el('presetBest').disabled=!writable;
  el('presetWeakest').disabled=!writable;
  el('presetPower').disabled=!writable;
  const canApply=!!suggestionResult?.token&&suggestionResult.steps.length>0;
  el('presetApplySuggestion').hidden=!canApply;
  el('presetApplySuggestion').disabled=!canApply||!writable;
  for(const row of el('presetSuggestRoles').children){
   row.disabled=!writable;
   const selected=String(row.value===suggestionChoice);
   if(row.getAttribute('aria-pressed')!==selected)row.setAttribute('aria-pressed',selected);
  }
 }
 function renderLoadoutSuggestion(view){
  if(!el('presetSuggestSection').open)return;
  const at=suggestionStamp(view),roles=view?.loadout.suggestionRoles||[],key=JSON.stringify(roles);
  if(suggestionAt!==at){suggestionAt=at;clearLoadoutSuggestion();}
  if(suggestionKey!==key){
   suggestionKey=key;
   clearLoadoutSuggestion();
   const labels={HACK:['c3.copy.hack','入侵'],SEARCH:['c3.copy.search','搜索'],DECRYPT:['c3.copy.decrypt','解密']};
   el('presetSuggestRoles').replaceChildren(...roles.map(({ability,target},index)=>{
    const button=document.createElement('button'),label=document.createElement('span'),kind=document.createElement('span');
    button.type='button';button.className='choice-option';button.value=String(index);
    if(Object.hasOwn(labels,ability))setCopy(label,...labels[ability]);
    else setText(label,ability);
    kind.setAttribute('data-language-raw','');kind.textContent=target;
    button.append(label,kind);
    return button;
   }));
  }
  const status=el('presetSuggestStatus');
  if(!status.textContent||suggestionWasPending){
   suggestionWasPending=false;
   if(!view?.loadout.suggestionReady)setLocalized(status,()=>errors.PAGE_PRESET_LOADOUT_STALE);
   else if(roles.length)setCopy(status,"c3.copy.choose-a-role-to-compare-equipment-you-own","按用途查看已有装备的搭配建议");
   else setCopy(status,"c3.copy.no-comparable-roles-in-the-current-equipment-data","当前配装数据暂无可比较的用途");
  }
  syncSuggestionControls();
 }
 async function readLoadoutSuggestion(role,choice){
  if(!role||!canReadLoadoutSuggestion()||busy||presetEquipmentPending()||suggestionAttempt)return;
  clearLoadoutSuggestion();
  const power=el('presetPower'),minimum=Number(power.value||1),weak=el('presetWeakest').getAttribute('aria-pressed')==='true';
  if(power.checkValidity?.()===false||!Number.isSafeInteger(minimum)||minimum<0||minimum>99999){power.reportValidity?.();return;}
  if(minimum!==1||weak)role={...role,requiredPower:minimum,strategy:weak?'weakest':'best'};
  suggestionChoice=choice;
  const attempt={scope:current.scope,at:current.loadout.at,revision:current.loadout.suggestionRevision,key:suggestionStamp(current)};
  suggestionAttempt=attempt;
  setCopy(el('presetSuggestStatus'),"c3.copy.calculating-a-loadout-suggestion","正在计算配装建议…");
  syncSuggestionControls();
  const active=()=>suggestionAttempt===attempt&&canReadLoadoutSuggestion()&&suggestionStamp(current)===attempt.key&&!presetEquipmentPending();
  try{
   const result=await client().suggestLoadout(role,attempt.scope,attempt.at,attempt.revision);
   if(!active())return;
   if(result.blocked){setLocalized(el('presetSuggestStatus'),()=>errors[result.blocked]||errors.PAGE_PRESET_SUGGEST_UNAVAILABLE);return;}
   suggestionResult=result;
   el('presetSuggestName').textContent=result.softwareName;
   setCopy(el('presetSuggestPower'),"c3.copy.estimated-power","预计能力：{value1}",{value1:result.power});
   renderPresetSteps(result.steps,el('presetSuggestSteps'));
   if(result.steps.length)setCopy(el('presetSuggestStatus'),"c3.label.suggested-equipment-changes","建议的配装变更");
   else setCopy(el('presetSuggestStatus'),"c3.copy.the-current-loadout-matches-this-suggestion","当前配装已符合建议");
  }catch(error){
   if(active())setLocalized(el('presetSuggestStatus'),()=>errors[error?.code||error?.message]||errors.PAGE_PRESET_SUGGEST_UNAVAILABLE);
  }finally{
   if(suggestionAttempt===attempt){
    if(!active())clearLoadoutSuggestion();
    suggestionAttempt=null;
    renderLoadoutSuggestion(current);
   }
  }
 }
 async function readPresetPreview(){
  if(!canReadPresetPreview()||!presetSelection||busy||presetEquipmentPending())return;
  const selection=presetSelection,scope=current.scope,api=client(),key=presetStamp(current,selection);
  const previous=presetPreviewRead,sameRead=previous?.key===key;
  if(sameRead&&(previous.retryAt===null||Date.now()<previous.retryAt))return;
  const attempt={key,phase:'reading',retryAt:null};
  presetPreviewRead=attempt;
  presetPreview=null;
  renderPresetSteps([]);
  setCopy(el('presetStatus'),"c3.copy.calculating-equipment-changes","正在计算配装变更…");
  syncPresetControls();
  const active=()=>presetPreviewRead===attempt&&canReadPresetPreview()&&!presetEquipmentPending()&&
   samePageScope(scope,current.scope)&&presetSelection===selection&&presetStamp(current,selection)===key;
  try{
   const result=await (selection.kind==='saved'?api.previewLoadoutPreset(selection.name,scope):api.previewLoadoutRestore(scope));
   if(!active())return;
   attempt.phase='ready';
   presetPreview=result;
   const steps=Array.isArray(result?.steps)?result.steps:[];
   renderPresetSteps(steps);
   setLocalized(el('presetStatus'),()=>result?.blocked?(errors[result.blocked]||c3Copy("c3.copy.the-loadout-preset-cannot-be-applied","当前配装方案无法应用")):
    steps.length?c3Copy("c3.copy.these-changes-will-be-applied-in-order","以下变更将按顺序执行"):c3Copy("c3.copy.the-current-loadout-already-matches-this-preset","当前配装已符合方案"));
  }catch(e){
   if(!active())return;
   const code=e?.code||e?.message;
   attempt.phase='failed';
   // Reuse the next visible panel read for one retry. Domain failures wait for new data or a new selection.
   if(!sameRead&&['CENTER_STORE_TIMEOUT','CENTER_STORE_UNAVAILABLE'].includes(code))attempt.retryAt=Date.now()+1000;
   setLocalized(el('presetStatus'),()=>attempt.retryAt===null
    ?(code==='CENTER_STORE_TIMEOUT'?c3Copy("c3.copy.the-loadout-preview-failed-select-the-preset-again","配装方案预览失败，请重新选择"):errors[code]||c3Copy("c3.copy.the-loadout-preview-failed-select-the-preset-again","配装方案预览失败，请重新选择"))
    :c3Copy("c3.copy.reading-failed-temporarily-retrying","读取暂时失败，正在重试…"));
  }
  syncPresetControls();
 }
 function renderLoadoutPresets(view,readPreview=true){
  const rows=view?.loadout?.presets||[];
  const listKey=JSON.stringify(rows.map(preset=>preset.name));
  if(presetListKey!==listKey){
   presetListKey=listKey;
   el('presetChoices').replaceChildren(...rows.map(preset=>{
    const row=document.createElement('button');
    row.className='choice-option';
    row.type='button';
    row.value=preset.name;
    row.setAttribute('data-language-raw','');
    row.textContent=preset.name;
    return row;
   }));
  }
  if((presetSelection?.kind==='saved'&&!rows.some(row=>row.name===presetSelection.name))||
      (presetSelection?.kind==='restore'&&!view?.loadout.canRestore)){
   presetSelection=null;
   presetDeleteArmed=false;
   invalidatePresetPreview();
  }
  if(!presetSelection)setLocalized(el('presetStatus'),()=>!view?c3Copy("c3.copy.loadout-presets-not-read","配装方案未读取"):rows.length?c3Copy("c3.copy.select-a-preset-to-preview-its-changes","选择方案以预览变更"):c3Copy("c3.copy.no-loadout-presets-saved-yet","还没有配装方案"));
  renderLoadoutSuggestion(view);
  if(readPreview)void readPresetPreview();
 }
 function selectPreset(kind,name){
  if(!canReadPresetPreview()||busy)return;
  presetDeleteArmed=false;
  if(presetSelection?.kind===kind&&presetSelection.name===name&&presetPreviewRead?.phase!=='failed'){
   syncPresetControls();
   return;
  }
  presetSelection={kind,name};
  invalidatePresetPreview();
  void readPresetPreview();
  syncPresetControls();
 }
 const choices=new Map();
 const expeditionGoals=kind=>[
  {id:'default',name:c3Copy("c3.copy.use-current-rules","沿用现有规则")},
  {id:'fast',name:c3Copy("c3.copy.prefer-shorter-missions","优先短耗时")},
  {id:'low-risk',name:c3Copy("c3.copy.prefer-lower-risk","优先低风险")},
  {id:'economy',name:c3Copy("c3.copy.prefer-lower-cost","优先省资源")},
  ...(kind==='merc'?[{id:'value',name:c3Copy('c3.mercValue','性价比优先')},{id:'market-highest',name:c3Copy('c3.copy.market-highest','按市场选预算内最高价（不含精英）')}]:[]),
  {id:'sprint',name:kind==='merc'?c3Copy('c3.copy.renown-sprint','冲级周转'):c3Copy('c3.copy.endurance-cycling','低耗周转')}
 ];
 for(const name of ['mercenary','destination','mercGoal','droneGoal','droneLocation','droneMission'])choices.set(name,createInlineChoice(el(name),el(name+'Choices'),()=>{for(const choice of choices.values())choice.close?.();}));
 shadow.addEventListener('click',event=>{for(const [name,choice]of choices)if(!event.composedPath().includes(el(name))&&!event.composedPath().includes(el(name+'Choices')))choice.close?.();});
 function options(control,items,empty,group){choices.get(control.id).set(items,empty,group);}
 for(const kind of ['merc','drone'])options(el(kind+'Goal'),expeditionGoals(kind));
 function createEquipmentList(control, list, emptyState) {
  const cards = new Map();
  let previousIds = [], items = [], previousGroup, lastLocale = null;
  const outlines = {
   CPU:'M6 6h12v12H6z M9 9h6v6H9z M9 3v3m6-3v3m-6 12v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3',
   GPU:'M3 6h18v11H3z M3 8H1v11m6-2v2h8v-2 M9 9a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5m7 0a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5',
   RAM:'M2 7h20v10h-8l-2-2-2 2H2z M6 10h3v3H6zm9 0h3v3h-3z M5 17v2m3-2v2m8-2v2m3-2v2',
   PSU:'M4 4h16v16H4z M13 7l-4 6h4l-2 4 5-6h-4z',
   HACK:'M3 5h18v14H3z M6 9l3 3-3 3m6 0h5',
   DECRYPT:'M5 11h14v9H5z M9 11V7a3 3 0 1 1 6 0m-3 7v3',
   SEARCH:'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12m4.5 10.5L20 20',
   VIEW:'M2 12q10-13 20 0-10 13-20 0zm10-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
   LOAD:'M4 15v5h16v-5 M12 4v11m-4-4 4 4 4-4',
   other:'M3 5h18v14H3z M3 9h18m-14 4h4m-4 3h8',
  };
  function updateIcon(card, item) {
   const type = control.id === 'hardware' ? item.category : item.functions?.[0]?.type;
   const outline = Object.hasOwn(outlines,type) ? outlines[type] : outlines.other;
   const imageUrl = item.image || '';
   if (card.outline === outline && card.imageUrl === imageUrl) return;
   card.outline = outline;
   card.imageUrl = imageUrl;
   const ns = 'http://www.w3.org/2000/svg';
   const fallback = document.createElementNS(ns,'svg');
   fallback.setAttribute('viewBox','0 0 24 24');
   const path = document.createElementNS(ns,'path');
   for (const [name,value] of Object.entries({d:outline,fill:'none',stroke:'currentColor','stroke-width':'1.5','stroke-linecap':'round','stroke-linejoin':'round'})) path.setAttribute(name,value);
   fallback.append(path);
   card.icon.replaceChildren(fallback);
   if (!imageUrl) return;
   const image = document.createElement('img');
   image.alt = '';
   image.referrerPolicy = 'no-referrer';
   image.loading = 'lazy';
   image.decoding = 'async';
   // Keep the image in layout at zero opacity so lazy loading can start when the card is visible.
   image.style.opacity = '0';
   image.addEventListener('load',() => { image.style.opacity = '1'; fallback.style.visibility = 'hidden'; },{once:true});
   image.addEventListener('error',() => image.remove(),{once:true});
   image.src = imageUrl;
   card.icon.append(image);
  }
  const apply = () => {
   for (const [id, card] of cards) {
    const pressed = String(id === control.value);
    if (card.button.getAttribute('aria-pressed') !== pressed) card.button.setAttribute('aria-pressed', pressed);
    if (card.button.disabled !== control.disabled) card.button.disabled = control.disabled;
   }
  };
  list.addEventListener('click', event => {
   const button = event.target.closest('[data-equipment-id]');
   if (control.disabled || !button || cards.get(button.value)?.button !== button || control.value === button.value) return;
   control.value = button.value;
   apply();
   control.dispatchEvent(new Event('change', {bubbles:true}));
  });
  list.addEventListener('keydown', event => {
   if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
   const row = event.target.closest('[data-equipment-id]');
   const index = previousIds.indexOf(row?.value);
   if (index < 0 || control.disabled) return;
   const last = previousIds.length - 1;
   const target = {Home:0, End:last, ArrowUp:Math.max(0,index-1), ArrowDown:Math.min(last,index+1)}[event.key];
   event.preventDefault();
   cards.get(previousIds[target]).button.focus();
  });
  function createCard(id) {
   const button = document.createElement('button');
   button.type = 'button';
   button.value = id;
   button.dataset.equipmentId = id;
   button.dataset.value = id;
   button.className = 'equipment-card';
   const icon = document.createElement('span');
   icon.className = 'equipment-icon';
   icon.setAttribute('aria-hidden','true');
   const copy = document.createElement('span');
   copy.className = 'equipment-copy';
   const name = document.createElement('span');
   name.className = 'equipment-name';
   name.setAttribute('data-language-raw','');
   const details = document.createElement('span');
   details.className = 'equipment-metrics';
   const installed = document.createElement('span');
   installed.className = 'equipment-badge';
   setCopy(installed,'c3.copy.installed','已安装');
   copy.append(name, details);
   button.append(icon, copy, installed);
   return {button, icon, name, details, installed, metricsKey:''};
  }
  function updateCard(card, item) {
   updateIcon(card,item);
   if (card.name.textContent !== item.name) card.name.textContent = item.name;
   const hidden = item.installed !== true;
   if (card.installed.hidden !== hidden) card.installed.hidden = hidden;
   const values = control.id === 'hardware' ? item.stats || [] : item.functions || [];
   const key = JSON.stringify([formatTag('zh-CN'),values]);
   if (key === card.metricsKey) return;
   card.metricsKey = key;
   const text = (value, unit) => Number.isFinite(value) ? value + (unit ? ' ' + unit : '') : '—';
   const lines = values.map(row => control.id === 'hardware'
    ? equipmentLabel(row,'hardware') + ' ' + text(row.value,row.unit)
    : row.type + ' ' + (row.min === null && row.max === null ? '—' : text(row.min) + '–' + text(row.max)));
   if (!lines.length) lines.push(control.id === 'hardware' ? c3Copy("c3.copy.parameters-not-read","参数未读取") : c3Copy("c3.copy.ability-parameters-not-read","功能参数未读取"));
   card.details.replaceChildren(...lines.map(line => {
    const metric = document.createElement('span');
    setText(metric,line);
    return metric;
   }));
  }
  return {
   sync: apply,
   set(next, empty, group) {
    if (group !== previousGroup) {
     previousGroup = group;
     list.scrollTop = 0;
    }
    if (items !== next || lastLocale !== formatTag('zh-CN')) {
     lastLocale = formatTag('zh-CN');
     items = next;
     const ids = [...new Set(items.map(item => item.id))];
     const retained = new Set(ids);
     for (const [id, card] of cards) {
      if (!retained.has(id)) { card.button.remove(); cards.delete(id); }
     }
     for (const item of items) {
      if (!cards.has(item.id)) cards.set(item.id, createCard(item.id));
      updateCard(cards.get(item.id), item);
     }
     if (ids.length !== previousIds.length || ids.some((id,index) => id !== previousIds[index])) {
      for (const [index, id] of ids.entries()) {
       const button = cards.get(id).button;
       if (list.children[index] !== button) list.insertBefore(button, list.children[index] || null);
      }
      previousIds = ids;
     }
    }
    if (!cards.has(control.value)) control.value = items.find(item => item.installed)?.id ?? items[0]?.id ?? '';
    const hasItems = items.length > 0;
    if (list.hidden !== !hasItems) list.hidden = !hasItems;
    if (emptyState.hidden !== hasItems) emptyState.hidden = hasItems;
    if (!items.length) setText(emptyState, empty);
    apply();
   },
  };
 }
 for (const name of ['hardware','software']) {
  choices.set(name, createEquipmentList(el(name),el(name+'Choices'),el(name+'Empty')));
 }
 const loadoutFilter={hardware:'CPU',software:'HACK'},filterKeys={hardware:'',software:''},typeSelection={hardware:new Map(),software:new Map()};
 const softwareKinds=['HACK','DECRYPT','SEARCH','VIEW','LOAD'],softwareLabels={get HACK(){return c3Copy("c3.copy.hack","入侵");},
  get DECRYPT(){return c3Copy("c3.copy.decrypt","解密");},
  get SEARCH(){return c3Copy("c3.copy.search","搜索");},
  get VIEW(){return c3Copy("c3.copy.view","查看");},
  get LOAD(){return c3Copy("c3.copy.load","加载");},
  get OTHER(){return c3Copy("c3.copy.other","其他");}};
 function renderLoadout(view){
  const hardware=view?.loadout?.hardware||[],software=view?.loadout?.software||[];
  const kinds={hardware:['CPU','GPU','RAM','PSU',...(hardware.some(x=>!['CPU','GPU','RAM','PSU'].includes(x.category))?['OTHER']:[])],software:[...softwareKinds,...(software.some(x=>!x.functions?.length||x.functions.some(f=>!softwareKinds.includes(f.type)))?['OTHER']:[])]};
  for(const kind of ['hardware','software']){
   if(!kinds[kind].includes(loadoutFilter[kind]))loadoutFilter[kind]=kinds[kind][0]||'';
   const group=el(kind+'Types'),key=JSON.stringify([formatTag('zh-CN'),kinds[kind]]);
   if(filterKeys[kind]!==key){filterKeys[kind]=key;group.replaceChildren();for(const type of kinds[kind]){const button=document.createElement('button');button.type='button';button.dataset.loadoutType=type;setText(button,kind==='software'?softwareLabels[type]:type==='OTHER'?c3Copy("c3.copy.other","其他"):type);group.append(button);}}
   for(const button of group.children){const pressed=String(button.dataset.loadoutType===loadoutFilter[kind]);if(button.getAttribute('aria-pressed')!==pressed)button.setAttribute('aria-pressed',pressed);}
  }
  const rows={hardware:hardware.filter(x=>loadoutFilter.hardware==='OTHER'?!['CPU','GPU','RAM','PSU'].includes(x.category):x.category===loadoutFilter.hardware),software:software.filter(x=>loadoutFilter.software==='OTHER'?!x.functions?.length||x.functions.some(f=>!softwareKinds.includes(f.type)):x.functions?.some(f=>f.type===loadoutFilter.software))};
  for(const kind of ['hardware','software']){options(el(kind),rows[kind],rows[kind].length?'':view?.loadout?.available?c3Copy("c3.copy.no-items-in-this-category","此类装备为空"):c3Copy("c3.label.not-read","未读取"),loadoutFilter[kind]);const selected=typeSelection[kind].get(loadoutFilter[kind]);if(selected&&rows[kind].some(x=>x.id===selected)){el(kind).value=selected;choices.get(kind).sync();}else if(selected)typeSelection[kind].delete(loadoutFilter[kind]);}
  renderEquipment(view);
 }
 let hardwareKey='',softwareKey='',equipmentScope='',hardwareScope='';
 function equipmentLabel(row,kind){
  const prefix=kind==='resource'?'c3.resources.':'c3.hardware.';
  return c3Copy(prefix+row.key,row.label);
 }
 const resourceNumber=value=>Number.isFinite(value)?String(value):'—';
 function renderResourceRows(parent,readings,isDemand=false){
  const list=document.createElement('div');list.className='resource-rows';
  for(const reading of readings){
   const row=document.createElement('div');row.className='resource-row';
   const label=document.createElement('span');label.className='resource-label';setText(label,equipmentLabel(reading,'resource'));
   const track=document.createElement('div');track.className='resource-track';track.setAttribute('aria-hidden','true');
   const value=document.createElement('span');value.className='resource-value';
   const unit=reading.unit?' '+reading.unit:'';
   const base=isDemand?reading.min:reading.used;
   const peak=isDemand?reading.max:reading.used;
   const capacity=reading.capacity;
   const range=isDemand&&Number.isFinite(base)&&base===peak?resourceNumber(base):resourceNumber(base)+(isDemand?'–':' / ')+resourceNumber(isDemand?peak:capacity);
   value.textContent=range+unit;
   if(isDemand&&Number.isFinite(reading.allocated)){
    const allocated=document.createElement('small');setText(allocated,c3Copy("c3.copy.current","当前 {value1}{value2}",{value1:resourceNumber(reading.allocated),value2:unit}));value.append(allocated);
   }
   const known=Number.isFinite(capacity)&&capacity>0&&(Number.isFinite(base)||Number.isFinite(peak));
   const ratio=known?(Number.isFinite(peak)?peak:base)/capacity:null;
   track.dataset.level=ratio===null?'unknown':ratio>=.95?'full':ratio>=.8?'high':'normal';
   if(known){
    const fill=(amount,className)=>{const band=document.createElement('span');band.className=className;band.style.width=100*Math.min(1,Math.max(0,amount/capacity))+'%';track.append(band);};
    if(isDemand&&Number.isFinite(peak))fill(peak,'resource-range');
    if(Number.isFinite(base))fill(base,'resource-base');
   }
   row.append(label,track,value);list.append(row);
  }
  parent.append(list);
 }
 function renderEquipment(view){
  const hardware=view?.loadout?.hardware||[],software=view?.loadout?.software||[],selected=hardware.find(x=>x.id===el('hardware').value),installed=selected&&hardware.find(x=>x.installed&&x.category===selected.category),program=software.find(x=>x.id===el('software').value);
  const capacity=new Map((view?.loadout?.resources||[]).map(row=>[row.key,row.capacity]));
  const demands=program?.demands?.map(row=>({...row,capacity:capacity.get(row.key),allocated:program.installed?row.allocated:null}));
  const tag=formatTag('zh-CN'),hwKey=JSON.stringify([tag,view?.scope,selected,installed]),swKey=JSON.stringify([tag,view?.scope,program,demands]),scopeKey=JSON.stringify(view?.scope);if(hwKey===hardwareKey&&swKey===softwareKey)return;const keepResources=scopeKey===equipmentScope&&el('softwareInfo').querySelector('details')?.open===true;equipmentScope=scopeKey;
  const element=(tag,value)=>{const node=document.createElement(tag);if(value!==undefined)setText(node,value);return node;};
  const number=value=>Number.isFinite(value)?String(value):'—';
  function table(parent,headers,rows){if(!rows.length)return;const node=element('table');node.className='equipment-stats'+(parent.id==='hardwareInfo'?' hardware-comparison':'');const head=element('thead'),heading=element('tr');for(const name of headers)heading.append(element('th',name));head.append(heading);const body=element('tbody');for(const values of rows){const row=element('tr');for(const value of values)row.append(element('td',value));body.append(row);}node.append(head,body);parent.append(node);}
  function metadata(parent,item){if(!item)return;const name=String(item.name||'').toLowerCase(),line=[item.manufacturer,item.version].filter(value=>value&&!name.includes(String(value).toLowerCase())).join(' · ');if(line){const node=element('small',line);node.setAttribute('data-language-raw','');parent.append(node);}}
  if (hwKey !== hardwareKey) {
   hardwareKey = hwKey;
   const holder = el('hardwareInfo');
   const open = scopeKey === hardwareScope && holder.querySelector('details')?.open === true;
   hardwareScope = scopeKey;
   holder.replaceChildren();
   if (selected && installed && selected.id !== installed.id) {
    const current = new Map((installed.stats || []).map(row => [row.key,row]));
    const candidate = new Map((selected.stats || []).map(row => [row.key,row]));
    const keys = new Set([...current.keys(), ...candidate.keys()]);
    if (keys.size) {
     const details = element('details');
     details.className = 'ops-subsection';
     details.open = open;
     details.append(element('summary',c3Copy("c3.copy.compare-with-installed-hardware","对比当前硬件")));
     table(details,[c3Copy("c3.copy.parameter","参数"),c3Copy("c3.copy.current-2","当前"),c3Copy("c3.copy.selected","所选")], [...keys].map(key => {
      const measurement = candidate.get(key) || current.get(key);
      return [equipmentLabel(measurement,'hardware') + (measurement.unit ? ' · ' + measurement.unit : ''), number(current.get(key)?.value), number(candidate.get(key)?.value)];
     }));
     holder.append(details);
    }
   }
  }
  if (swKey !== softwareKey) {
   softwareKey = swKey;
   const holder = el('softwareInfo');
   holder.replaceChildren();
   if (program) {
    metadata(holder,program);
    if (demands?.length) {
     const details = element('details');
     details.className = 'ops-subsection';
     details.open = keepResources;
     details.append(element('summary',c3Copy("c3.copy.resources","资源需求")));
     renderResourceRows(details,demands,true);
     holder.append(details);
    }
   }
  }
 }

 let resourceKey = '', resourceScope = '';
 function renderSystemUsage(view) {
  const scope = JSON.stringify(view?.scope);
  if (scope !== resourceScope) {
   if (resourceScope) el('systemOverview').open = false;
   resourceScope = scope;
  }
  const rows = view?.loadout?.resources || [];
  const key = JSON.stringify([formatTag('zh-CN'),scope,rows]);
  if (key === resourceKey) return;
  resourceKey = key;
  const mount = el('systemUsage');
  mount.replaceChildren();
  if (!rows.length) {
   const empty = document.createElement('p');
   empty.className = 'equipment-empty';
   setText(empty,c3Copy("c3.copy.no-resource-data","暂无资源数据"));
   mount.append(empty);
   return;
  }
  renderResourceRows(mount,rows);
 }
 const savedExpeditionDrafts={merc:null,drone:null};
 let rejectedDroneLocationScope=null;
 const expeditionFields={
  merc:{mercInterval:'checkIntervalMinutes',mercEnabled:'enabled',mercClaim:'autoClaim',mercDecide:'autoDecide',mercManualEvents:'decideWhenManual',
   mercInsurance:'hasInsurance',mercAutoInsurance:'autoInsurance',mercUsol:'autoChooseUsolFirst',mercCheapest:'autoChooseMerc',mercIgnoreElite:'ignoreEliteMerc',
   mercGoal:'goal',mercenary:'mercenaryId',destination:'locationConfigId',
   mercSmartBudget:'smartBudgetEnabled',mercCostLimit:'applyMercCostLimiter',maxCost:'maxMercCost',mercBalanceGuard:'pauseBelowCredits',minCredits:'minCredits',
   mercWeights:'decisionWeightsEnabled',mercLootWeight:'lootWeight',mercRiskWeight:'riskWeight',mercVeterans:'getRidOfVeterans'},
  drone:{droneEnabled:'enabled',dronePaused:'paused',droneClaim:'autoClaim',droneDecide:'autoDecide',droneManualEvents:'decideWhenManual',
   droneAuto:'autoChooseLocation',droneGoal:'goal',droneCharge:'fullChargeOnly',
   droneLocation:'locationConfigId',droneMission:'missionId',droneRepair:'repairEnabled',droneRepairFail:'pauseOnRepairFail',
   droneDurability:'repairDurabilityThreshold',droneTarget:'repairTarget',droneBattery:'lowBatteryThreshold',droneLowBattery:'repairOnLowBattery',
   droneWeights:'decisionWeightsEnabled',droneLoot:'lootWeight',droneRisk:'riskWeight'}
 };
 function expeditionPatch(kind){
  const baseline=savedExpeditionDrafts[kind],patch={};
  if(!baseline)return patch;
  for(const [id,key] of Object.entries(expeditionFields[kind])){
   const field=el(id),prior=baseline[id];
   if(typeof prior==='boolean'){
    if(field.checked!==prior)patch[key]=field.checked;
   }else if(field.value!==prior){
    if(field.type!=='number')patch[key]=field.value||null;
    else if(field.value===''||prior===''||field.valueAsNumber!==Number(prior))patch[key]=field.valueAsNumber;
   }
  }
  if(kind==='merc'){
   const enabling=patch.enabled===true;
   for(const [id,amount] of [['mercCostLimit','maxCost'],['mercBalanceGuard','minCredits']]){
    const guard=expeditionFields.merc[id],key=expeditionFields.merc[amount],checked=el(id).checked;
    if(enabling)patch[guard]=checked;
    if(!checked)delete patch[key];
    else if((enabling||patch[guard]===true)&&el(amount).value!=='')patch[key]=el(amount).valueAsNumber;
   }
  }
  return patch;
 }
 function expeditionDraftChanged(saved) {
  return Object.entries(saved).some(([id,value])=>{
   const field=el(id);
   if(typeof value==='boolean')return field.checked!==value;
   if(field.type==='number'&&field.value!==''&&value!=='')return field.valueAsNumber!==Number(value);
   return field.value!==value;
  });
 }
 function savedExpeditionStatus(settings){
  if(!settings)return {tone:'unknown',text:c3Copy("c3.label.not-read","未读取")};
  if(typeof settings.enabled!=='boolean')return {tone:'unknown',text:c3Copy("c3.copy.not-set","未设置")};
  if(settings.enabled===false)return {tone:'off',text:c3Copy("c3.copy.saved-off","已保存：关闭")};
  return settings.paused===true?{tone:'paused',text:c3Copy("c3.copy.saved-paused","已保存：暂停")}:{tone:'enabled',text:c3Copy("c3.copy.saved-on","已保存：开启")};
 }
 function renderExpeditionState() {
  for(const [kind,settings,dirty] of [['merc',current?.merc,dirtyMerc],['drone',current?.drone,dirtyDrone]]) {
   const saved=el(kind+'Saved'),state=savedExpeditionStatus(settings);
   if(saved.dataset.tone!==state.tone)saved.dataset.tone=state.tone;
   saved.dataset.dirty=String(dirty);
   setText(saved,dirty?c3Copy('c3.ops.unsaved','未保存')+' · '+state.text:state.text);
   if(dirty)setCopy(el(kind+'Dirty'),"c3.copy.unsaved-changes","有未保存修改");
   else setText(el(kind+'Dirty'),'');
   setText(el(kind+'Dispatch'),current?c3Copy('workflow.dispatch.label','出动状态：{status}',{status:dispatchStatus(kind,current)}):'');
  }
 }
 function setExpeditionDirty(kind,dirty) {
  if(kind==='merc')dirtyMerc=dirty;
  else dirtyDrone=dirty;
 }
 function markExpeditionDraft(kind) {
  if(!current||stale||!savedExpeditionDrafts[kind])return;
  setExpeditionDirty(kind,expeditionDraftChanged(savedExpeditionDrafts[kind]));
  renderExpeditionState();
 }
 function dispatchStatus(kind,view){
  const settings=view?.[kind], queue=view?.queue;
  const evidence=view?.dispatch?.drone, drone=kind==='drone';
  if(drone&&evidence?.confirmed)return c3Copy('popup.droneLaunchConfirmedRefreshing','游戏已确认出动，等待刷新任务详情');
  if(drone&&evidence?.unconfirmed)return c3Copy('popup.droneOutcomeUnconfirmed','无人机操作结果待确认');
  if(drone?evidence?.flight:view?.dispatch?.mercFlight)return c3Copy('workflow.dispatch.flight','上次游戏读数确认远征在途');
  if(stale)return c3Copy('workflow.dispatch.unconfirmed','尚未确认出动');
  if(settings?.enabled===false)return c3Copy('workflow.dispatch.off','自动派遣已关闭');
  if(settings?.paused===true||view?.allowed===false)return c3Copy('workflow.dispatch.paused','自动派遣已暂停');
  if(!settings?.enabled)return c3Copy('workflow.dispatch.unconfirmed','尚未确认出动');
  if(!drone&&queue?.blocked==='mercenary-launch-unconfirmed')return c3Copy('c3.status.event.mercenary-launch-unconfirmed','雇佣兵派遣结果待核对，等待游戏确认');
  if(!drone&&view.mercRetryAt>Date.now())return c3Copy('c3.copy.insufficient-credits-next-check','余额不足，下次检查：{value1}',{value1:date(view.mercRetryAt)});
  if(drone&&evidence?.none)return c3Copy('workflow.dispatch.noDrone','上次游戏读数没有无人机');
  if(drone&&evidence?.repair)return c3Copy('workflow.dispatch.repair','等待维修');
  if(drone&&evidence?.charging?.target)return c3Copy('workflow.dispatch.chargeNeeded','等待充电 · 当前 {current}，任务需要 {target}',evidence.charging);
  if(drone&&evidence?.charging)return c3Copy('workflow.dispatch.charging','等待充电（{current}/{max}）',evidence.charging);
  const owner=drone?'auto-drone':'auto-send';
  if(queue?.active===owner&&!queue.blocked)return c3Copy('workflow.dispatch.checking','正在检查派遣条件');
  if(queue?.active||queue?.blocked||queue?.queued?.length)return c3Copy('workflow.dispatch.waitQueue','等待当前操作结束');
  if(!drone&&view.readStatus?.coreMercenaries==='unread'&&view.readStatus?.usolMercenaries==='unread')
   return c3Copy('workflow.dispatch.waitRoster','等待远征名单');
  return c3Copy('workflow.dispatch.waitCheck','等待下一次派遣检查');
 }
 function renderDroneDestinations(view) {
  const location=el('droneLocation'),mission=el('droneMission');
  const locations=view?.droneLocations||[],missions=locations.find(row=>row.id===location.value)?.missions||[];
  const withSelected=(items,value)=>value&&!items.some(row=>row.id===value)?[{id:value,name:c3Copy("c3.copy.saved-choice-is-awaiting-current-data","已保存的选择暂未读到")},...items]:items;
  options(location,withSelected(locations,location.value),c3Copy("c3.copy.use-extension-selection-rules","按插件规则选择"));
  options(mission,withSelected(missions,mission.value),c3Copy("c3.copy.default-mission-at-this-destination","该地默认任务"));
 }
 function renderMercChoices(view) {
  for(const [field,items,key,fallback] of [
   ['mercenary',view.mercenaries,'c3.copy.automatic-selection','自动选择'],
   ['destination',view.locations,'c3.copy.use-extension-selection-rules','按插件规则选择'],
  ]){
   const control=el(field),id=control.value;
   const rows=id&&!items.some(item=>item.id===id)
    ?[{id,name:c3Copy('c3.copy.saved-choice-is-awaiting-current-data','已保存的选择暂未读到')},...items]:items;
   options(control,rows,c3Copy(key,fallback));
  }
 }
 function renderExpeditionSettings(view) {
  const {merc,drone}=view;
  const mercDecisions=globalThis.Cor3ExpeditionPriority.normalizeDecisionPriority(merc);
  const droneRules=globalThis.Cor3ExpeditionPriority.normalizeDronePriority(drone);
  const droneDecisions=globalThis.Cor3ExpeditionPriority.normalizeDecisionPriority(drone);
  const savedChoice=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(id)?id:'';
  const saved={
   merc:{
    mercInterval:String(merc.checkIntervalMinutes||30),
    mercEnabled:merc.enabled===true,
    mercClaim:merc.autoClaim!==false,
    mercDecide:merc.autoDecide!==false,
    mercManualEvents:merc.decideWhenManual===true,
    mercInsurance:merc.hasInsurance===true,mercAutoInsurance:merc.autoInsurance===true,
    mercUsol:merc.autoChooseUsolFirst!==false,
    mercCheapest:merc.autoChooseMerc===true,
    mercIgnoreElite:merc.ignoreEliteMerc===true,
    mercGoal:['market-highest','value'].includes(merc.goal)?merc.goal:globalThis.Cor3ExpeditionGoals?.normalize(merc.goal)||'default',
    mercenary:savedChoice(merc.mercenaryId),
    destination:savedChoice(merc.locationConfigId),
    mercSmartBudget:merc.smartBudgetEnabled===true,
    mercCostLimit:typeof merc.applyMercCostLimiter==='boolean'?merc.applyMercCostLimiter:merc.enabled!==true,
    mercBalanceGuard:typeof merc.pauseBelowCredits==='boolean'?merc.pauseBelowCredits:merc.enabled!==true,
    maxCost:Number.isSafeInteger(merc.maxMercCost)?String(merc.maxMercCost):'',
    minCredits:Number.isSafeInteger(merc.minCredits)?String(merc.minCredits):'',
    mercWeights:mercDecisions.decisionWeightsEnabled,
    mercLootWeight:String(mercDecisions.lootWeight),
    mercRiskWeight:String(mercDecisions.riskWeight),
    mercVeterans:mercDecisions.getRidOfVeterans
   },
   drone:{
    droneEnabled:drone.enabled===true,
    dronePaused:drone.paused===true,
    droneAuto:droneRules.autoChooseLocation,
    droneGoal:droneRules.goal,
    droneClaim:droneRules.autoClaim,
    droneDecide:droneRules.autoDecide,
    droneManualEvents:droneRules.decideWhenManual===true,
    droneCharge:droneRules.fullChargeOnly,
    droneLocation:savedChoice(droneRules.locationConfigId),
    droneMission:savedChoice(droneRules.missionId),
    droneRepair:drone.repairEnabled===true,
    droneRepairFail:droneRules.pauseOnRepairFail,
    droneLowBattery:droneRules.repairOnLowBattery,
    droneDurability:String(droneRules.repairDurabilityThreshold),
    droneTarget:String(droneRules.repairTarget??100),
    droneBattery:String(droneRules.lowBatteryThreshold),
    droneWeights:droneDecisions.decisionWeightsEnabled,
    droneLoot:String(droneDecisions.lootWeight),
    droneRisk:String(droneDecisions.riskWeight)
   }
  };
  for(const [kind,fields] of Object.entries(saved)){
   if(kind==='drone'&&rejectedDroneLocationScope){
    if(samePageScope(view.scope,rejectedDroneLocationScope)&&savedExpeditionDrafts.drone){
     for(const key of ['droneLocation','droneMission']){
      savedExpeditionDrafts.drone[key]=fields[key];
      el(key).value=fields[key];
     }
     setExpeditionDirty(kind,expeditionDraftChanged(savedExpeditionDrafts.drone));
    }
    rejectedDroneLocationScope=null;
   }
   if((kind==='merc'?dirtyMerc:dirtyDrone)&&expeditionDraftChanged(fields)&&expeditionDraftChanged(savedExpeditionDrafts[kind]||fields))continue;
   savedExpeditionDrafts[kind]=fields;
   setExpeditionDirty(kind,false);
   for(const [id,value] of Object.entries(fields)){
    const field=el(id),key=typeof value==='boolean'?'checked':'value';
    if(field[key]!==value)field[key]=value;
   }
  }
  renderMercChoices(view);
  renderDroneDestinations(view);
 }
 function syncMercSettings(write){
  for(const id of ['mercCheapest','mercIgnoreElite'])el(id).disabled=!write||el('mercGoal').value==='market-highest';
  el('mercValueHelp').hidden=el('mercGoal').value!=='value';
  el('mercAutoHelp').hidden=!el('mercAutoInsurance').checked;
  el('mercFixedCover').hidden=el('mercAutoInsurance').checked;
  el('mercInsurance').disabled=!write||el('mercAutoInsurance').checked;
  el('mercSprintHint').hidden=el('mercGoal').value!=='sprint';
  el('maxCost').disabled=!write||!el('mercCostLimit').checked;
  el('minCredits').disabled=!write||!el('mercBalanceGuard').checked;
  el('mercManualEvents').disabled=!write||!el('mercDecide').checked;
  const decisionWeights=write&&el('mercWeights').checked;
  el('mercLootWeight').disabled=!decisionWeights;
  el('mercRiskWeight').disabled=!decisionWeights;
 }
 function repairSettingsValid(show){
  const target=el('droneTarget'),threshold=el('droneDurability');
  const desired=Number(target.value),start=Number(threshold.value);
  const valid=Number.isInteger(desired)&&Number.isInteger(start)&&start>=1&&start<desired&&desired<=100;
  const warning=el('droneTargetWarning');
  warning.hidden=valid||!show;
  target.setAttribute('aria-invalid',String(!warning.hidden));
  threshold.setAttribute('aria-invalid',String(!warning.hidden));
  return valid;
 }
 function syncDroneSettings(write){
  const choose=el('droneAuto').checked,repair=el('droneRepair').checked,decide=el('droneDecide').checked;
  el('droneAutoChoices').hidden=!choose;
  el('droneManualChoices').hidden=choose;
  el('droneGoal').disabled=!write||!choose;
  const sprint=el('droneGoal').value==='sprint';
  el('droneGoalHint').hidden=sprint;
  el('droneSprintHint').hidden=!sprint;
  el('droneLocation').disabled=!write||choose;
  el('droneMission').disabled=!write||choose||!el('droneLocation').value;
  for(const id of ['droneRepairFail','droneDurability','droneTarget','droneLowBattery'])el(id).disabled=!write||!repair;
  el('droneBattery').disabled=!write||!repair||!el('droneLowBattery').checked;
  if(!repair||!savedExpeditionDrafts.drone)el('droneTargetWarning').hidden=true;
  el('droneManualEvents').disabled=!write||!decide;
  el('droneWeights').disabled=!write||!decide;
  for(const id of ['droneLoot','droneRisk'])el(id).disabled=!write||!decide||!el('droneWeights').checked;
 }
 function enabled(){
  kitGuide?.update();
  const write=!!current?.allowed&&!busy&&!stale;
  shadow.querySelectorAll('[data-refresh],#autoMarket,#autoReload,#autoSellRewardSpace,[data-job-type],#equipHardware,#equipSoftware,#unequipSoftware,#saveMerc,#saveDrone').forEach(x=>x.disabled=!write);
  el('rewardKeepRules').disabled=!write;
  el('rewardSaleTiers').disabled=!write;
  el('rewardSalePrice').disabled=!write;
  el('saveRewardSalePrice').disabled=!write||!dirtyRewardSalePrice;
  el('saveRewardKeepRules').disabled=!write||!dirtyRewardKeep;
  el('mercForm').disabled=!write;
  syncMercSettings(write);
  el('droneForm').disabled=!write;
  syncDroneSettings(write);
  el('hardware').disabled=stale||!current?.loadout.available;
  el('software').disabled=stale||!current?.loadout.available;
  el('droneEnabled').disabled=!write||(!current?.droneAvailable&&!el('droneEnabled').checked);
  el('state').disabled=busy;
  const running=globalThis.Cor3JobBatchFactory?.isActivePhase(current?.jobs?.batch?.phase);
  const reason=runDisabledReason({current,stale,busy,running});
  el('runJobs').hidden=!!running&&!!current?.allowed&&!stale;
  el('runJobs').disabled=!!reason||!!running;
  setText(el('runJobsReason'),reason);
  el('stopJobs').hidden=!running;
  el('stopJobs').disabled=!write||current?.jobs?.batch?.phase==='cancelling';
  for(const choice of choices.values())choice.sync();
  const hw=current?.loadout?.hardware?.find(x=>x.id===el('hardware').value);
  const sw=current?.loadout?.software?.find(x=>x.id===el('software').value);
  const pending=['queued','requested','unconfirmed'].includes(current?.operation?.phase);
  el('equipHardware').disabled=!write||pending||!hw||hw.installed===true;
  el('equipSoftware').disabled=!write||pending||!sw||sw.installed===true;
  el('unequipSoftware').disabled=!write||pending||sw?.installed!==true;
  el('equipHardware').hidden=!hw||hw.installed===true;
  el('equipSoftware').hidden=!sw||sw.installed===true;
  el('unequipSoftware').hidden=!sw||sw.installed!==true;
  syncPresetControls();
  renderExpeditionState();
 }
 function runDisabledReason({current,stale,busy,running}){
  if(stale||!current)return c3Copy("c3.copy.waiting-for-account-verification","确认账号后可运行");
  if(!current.allowed)return c3Copy("c3.copy.available-when-automation-resumes","恢复自动操作后可运行");
  if(busy)return c3Copy("c3.copy.confirming-your-last-request","正在确认刚才的请求");
  if(running)return '';
  const executor=current.jobs?.executor;
  if(executor==='active'||executor==='queued')return c3Copy("c3.copy.a-market-batch-is-already-queued-or-running","已有一轮市场任务，请查看进度");
  return executor==='idle'?'':c3Copy("c3.copy.checking-market-batch-status","正在核对市场任务状态");
 }
 function jobProgress(batch){
  if(batch.phase==='complete'&&batch.total===0&&batch.lockedCount>0&&batch.unlockAt>Date.now())
   return c3Copy('c3.job.gameLocks','小游戏冷却影响 {count} 单 · 最早 {time} 解锁',{count:batch.lockedCount,time:jobClockTime(batch.unlockAt)});
  if(batch.phase==='complete'&&batch.total===0&&!batch.unreadMarkets?.length)
   return batch.heldCount>0?c3Copy("c3.copy.some-jobs-in-the-previous-batch-are-unconfirmed","等待上轮委托结果"):c3Copy("c3.copy.no-pending-tasks-in-this-refresh","本次刷新没有待执行任务");
  const review=batch.recoveryStopped?c3Copy('c3.job.awaitingGame','正在核对游戏结果'):c3Copy("c3.copy.batch-unconfirmed-check-status","等待游戏返回委托结果");
  const phases={queued:c3Copy("c3.copy.this-batch-is-queued","本轮已排队{value1}",{value1:batch.waitingFor?c3Copy('c3.job.waitingFor',' · 等待 {owner}',{owner:batch.waitingFor}):''}),reconnecting:batch.code==='CENTER_STORE_TIMEOUT'?errors.CENTER_STORE_TIMEOUT:c3Copy("c3.copy.rechecking-the-connection-execution-is-not-confirmed","连接正在重新核对；执行结果尚未确认"),'waiting-minigame':c3Copy("c3.copy.a-timed-puzzle-is-active-market-tasks-are-waiting","限时小游戏进行中，市场任务等待"),refreshing:c3Copy("c3.copy.refreshing-markets","正在刷新市场…"),starting:c3Copy("c3.copy.starting-tasks","正在启动任务…"),'waiting-ack':c3Copy("c3.copy.waiting-for-the-executor-this-batch-still-holds-the-endpoint","等待执行器确认；端点仍由本轮占用"),finishing:c3Copy("c3.copy.checking-this-batch-s-results","正在核对本轮结果"),running:batch.leaseExpired?c3Copy("c3.copy.endpoint-lease-timed-out-waiting-for-this-batch-to-finish","端点占用已超时，等待本轮结束确认"):c3Copy("c3.copy.running","正在执行"),cancelling:c3Copy("c3.copy.stopping-after-the-current-step-finishes","正在停止，等待当前步骤结束"),complete:batch.summary&&(batch.summary.failed||batch.summary.skipped)?c3Copy("c3.copy.batch-finished-check-the-results","本轮已结束"):batch.unreadMarkets?.length?c3Copy("c3.copy.batch-finished-some-markets-were-not-read","本轮已结束，部分市场未读取"):batch.ready?c3Copy("c3.copy.batch-complete-you-can-continue-the-story","本轮已完成"):c3Copy("c3.copy.batch-complete-waiting-for-the-current-operation","本轮已完成，等待当前操作结束"),cancelled:batch.ready?c3Copy("c3.copy.batch-stopped-you-can-continue-other-work","本轮已停止，可继续其他事项"):c3Copy("c3.copy.stopped-waiting-for-the-current-operation","已停止，等待当前操作结束"),blocked:batch.code==='CENTER_STORE_TIMEOUT'?review:errors[batch.code]||review,unconfirmed:c3Copy("c3.copy.some-results-are-unconfirmed-check-tasks-and-logs","部分结果未确认，请核对任务与日志")};
  const phase=batch.executorActive?'running':batch.phase;
  return (phases[phase]||phase)+(batch.total?' · '+(batch.processed??batch.done)+' / '+batch.total:'')+(batch.current?' · '+batch.current:'')+(batch.summary?c3Copy("c3.copy.succeeded-failed-skipped"," · 成功 {value1} / 失败 {value2} / 跳过 {value3}",{value1:batch.summary.done,value2:batch.summary.failed,value3:batch.summary.skipped}):'');
 }
 const jobClockFormats=new Map();
 function jobClockTime(at){
  const tag=formatTag('zh-CN');
  if(!jobClockFormats.has(tag))jobClockFormats.set(tag,new Intl.DateTimeFormat(tag,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZone:'Asia/Shanghai'}));
  return jobClockFormats.get(tag).format(at);
 }
 function renderJobTiming(batch,now=Date.now()){
  const valid=at=>Number.isSafeInteger(at)&&at>0&&at<=now;
  const batchAt=batch?.batchStartedAt;
  const currentAt=batch?.executorActive||['running','cancelling'].includes(batch?.phase)?batch?.currentStartedAt:null;
  const batchLine=el('jobBatchTime'),currentLine=el('jobCurrentTime');
  batchLine.hidden=!valid(batchAt);
  currentLine.hidden=!valid(currentAt);
  el('jobTiming').hidden=batchLine.hidden&&currentLine.hidden;
  if(batchLine.hidden)setText(batchLine,'');
  else setLocalized(batchLine,()=>{
   batchLine.title=date(batchAt);
   return c3Copy('c3.job.batchStarted','本轮开始 {time}',{time:jobClockTime(batchAt)});
  });
  if(currentLine.hidden)setText(currentLine,'');
  else {
   const seconds=Math.floor((now-currentAt)/1000),hours=Math.floor(seconds/3600);
   const parts=[Math.floor(seconds%3600/60),seconds%60].map(value=>String(value).padStart(2,'0'));
   if(hours)parts.unshift(String(hours));
   setLocalized(currentLine,()=>{
    currentLine.title=date(currentAt);
    return c3Copy('c3.job.currentElapsed','当前委托 {time} 开始 · 已运行 {elapsed}',{time:jobClockTime(currentAt),elapsed:parts.join(':')});
   });
  }
 }
 function renderResultTitle(jobs){
  setLocalized(el('resultTitle'),()=>jobs?.batch?c3Copy("c3.label.batch-results","本轮明细"):c3Copy("c3.copy.recent-task-history","最近任务记录 · {value1}",{value1:date(jobs?.recent?.at)}));
 }
 function jobStatusText(jobs){
  const batch=jobs?.batch,active=batch?.executorActive||globalThis.Cor3JobBatchFactory?.isActivePhase(batch?.phase);
  const executorLabel={active:c3Copy("c3.copy.another-job-batch-is-in-progress","另一批委托正在处理"),queued:c3Copy("c3.copy.another-job-batch-is-queued","另一批委托已排队"),unverified:c3Copy("c3.copy.current-job-execution-is-unconfirmed","当前委托执行状态尚未确认")}[jobs?.executor];
  const idleLabel=jobs?.recent?.unconfirmed?c3Copy("c3.copy.some-jobs-in-the-previous-batch-are-unconfirmed","等待上轮委托结果"):jobs?.autoEnabled?c3Copy("c3.copy.waiting-for-new-tasks-from-any-market","等待任一市场新任务"):c3Copy("c3.copy.waiting-for-a-manual-run","等待手动运行");
  return active?jobProgress(batch):executorLabel||(batch?jobProgress(batch):idleLabel);
 }
 function renderJobs(jobs,previousBatch,changed=false,updateNotice=true){
  if(jobs&&Object.hasOwn(jobs,'autoEnabled')){
   el('autoMarket').checked=jobs.autoEnabled;
   setLocalized(el('autoMarketState'),()=>{
    const a=jobs.autoStatus, phases={
    waiting:a?.code==='PAGE_QUEUE_UNREAD'?c3Copy("c3.copy.queue-state-is-unconfirmed-waiting-for-a-fresh-read","当前队列尚未确认，等待重新读取"):a?.owner==='manual-batch'?c3Copy("c3.copy.automatic-scheduling-is-waiting-for-the-manual-batch","自动调度等待手动批次结束"):c3Copy("c3.copy.waiting-for-the-timed-activity-or-current-task","等待限时操作或当前任务结束"),
    'waiting-permission':a?.code==='CENTER_STORE_TIMEOUT'?c3Copy("c3.copy.background-read-timed-out-retrying","后台读取超时，正在重试…"):c3Copy("c3.copy.waiting-for-current-page-permission","等待当前页面许可"),
    submitted:c3Copy("c3.copy.the-refreshed-batch-is-queued","刷新后的一轮已加入队列"),
    empty:c3Copy("c3.copy.no-pending-tasks-in-this-refresh","本次刷新没有待执行任务"),
    review:c3Copy("c3.copy.automatic-tasks-need-review","自动任务待核对：{value1}",{value1:(a?.code!=='CENTER_STORE_TIMEOUT'&&errors[a?.code])||c3Copy('c3.job.checkLogs','请查看日志')}),
    'legacy-loop':c3Copy("c3.copy.continuous-jobs-are-already-enabled-no-duplicate-batch-was-started","已有连续自动任务，未重复启动")
    };
    return jobs.autoEnabled?(phases[a?.phase]||c3Copy("c3.copy.new-tasks-from-any-market-are-queued-automatically","任一市场读到新任务后自动排队")):c3Copy("c3.copy.automatic-batches-are-off","已关闭自动运行");
   });
  }
  const batch=jobs?.batch;
  const factory=globalThis.Cor3JobBatchFactory,active=batch?.executorActive||factory?.isActivePhase(batch?.phase);
  const review=['active','queued','unverified'].includes(jobs?.executor)||['unconfirmed','blocked'].includes(batch?.phase);
  const card=el('jobCard');
  card.dataset.phase=active?'active':review?'review':'idle';
  setLocalized(el('jobProgress'),()=>jobStatusText(jobs));
  renderJobTiming(batch);
  if(updateNotice&&batch&&['running','complete','cancelled','blocked','unconfirmed'].includes(batch.phase)&&previousBatch?.phase!==batch.phase)setText(el('notice'),'');
  setLocalized(el('stopJobs'),()=>batch?.phase==='queued'?c3Copy("c3.copy.cancel-queued-batch","取消排队"):c3Copy("c3.label.stop-this-batch","停止本轮"));
  const rows=renderJobResults(jobs);
  if(!changed&&batch?.phase==='complete'&&batch.id&&batch.id===previousBatch?.id&&previousBatch.phase==='running'
     &&rows.length===batch.total&&rows.length>0&&rows.every(row=>row.status==='done')){
   globalThis.Cor3RelayMotion?.celebrate(card);
  }
  if(rows.some(x=>x.status==='failed')&&(changed||previousBatch?.phase!==batch?.phase&&batch?.phase==='complete'))el('resultDetails').open=true;
  if(updateNotice&&batch?.reason)setLocalized(el('notice'),()=>({AUTO_JOB_ENGINE_UNAVAILABLE:c3Copy("c3.copy.task-engine-not-ready-the-batch-did-not-start-check-status","任务脚本未就绪；本轮未启动，可在状态日志核对"),PAGE_AUTOMATION_PAUSED:c3Copy("c3.copy.page-automation-is-paused-the-batch-did-not-start","页面许可已停止；本轮未启动")}[batch.reason]||c3Copy("c3.copy.executor-start-is-unconfirmed","执行器启动未确认")));
  shell.setTaskStatus?.(batch,jobs?.executor==='idle');
 }
 function updateResultFilters(list,owner){
  const filters=el('resultFilters');
  if(!filters?.querySelectorAll)return;
  const rows=Array.from(list.children);
  if(filters.dataset.owner!==owner){
   filters.dataset.owner=owner;
   filters.dataset.filter='all';
   list.scrollTop=0;
  }
  const needsReview=row=>['failed','unconfirmed','unknown','start-unconfirmed','bugged','skipped'].includes(row.dataset.result);
  const groups={all:rows,review:rows.filter(needsReview),running:rows.filter(row=>row.dataset.result==='running')};
  const labels={all:c3Copy('c3.results.all','全部'),running:c3Copy('c3.results.running','执行中'),review:c3Copy('c3.results.review','需关注')};
  const selected=groups[filters.dataset.filter]?.length?filters.dataset.filter:'all';
  filters.dataset.filter=selected;
  filters.hidden=rows.length<2||!groups.review.length&&!groups.running.length;
  for(const btn of filters.querySelectorAll('button')){
   const key=btn.dataset.show,count=groups[key].length;
   btn.hidden=count===0;
   btn.setAttribute('aria-pressed',String(selected===key));
   btn.textContent=labels[key]+' '+count;
  }
  for(const row of rows)row.hidden=selected==='review'?!needsReview(row):selected==='running'&&row.dataset.result!=='running';
 }
 function renderJobResults(jobs,scope=current?.scope){
  const batch=jobs?.batch,factory=globalThis.Cor3JobBatchFactory,active=batch?.executorActive||factory?.isActivePhase(batch?.phase);
  const bar=el('jobBar');
  bar.hidden=!batch?.total;
  bar.max=batch?.total||1;
  bar.value=batch?.processed??batch?.done??0;
  const rows=batch?(batch.results||[]):(jobs?.recent?.rows||[]);
  el('resultDetails').hidden=!rows.length;
  renderResultTitle(jobs);
  const nextResultsKey=JSON.stringify([formatTag('zh-CN'),scope?.accountId,scope?.documentId,batch?.id,jobs?.recent?.at,!!active,rows]);
  if(resultsKey!==nextResultsKey){
   resultsKey=nextResultsKey;
   const statusLabels={pending:c3Copy("c3.copy.waiting","等待"),running:c3Copy("c3.copy.running-2","执行中"),done:c3Copy("c3.copy.succeeded","成功"),failed:c3Copy("c3.copy.failed","失败"),skipped:c3Copy("c3.copy.skipped","跳过"),bugged:c3Copy("c3.copy.skipped","跳过"),unknown:c3Copy("c3.copy.unconfirmed","未确认"),unconfirmed:c3Copy("c3.copy.outcome-unconfirmed","结果未确认"),'not-started':c3Copy("c3.copy.not-started","未开始"),'start-unconfirmed':c3Copy("c3.copy.start-unconfirmed","未确认启动")};
   const list=el('jobResults');
   const previousScroll=list.scrollTop;
   list.replaceChildren();
   for(const item of rows){
    const row=document.createElement('p');
    const format=/^JOB_FORMAT_UNSUPPORTED: (\.[a-z0-9]{2,12})$/i.exec(item.error||'');
    const power=/^JOB_POWER_INSUFFICIENT: (\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(item.error||'');
    const deferred=Number.isFinite(item.deferredUntil)&&item.deferredUntil>0&&item.deferredUntil<=8.64e15;
    const message=deferred?(item.deferredBy==='cooldown'?
     c3Copy('c3.job.cooldownUntil','冷却至 {time}',{time:jobClockTime(item.deferredUntil)}):
     c3Copy('c3.job.maintenanceUntil','维护至 {time}',{time:jobClockTime(item.deferredUntil)})):power?c3Copy('c3.job.powerShortfall','能力 {have}，需要 {need}',{have:power[1],need:power[2]}):
     item.error==='JOB_POWER_INSUFFICIENT'?c3Copy('c3.job.powerUnavailable','装备能力不足'):
     format?c3Copy('c3.job.missingFormat','缺少支持 {format} 的解密软件',{format:format[1]}):
     item.error==='JOB_DETAILS_UNCONFIRMED'?c3Copy('c3.job.detailsPending','已接单，详情待核对'):
     item.error==='Minigame result not confirmed'?c3Copy('c3.job.gameUnknown','小游戏结果未确认，已暂停重试'):
     item.error==='No compatible game software is available.'?c3Copy("c3.copy.no-compatible-game-software-is-available","缺少兼容的游戏软件"):item.error;
    const status=batch?factory?.resultStatus(item.status,active):item.status;
    const state=Object.hasOwn(statusLabels,status)?status:'unknown';
    row.dataset.result=state;
    row.textContent=c3Copy('c3.job.row','{status} · {name}{detail}',{status:statusLabels[state],name:item.name,detail:message?' · '+message:''});
    list.append(row);
   }
   list.scrollTop=previousScroll;
   updateResultFilters(list,JSON.stringify([scope?.documentId,batch?.id??jobs?.recent?.at??null]));
  }
  return rows;
 }
 const pageWaitLabels={
  get 'terminal-observing'(){return c3Copy("c3.copy.terminal-is-connecting-reloads-after-3-minutes-without-progress","终端正在连接，持续 3 分钟无进展后刷新");},
  get 'terminal-off'(){return c3Copy("c3.copy.terminal-is-connecting-automatic-reload-is-off","终端正在连接，自动刷新已关闭");},
  get 'ice-observing'(){return c3Copy("c3.copy.ice-wall-is-connecting-reloads-after-3-minutes-without-progress","ICE Wall 正在连接，持续 3 分钟无进展后刷新");},
  get 'ice-off'(){return c3Copy("c3.copy.ice-wall-is-connecting-automatic-reload-is-off","ICE Wall 正在连接，自动刷新已关闭");},
  get 'roster-held-long'(){return c3Copy("c3.copy.expedition-roster-is-still-overdue-pending-work-is-protected","远征名单读取持续超时，已保留当前操作或排队任务");},
  get 'partition-observing'(){return c3Copy("c3.copy.data-partition-is-connecting-checks-whether-it-can-reload-after-3","Data Partition 正在连接，持续 3 分钟无进展后检查刷新条件");},
  get 'partition-held'(){return c3Copy("c3.copy.data-partition-is-connecting-waiting-for-current-or-queued-work","Data Partition 正在连接，等待当前操作或排队任务");},
  get 'partition-held-long'(){return c3Copy("c3.copy.data-partition-connection-timed-out-current-or-queued-work-has-been","Data Partition 连接持续超时，已保留当前操作或排队任务");},
  get 'partition-off'(){return c3Copy("c3.copy.data-partition-is-connecting-automatic-reload-is-off","Data Partition 正在连接，自动刷新已关闭");},
  get 'roster-observing'(){return c3Copy("c3.copy.expedition-roster-timed-out-monitoring","远征名单读取已超时，观察中");},
  get 'roster-held'(){return c3Copy("c3.copy.expedition-roster-timed-out-current-activity-protected","远征名单读取已超时，保留当前任务");},
  get 'roster-off'(){return c3Copy("c3.copy.expedition-roster-timed-out-automatic-reload-is-off","远征名单读取已超时，自动刷新已关闭");}
 };
 const operationLabels={
  get 'initial-fetch'(){return c3Copy("c3.copy.reading-startup-data","读取启动数据");},
  get 'manual-market:roster-home'(){return c3Copy("c3.copy.reading-core-expedition-roster","读取 CORE 远征名单");},
  get 'manual-market:roster-usol'(){return c3Copy("c3.copy.reading-usol-expedition-roster","读取 USOL 远征名单");},
  get 'auto-update-markets'(){return c3Copy("c3.copy.refreshing-markets-2","刷新市场");},
  get 'manual-market:COR3_REFRESH_ALL_MARKETS_SEQ'(){return c3Copy("c3.copy.refreshing-markets-2","刷新市场");},
  get 'job-batch-refresh'(){return c3Copy("c3.copy.refreshing-markets-2","刷新市场");},
  get 'auto-jobs'(){return c3Copy("c3.copy.market-batch","市场任务");},
  get 'auto-daily'(){return c3Copy("c3.copy.daily-activity","日常任务");},
  get 'auto-send'(){return c3Copy("c3.label.mercenary-expeditions","雇佣兵远征");},
  get 'auto-drone'(){return c3Copy("c3.label.drone-expeditions","无人机远征");},
  get 'page-equip'(){return c3Copy("c3.copy.changing-loadout","更换配装");}
 };
 const operationLabel=key=>key?
  globalThis.Cor3UiLanguage?.activity?.('operation',key)??(Object.hasOwn(operationLabels,key)?operationLabels[key]:c3Copy('workflow.activity.currentOperation','当前操作'))
  :c3Copy("c3.copy.idle","空闲");
 const queueText=queue=>{
  if(!queue)return c3Copy("c3.label.operation-status-not-read","操作状态未读取");
  const wait=pageWaitLabels[queue.pageWait];
  const reasons={
   'game-busy':['c3.copy.waiting-for-the-timed-game-activity-to-end','等待游戏内限时操作结束'],
   'lease-expired':['c3.copy.operation-timed-out-waiting-for-a-result','操作超时，等待结束确认'],
   'equipment-unconfirmed':['c3.copy.loadout-change-is-unconfirmed','配装结果尚未确认'],
   'mercenary-launch-unconfirmed':['c3.copy.mercenary-dispatch-is-unconfirmed-waiting-for-the-game-to-confirm-it','雇佣兵派遣结果待核对，等待游戏确认'],
  };
  const reason=wait||(queue.blocked?(globalThis.Cor3UiLanguage?.activity?.('blocked',queue.blocked)??c3Copy(...(reasons[queue.blocked]||['c3.copy.operation-result-needs-verification','操作结果待核对']))):'');
  const label=queue.active?c3Copy("c3.copy.running-3","执行：{value1}",{value1:operationLabel(queue.active)}):queue.queued.length?c3Copy("c3.copy.queued","等待开始"):queue.blocked||queue.owner?c3Copy("c3.copy.waiting-for-current-activity","等待当前操作"):c3Copy("c3.copy.idle","空闲");
  return (queue.queued.length?c3Copy('c3.job.queueSummary','{state} · 等待：{count}',{state:label,count:queue.queued.length}):label)+(reason?'\n'+reason:'');
 };
 function showQueue(queue){
  const node=el('queue');
  node.dataset.tone=queue?.blocked||queue?.pageWait?'wait':'normal';
  setLocalized(node,()=>queueText(queue));
 }
 function mergeJobEvent(view,event){
  if(!view?.jobs||!samePageScope(view.scope,event.scope))return null;
  const snapshot=samePageScope(event.queue,event.scope)?event.queue:null;
  const queue=snapshot?{
   active:snapshot.active,queued:snapshot.queued||[],owner:snapshot.lease?.owner,blocked:snapshot.blocked,
   pageWait:globalThis.Cor3PageWaitFor?.(snapshot)
  }:null;
  const executor=globalThis.Cor3JobBatchFactory?.executorStatus?.(snapshot,event.scope,view.jobs.reportedRunning)||'unverified';
  return {...view,queue,jobs:{...view.jobs,batch:event.batch,executor}};
 }
 function identityUnavailableLabel(){
  const stash=document.querySelector('[data-component-name="StashPage"]');
  if(stash?.getClientRects().length && stash.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true})!==false)
   return c3Copy("c3.copy.inventory-awaits-reward-check","库存页隐藏了账号栏。返回游戏桌面后，Relay 会重新核对待领奖励。");
  return c3Copy("c3.copy.the-game-is-not-displaying-the-account-yet","游戏画面暂未显示账号");
 }
 const identityLabels={
  get CENTER_ACCOUNT_NOT_READY(){return c3Copy("c3.copy.waiting-for-the-game-to-load-account-data","等待游戏加载账号资料");},
  get CENTER_IDENTITY_FORMAT(){return c3Copy("binding.identityFormat","改过昵称？请在浏览器工具栏打开 Relay 确认账号。");},
  get CENTER_IDENTITY_SELECTOR_MISSING(){return identityUnavailableLabel();},
  get CENTER_IDENTITY_HIDDEN(){return identityUnavailableLabel();},
  get CENTER_PROBE_TIMEOUT(){return c3Copy("c3.copy.account-status-timed-out-retrying","账号状态读取超时，正在重试");}
 };
 function renderSolverStatus(){
  const three=globalThis.Cor3ThreeAutomation;
  if(!three){el('threeState').hidden=false;setText(el('threeState'),c3Copy("c3.label.puzzle-permission-not-read","解密许可未读取"));return;}
  const status=three.status();
  el('threeState').hidden=three.allowed()&&status?.code==='SOLVER_CONNECTED';
  const fallback=status?.state==='paused'?c3Copy("c3.status.paused","暂停"):
   three.allowed()?c3Copy("workflow.activity.solverConnected","已连接当前游戏页"):c3Copy("workflow.activity.solverConnecting","正在连接当前游戏页");
  setText(el('threeState'),c3Copy("c3.copy.puzzle-automation","解密许可：{value1} · {value2}",{
   value1:three.allowed()?c3Copy('c3.copy.on','开'):status?.state==='paused'?c3Copy('c3.copy.off','关'):c3Copy('c3.copy.waiting','等待'),
   value2:globalThis.Cor3UiLanguage?.activity?.('solver',status?.code||'SOLVER_STARTING')??fallback
  }));
 }
 function sampleStatus(opening=false){
  if(disposed||historyParked)return;
  const status=client()?.readStatus?.();
  if(!status)return;
  shell.setQueueStatus?.(status);
  if(document.visibilityState==='hidden'||(panel.hidden&&!opening)){
   shell.setTaskStatus?.(status.batch,Boolean(status.queue));
   return;
  }
  verifyVisibleScope();
  if(!panel.hidden){
   if(stale)showLiveJobsDuringRead(status);
   else if(host.dataset.view==='tasks')renderJobTiming(samePageScope(status.scope,current?.scope)?status.batch:null);
   return;
  }
  const {scope,queue,batch,connection}=status;
  setLocalized(el('droneAvailability'),()=>c3Copy("c3.copy.open-operations-to-see-drone-status","展开操作页查看无人机"));
  setLocalized(el('identity'),()=>scope?c3Copy('c3.account.status','{account} · {status}',{account:scope.accountId,status:status.allowed?c3Copy("c3.copy.page-automation-allowed","页面许可开"):c3Copy("c3.copy.automation-paused","自动操作暂停")}):(identityLabels[connection]||c3Copy("c3.copy.account-binding-is-not-confirmed-yet","当前账号绑定尚未确认")));
  showQueue(queue);
  setLocalized(el('jobProgress'),()=>batch?jobProgress(batch):queue?c3Copy("c3.copy.no-batch-active","当前无单轮任务"):c3Copy("c3.launcher.full.refreshing","正在读取"));
  renderJobTiming(batch);
  // Paint the newly visible controls from live status while their full read is pending.
  renderJobResults({batch,recent:samePageScope(scope,current?.scope)?current.jobs?.recent:null},scope);
  shell.setTaskStatus?.(batch,Boolean(queue));
 }
 function render(view,readPreviews=true){if(stale)setText(el('notice'),'');stale=false;const changed=!current||current.scope.documentId!==view.scope.documentId||current.scope.accountId!==view.scope.accountId;if(changed){resetPresets();typeSelection.hardware.clear();typeSelection.software.clear();loadoutFilter.hardware='CPU';loadoutFilter.software='HACK';dirtyMerc=false;dirtyDrone=false;dirtyRewardKeep=false;dirtyRewardSalePrice=false;for(const [name,choice]of choices){el(name).value='';choice.close?.();}}const previousBatch=current?.jobs?.batch;current=view;shadow.querySelectorAll('input[type=checkbox]').forEach(x=>x.indeterminate=false);
  shell.setTheme?.(view.selectedTheme);
  renderJobs(view.jobs,previousBatch,changed,readPreviews);
  syncJobTypes(view.jobs);
  setText(el('identity'),c3Copy('c3.account.status','{account} · {status}',{account:view.scope.accountId,status:view.allowed?c3Copy("c3.copy.page-automation-allowed","页面许可开"):c3Copy("c3.copy.automation-paused","自动操作暂停")}));
  showQueue(view.queue);
  if(changed&&!el('loadoutSection').open){options(el('hardware'),[],c3Copy("c3.label.not-read","未读取"));options(el('software'),[],c3Copy("c3.label.not-read","未读取"));renderEquipment(null);}
  if(readPreviews)renderExpeditionSettings(view);
  else {renderMercChoices(view);renderDroneDestinations(view);}
  el('autoReload').checked=view.autoReload!==false;
  el('autoSellRewardSpace').checked=view.autoSellRewardSpace===true;
  renderStorageSummary(view);
  for(const input of el('rewardSaleTiers').querySelectorAll('input'))input.checked=view.rewardSaleTiers?.includes(input.value)===true;
  renderAccountDetails(view,readPreviews);
  enabled();
 }
 function renderAccountDetails(view,readPreviews=false){
  renderMarketTimes(view);
  if(el('loadoutSection').open)renderLoadout(view);
  renderSystemUsage(view);
  if(el('loadoutSection').open&&el('loadoutPresetsSection').open)renderLoadoutPresets(view,readPreviews);
  renderEquipmentOperation(view.operation);
  const states={ready:c3Copy("c3.copy.read-successfully","已读取"),empty:c3Copy("c3.copy.read-successfully-list-is-empty","已读取，列表为空"),unread:c3Copy("c3.label.not-read","未读取")};setText(el('mercAvailability'),c3Copy('c3.expeditions.roster','CORE：{core} · USOL：{usol}',{core:states[view.readStatus.coreMercenaries]??states.unread,usol:states[view.readStatus.usolMercenaries]??states.unread}));
  if(!dirtyRewardKeep&&!stale){
   const text=(view.rewardKeepRules||[]).map(({name,quantity})=>name+' = '+quantity).join('\n');
   if(el('rewardKeepRules').value!==text)el('rewardKeepRules').value=text;
   setText(el('rewardKeepStatus'),view.rewardKeepRules===null?c3Copy("c3.copy.automatic-sales-are-paused-because-the-keep-rules-could-not-be","保留规则无法读取，自动出售已暂停。"):'');
  }
  if(!dirtyRewardSalePrice&&!stale){
   const limits=view.rewardSalePriceLimits??globalThis.Cor3StashSpace?.readSalePriceLimits();
   if(limits){
    el('rewardSalePriceEnabled').checked=limits.enabled;
    el('rewardSalePriceValues').hidden=!limits.enabled;
    el('rewardSaleUnitCredits').value=String(limits.unitCredits);
    el('rewardSaleStackCredits').value=String(limits.stackCredits);
   }
   if(view.rewardSalePriceLimits===null) setCopy(el('rewardSalePriceStatus'),
    'c3.copy.check-the-setting-and-its-allowed-range','设置格式有误，请检查输入范围');
   else setText(el('rewardSalePriceStatus'),'');
  }
  const mailNotice={
   'expedition-mail.sale-no-candidate':c3Copy("runtime.event.expeditionMailSaleNoCandidate","空间不足，暂无符合规则且能腾出所需空位的物品。"),
   'expedition-mail.claim-rejected':c3Copy("runtime.event.expeditionMailClaimRejected","游戏拒绝了奖励领取请求。"),
   'expedition-mail.capacity':c3Copy("c3.copy.storage-is-full-expedition-rewards-are-still-in-the-mail","仓库空间不足，远征奖励仍在邮箱。"),
   'expedition-mail.sale-unknown':c3Copy("c3.copy.sale-result-unconfirmed-the-reward-is-still-pending","出售结果待核实，奖励仍待领取。"),
   'expedition-mail.claim-unconfirmed':c3Copy("c3.copy.expedition-reward-claim-is-unconfirmed","远征奖励领取结果待核实。"),
   'expedition-mail.space-cleared':c3Copy("c3.copy.storage-space-is-available-checking-the-reward-claim","已腾出仓库空间，正在核对领奖结果。")
  }[view.expeditionMailNotice];
  el('expeditionMailNotice').hidden=!mailNotice;
  setText(el('expeditionMailNotice'),mailNotice||'');
  const decision=globalThis.Cor3MercenaryValue?.describe(view.mercDecision,(key,params)=>c3Copy(key,'',params));
  el('mercDecision').hidden=!decision;
  setText(el('mercDecision'),decision||'');
  const flag=x=>x===true?c3Copy("c3.copy.on","开"):x===false?c3Copy("c3.copy.off","关"):c3Copy("c3.copy.not-set","未设置"),m=view.retainedSettings.merc,d=view.retainedSettings.drone;
  setText(el('savedSettings'),c3Copy("c3.copy.auto-update-markets-auto-daily-cost-limit-maximum-cr-balance-protection","自动刷新市场：{value1} · 自动日常：{value2}\n费用限制：{value3} · 上限：{value4} CR\n余额保护：{value5} · 下限：{value6} CR\n智能预算：{value7} · 远征保险：{value8} · 无人机维修：{value9} · 维修失败暂停：{value10}",{value1:flag(view.defaults.markets),value2:flag(view.defaults.daily),value3:flag(m.applyMercCostLimiter),value4:m.maxMercCost??c3Copy('c3.copy.not-set','未设置'),value5:flag(m.pauseBelowCredits),value6:m.minCredits??c3Copy('c3.copy.not-set','未设置'),value7:flag(m.smartBudgetEnabled===true),value8:m.autoInsurance?c3Copy('c3.mercAutoCover','逐趟判断保险'):flag(m.hasInsurance),value9:flag(d.repairEnabled),value10:flag(d.pauseOnRepairFail)}));
  renderViewDates(view);
 }
 function renderViewDates(view){
  const droneLabel=view.readStatus.drone==='ready'?c3Copy('c3.copy.drone-read-successfully-available','已读取无人机状态'):
   view.readStatus.drone==='none'?c3Copy('c3.copy.read-successfully-no-drone-found-unlock-status-is-unconfirmed','已读取，当前无无人机；解锁状态未确认'):
   view.readStatus.drone==='error'?c3Copy('workflow.dispatch.droneReadFailed','未能读取无人机状态，可尝试刷新。'):c3Copy('c3.label.drone-not-read','无人机未读取');
  setText(el('droneAvailability'),droneLabel+(view.cache.droneDataUpdatedAt?' · '+date(view.cache.droneDataUpdatedAt):''));
  renderReloadHelp(view);
  setText(el('mercRetry'),view.mercRetryAt>Date.now()?c3Copy("c3.copy.insufficient-credits-next-check","余额不足，下次检查：{value1}",{value1:date(view.mercRetryAt)}):'');
  renderCacheAndLogs(view);
 }
 let cacheDatesKey=null,cacheLogsKey=null;
 function renderCacheAndLogs(view){
  const language=globalThis.Cor3UiLanguage;
  const locale=language?.locale?.(),context=[view.scope.accountId,view.scope.documentId,locale?.id??language?.get?.(),formatTag('zh-CN',locale)];
  const datesKey=JSON.stringify([context,view.loadout.at,view.dailyClaim,view.cache]);
  if(datesKey!==cacheDatesKey){
   setText(el('loadoutAt'),c3Copy("c3.copy.loadout-updated","配装更新：{value1}",{value1:date(view.loadout.at)}));
   const daily=c3Copy('c3.copy.daily','日常');
   setText(el('dailyCache'),view.dailyClaim==null?daily+' · —':daily+' · '+tDaily(view.dailyClaim)+' · '+date(view.cache.dailyOpsUpdatedAt));
   const labels={marketDataUpdatedAt:'HOME',darkMarketDataUpdatedAt:'D4RK',soyuzMarketDataUpdatedAt:'SOYUZ',usolMarketDataUpdatedAt:'USOL',expeditionsDataUpdatedAt:c3Copy("c3.copy.expeditions","远征"),droneDataUpdatedAt:c3Copy("c3.copy.drone","无人机"),dailyOpsUpdatedAt:daily};
   setText(el('cache'),Object.entries(view.cache).map(([k,v])=>labels[k]+' '+date(v)).join('\n'));
   cacheDatesKey=datesKey;
  }
  const logsKey=JSON.stringify([context,view.logs]);
  if(logsKey!==cacheLogsKey){
   setText(el('logs'),view.logs.map(x=>date(x.at)+' '+(language?.logText?.(x.code,x.message,undefined,x.mailCounts)??(x.message||x.code))).join('\n')||c3Copy("c3.label.no-runtime-logs-for-this-page","当前页面暂无运行日志"));
   cacheLogsKey=logsKey;
  }
 }
 const marketIcons=Object.freeze({"home":"factions/core_faction-96x96.png","dark":"factions/bmi_faction-96x96.png","soyuz":"factions/soyuz_faction-96x96.png","usol":"factions/usol_faction-96x96.png"});
 const marketRows=new Map(),marketNumberFormats=new Map();
 let marketScope=null;
 function marketNode(tag,className){
  const node=document.createElement(tag);
  node.className=className;
  return node;
 }
 function createMarketRow(name,iconUrl){
  const row=marketNode('div','market-entry'),header=marketNode('div','market-label');
  if(iconUrl){
   const icon=marketNode('img','market-icon');
   icon.alt='';
   icon.width=19;
   icon.height=19;
   icon.src=iconUrl;
   header.append(icon);
  }
  const label=document.createElement('strong');
  label.textContent=name;
  header.append(label);
  const stats=marketNode('div','market-reputation'),level=marketNode('span','market-level'),xp=marketNode('span','market-xp');
  const reset=marketNode('span','market-reset');
  stats.append(level,xp);
  row.append(header,stats,reset);
  return {row,header,level,xp,reset,flag:null,track:null};
 }
 function renderMarketTimes(view){
  const language=globalThis.Cor3UiLanguage,locale=language?.locale?.(),tag=formatTag('en-GB',locale);
  const localeId=locale?.id||language?.get?.(),localeKey=JSON.stringify([localeId,tag]);
  const {resets,marketReputation}=view.jobs||{};
  const scopeKey=JSON.stringify([view.scope?.accountId,view.scope?.documentId]);
  const table=el('marketTimes');
  if(marketScope!==scopeKey){
   marketScope=scopeKey;
   marketRows.clear();
   const runtime=(globalThis.browser||globalThis.chrome)?.runtime;
   for(const [key,name]of Object.entries({home:'CORE',dark:'D4RK',soyuz:'SOYUZ',usol:'USOL'})){
    marketRows.set(key,createMarketRow(name,runtime?.getURL?.(marketIcons[key])));
   }
   table.replaceChildren(...Array.from(marketRows.values(),entry=>entry.row));
  }
  if(!marketNumberFormats.has(tag)){
   marketNumberFormats.set(tag,new Intl.NumberFormat(tag,{maximumFractionDigits:20}));
  }
  const number=marketNumberFormats.get(tag);
  const metric=value=>Number.isFinite(value)&&value>=0?number.format(value):'—';
  for(const [key,entry]of marketRows){
   const resetAt=resets?.[key];
   if(entry.localeKey!==localeKey||entry.resetAt!==resetAt){
    const timestamp=Date.parse(resetAt);
    setText(entry.reset,Number.isFinite(timestamp)?c3Copy("c3.copy.next-refresh","下次刷新 {value1}",{value1:date(timestamp)}):c3Copy("c3.copy.refresh-time-not-read","刷新时间未读取"));
    entry.resetAt=resetAt;
   }
   const {level,progress,requiredReputation:required,isMaxLevel,isLevelLocked}=marketReputation?.[key]||{};
   const reputationKey=JSON.stringify([localeKey,level,progress,required,isMaxLevel,isLevelLocked]);
   entry.localeKey=localeKey;
   if(entry.reputationKey===reputationKey)continue;
   entry.reputationKey=reputationKey;
   setText(entry.level,c3Copy("c3.copy.level","等级 {value1}",{value1:metric(level)}));
   setText(entry.xp,c3Copy("c3.copy.xp","经验 {value1} / {value2}",{value1:metric(progress),value2:metric(required)}));
   const {known:progressKnown,restricted:gateReported,locked:reachedGate}=globalThis.Cor3JobBatchFactory.reputationState(marketReputation?.[key]);
   if(gateReported){
    entry.level.setAttribute('data-i18n-title-key','c3.market.levelRestriction');
    entry.level.setAttribute('title',c3Copy('c3.market.levelRestriction','The game reports a level restriction for this market.'));
   }else{
    entry.level.removeAttribute('data-i18n-title-key');
    entry.level.removeAttribute('title');
   }
   if(isMaxLevel===true||reachedGate){
    if(!entry.flag)entry.flag=marketNode('small','market-flag');
    if(!entry.flag.parentNode)entry.header.append(entry.flag);
    if(isMaxLevel===true)entry.flag.setAttribute('data-max','');
    else entry.flag.removeAttribute('data-max');
    setText(entry.flag,isMaxLevel===true?c3Copy("c3.copy.max-level","满级"):c3Copy("c3.copy.level-locked","已锁级"));
   }else entry.flag?.remove();
   if(progressKnown){
    const shown=Math.min(progress,required);
    if(!entry.track){
     entry.track=marketNode('progress','market-progress');
     entry.track.setAttribute('aria-hidden','true');
     entry.track.max=required;
     entry.track.value=shown;
    }else{
     if(entry.track.max!==required)entry.track.max=required;
     if(entry.track.value!==shown)entry.track.value=shown;
    }
    if(!entry.track.parentNode)entry.row.insertBefore(entry.track,entry.reset);
   }else entry.track?.remove();
  }
 }
 function renderReloadHelp(view){
  let message=c3Copy("c3.copy.reload-after-6-hours-idle-in-the-background-or-a-confirmed","后台空闲满 6 小时，或确认页面卡住时刷新");
  try{
   const last=JSON.parse(sessionStorage.getItem('cor3.relay.reload.'+view.scope.accountId+'.last')||'null');
   const reasons={'idle':c3Copy("c3.copy.background-idle-reload","后台空闲刷新"),'startup-read':c3Copy("c3.copy.startup-read-recovery","启动读取恢复"),'ice-empty':c3Copy("c3.copy.ice-wall-connection-timeout","ICE Wall 等待超时"),
    'terminal-connect':c3Copy("c3.copy.terminal-connection-timeout","终端连接超时"),'partition-connect':c3Copy("c3.copy.data-partition-connection-timeout","Data Partition 连接超时"),
    'market-read':c3Copy("c3.copy.market-read-timed-out","市场读取超时"),'roster-read':c3Copy("c3.copy.expedition-roster-read-timeout","远征名单读取超时"),'equipment-unconfirmed':c3Copy("c3.copy.equipment-confirmation-timeout","配装回执超时")};
   if(Number.isFinite(last?.at)&&Object.hasOwn(reasons,last.reason))message+=' · '+reasons[last.reason]+' · '+date(last.at);
  }catch{}
  setText(el('reloadHelp'),message);
 }
 function renderStorageSummary(view) {
  const badge=el('storageSaved'),sale=view?.autoSellRewardSpace;
  const state=savedExpeditionStatus(view?{enabled:sale}:null);
  badge.dataset.tone=state.tone;
  badge.dataset.dirty=String(dirtyRewardKeep||dirtyRewardSalePrice);
  setText(badge,badge.dataset.dirty==='true'?c3Copy('c3.ops.unsaved','未保存'):typeof sale==='boolean'?c3Copy('c3.ops.autoSale','自动出售')+' · '+state.text:state.text);
 }
 function tDaily(claimed){return claimed?c3Copy('c3.copy.claimed-today','今日已领取'):c3Copy('c3.copy.unclaimed-today','今日未领取');}
 el('autoSellRewardSpace').addEventListener('change',e=>void act(e,s=>client().saveRewardSpaceSale(el('autoSellRewardSpace').checked,s)));
 el('rewardSaleTiers').addEventListener('change',e=>{
  const tiers=Array.from(el('rewardSaleTiers').querySelectorAll('input:checked'),input=>input.value);
  void act(e,scope=>client().saveRewardSaleTiers(tiers,scope));
 });
 el('rewardSalePrice').addEventListener('input',e=>{
  if(!e.isTrusted)return;
  dirtyRewardSalePrice=true;
  renderStorageSummary(current);
  el('rewardSalePriceValues').hidden=!el('rewardSalePriceEnabled').checked;
  setCopy(el('rewardSalePriceStatus'),'c3.copy.unsaved-changes','有未保存修改');
  enabled();
 });
 el('saveRewardSalePrice').addEventListener('click',e=>{
  const enabled=el('rewardSalePriceEnabled').checked;
  const space=globalThis.Cor3StashSpace;
  let limits={enabled,unitCredits:el('rewardSaleUnitCredits').valueAsNumber,
   stackCredits:el('rewardSaleStackCredits').valueAsNumber};
  if(!enabled&&!space?.readSalePriceLimits(limits))
   limits={...(current?.rewardSalePriceLimits??space?.readSalePriceLimits()),enabled:false};
  void act(e,async scope=>{
   const result=await client().saveRewardSalePriceLimits(limits,scope);
   dirtyRewardSalePrice=false;
   return result;
  });
 });
 el('rewardKeepRules').addEventListener('input',()=>{
  dirtyRewardKeep=true;renderStorageSummary(current);
  setCopy(el('rewardKeepStatus'),"c3.copy.keep-rules-have-unsaved-changes","保留规则待保存");
  enabled();
 });
 el('saveRewardKeepRules').addEventListener('click',e=>{
  const text=el('rewardKeepRules').value;
  void act(e,async scope=>{
   const result=await client().saveRewardKeepRules(text,scope);
   dirtyRewardKeep=false;
   return result;
  });
 });
 el('autoReload').addEventListener('change',e=>void act(e,s=>client().saveAutoReload(el('autoReload').checked,s)));
 function currentScope(){return globalThis.Cor3CenterIdentity?.snapshot()||null;}
 function syncJobTypes(jobs){
  if(!jobs)return;
  el('autoMarket').checked=jobs.autoEnabled;
  for(const input of shadow.querySelectorAll('[data-job-type]'))input.checked=jobs.types.includes(input.dataset.jobType);
 }
 function applyView(view){render(view);renderAutoRead(view.scope);}
 function renderAutoRead(scope){
  const result=globalThis.Cor3PageDataLoader?.status(),names={loadout:c3Copy("c3.label.loadout","配装"),expeditions:c3Copy("c3.copy.expeditions","远征"),drone:c3Copy("c3.copy.drone","无人机"),daily:c3Copy("c3.copy.daily","日常"),markets:c3Copy("c3.copy.markets","市场")};
  const own=samePageScope(result?.scope,scope);
  setText(el('autoRead'),own?(result.phase==='waiting'?c3Copy("c3.copy.automatic-reading-waits-for-the-current-task","自动读取等待当前任务结束（{value1}）",{value1:operationLabel(result.owner)}):result.phase==='loading'?c3Copy("c3.copy.automatically-reading","正在自动读取{value1}…",{value1:names[result.kind]||c3Copy('workflow.activity.currentOperation','当前操作')}):result.phase==='partial'?c3Copy("c3.copy.not-read-yet","尚未读到：{value1}",{value1:new Intl.ListFormat(formatTag('en-US')).format(result.failed.map(x=>names[x]||c3Copy('c3.label.not-read','未读取')))}):result.phase==='retrying'?c3Copy("c3.copy.reading-failed-temporarily-retrying","读取暂时失败，正在重试…"):''):c3Copy("c3.copy.waiting-for-page-permission-to-read-automatically","等待当前页面许可后自动读取"));
 }
 function showReadError(e){
  const local=globalThis.Cor3CenterIdentity?.snapshot(),reason=e.code||e.message;
  const sameDocument=samePageScope(local,current?.scope);
  if(reason==='PAGE_BINDING_UNAVAILABLE'&&local?.documentId)globalThis.Cor3CenterIdentity?.recheckBinding?.(local.documentId);
  stale=true;
  el('jobCard').dataset.phase='review';
  if(sameDocument){
   const shown=current;
   invalidatePresetPreview();
   syncJobTypes(shown.jobs);
   el('autoReload').checked=shown.autoReload!==false;
   if(showLiveJobsDuringRead(client()?.readStatus?.())){
    setCopy(el('autoMarketState'),'c3.copy.reading-failed-temporarily-retrying','读取暂时失败，正在重试…');
   }else{
    setCopy(el('autoMarketState'),'c3.copy.verifying-the-account-showing-the-last-known-settings','正在核对账号，显示上次读取的设置');
    shell.setTaskStatus?.({...shown.jobs?.batch,phase:'reconnecting'});
    setCopy(el('identity'),'c3.copy.rechecking-the-connection','{value1} · 连接正在重新核对',{value1:shown.scope.accountId});
    el('queue').dataset.tone='wait';
    setLocalized(el('queue'),()=>c3Copy('c3.job.staleQueue','操作状态暂未确认；保留上次读数\n{reading}',{reading:queueText(shown.queue)}));
    setLocalized(el('jobProgress'),()=>c3Copy('c3.job.staleProgress','最近读到：{reading}',{reading:jobStatusText(shown.jobs)}));
    renderJobTiming(null);
   }
   if(reason==='PAGE_RECHECKING')setText(el('notice'),'');
   else setCopy(el('notice'),'c3.copy.recovering-the-read-automatically-do-not-restart-the-task-or-refresh','正在自动恢复读取，请勿重复启动或刷新游戏');
   enabled();
   return;
  }
  current=null;
  cacheDatesKey=cacheLogsKey=null;
  resetPresets();
  dirtyMerc=dirtyDrone=dirtyRewardKeep=dirtyRewardSalePrice=false;
  renderStorageSummary(null);
  el('rewardSalePriceEnabled').checked=false;
  el('rewardSalePriceValues').hidden=true;
  el('rewardSaleUnitCredits').value=el('rewardSaleStackCredits').value='';
  savedExpeditionDrafts.merc=savedExpeditionDrafts.drone=null;
  el('expeditionMailNotice').hidden=true;
  el('rewardKeepRules').value='';
  for(const id of ['dailyCache','mercRetry','reloadHelp','mercDirty','droneDirty','notice','operation','rewardKeepStatus','rewardSalePriceStatus','expeditionMailNotice','mercDecision','mercDispatch','droneDispatch'])setText(el(id),'');
  setCopy(el('autoMarketState'),'c3.label.market-scheduling-status-will-appear-once-the-account-is-verified','账号确认后显示自动调度状态');
  const identityCode=globalThis.Cor3CenterIdentity?.status?.()?.code;
  setLocalized(el('identity'),()=>{
   const detail=['PAGE_ACCOUNT_UNAVAILABLE','PAGE_BINDING_UNAVAILABLE'].includes(reason)?identityLabels[identityCode]:'';
   return detail||errors[reason]||c3Copy('c3.copy.current-page-status-not-read','当前页面状态未读取');
  });
  shell.setTaskStatus?.(null);
  setCopy(el('jobProgress'),'c3.label.current-progress-is-unconfirmed','当前进度未确认');
  renderJobTiming(null);
  el('jobBar').hidden=el('resultDetails').hidden=true;
  resultsKey=marketScope=null;
  marketRows.clear();
  el('jobResults').replaceChildren();
  el('marketTimes').replaceChildren();
  setCopy(el('autoRead'),'c3.copy.waiting-for-page-permission-to-read-automatically','等待当前页面许可后自动读取');
  setCopy(el('mercAvailability'),'c3.copy.mercenaries-not-read','雇佣兵未读取');
  setCopy(el('droneAvailability'),'c3.label.drone-not-read','无人机未读取');
  setCopy(el('savedSettings'),'c3.copy.saved-settings-not-read','保存设置未读取');
  showQueue(null);
  setCopy(el('loadoutAt'),'c3.copy.loadout-updated-not-read','配装更新：未读取');
  setCopy(el('cache'),'c3.label.not-read','未读取');
  for(const id of ['hardware','software','mercenary','destination','droneLocation','droneMission']){
   const control=el(id);
   control.value='';
   options(control,[],c3Copy('c3.label.not-read','未读取'));
  }
  renderEquipment(null);
  renderSystemUsage(null);
  typeSelection.hardware.clear();
  typeSelection.software.clear();
  el('softwareTypes').replaceChildren();
  filterKeys.software='';
  for(const kind of ['merc','drone'])el(kind+'Goal').value='default';
  for(const id of ['maxCost','minCredits','mercInterval'])el(id).value='';
  shadow.querySelectorAll('input[type=checkbox]').forEach(x=>{x.checked=false;x.indeterminate=true;});
  setCopy(el('logs'),'c3.copy.current-page-logs-not-read','当前页面日志未读取');
  enabled();
 }
 function showLiveJobsDuringRead(status){
  if(!status?.queue||!samePageScope(status.scope,current?.scope))return false;
  const {scope,queue,batch}=status;
  const executor=globalThis.Cor3JobBatchFactory.executorStatus({...scope,...queue},scope,current.jobs?.reportedRunning);
  showQueue(queue);
  setLocalized(el('identity'),()=>c3Copy('c3.account.status','{account} · {status}',{
   account:scope.accountId,status:status.allowed?c3Copy('c3.copy.page-automation-allowed','页面许可开'):c3Copy('c3.copy.automation-paused','自动操作暂停')
  }));
  renderJobs({batch,executor,recent:current.jobs?.recent},null,false,false);
  if(!batch&&executor==='active')shell.setTaskStatus?.({phase:'running'},true);
  return true;
 }
 const canReadPanel=()=>!disposed&&!historyParked&&!panel.hidden;
 const canPollPanel=()=>canReadPanel()&&document.visibilityState!=='hidden';
 const reader=createViewReader({
  scope:currentScope,visible:canReadPanel,apply:applyView,failed:showReadError,
  request:scope=>client()?.read(scope)??Promise.reject(Error('PAGE_CLIENT_NOT_READY')),
 });
 function verifyVisibleScope(){
  if(current&&!samePageScope(current.scope,currentScope())){
   reader.invalidate();
   showReadError({code:'PAGE_CHANGED'});
  }
 }
 function read(){
  if(!canReadPanel())return Promise.resolve();
  verifyVisibleScope();
  renderSolverStatus();
  renderAutoRead(currentScope());
  return busy?Promise.resolve():reader.read();
 }
 async function act(event,fn,success){
  if(!event.isTrusted){setCopy(el('notice'),"c3.copy.use-an-actual-click-to-operate-this-control","请使用真实点击操作此按钮");return false;}
  verifyVisibleScope();
  if(disposed||historyParked||busy||stale||!current?.allowed)return false;
  const scope={...current.scope},generation=++actionGeneration;
  reader.invalidate();
  busy=true;
  enabled();
  let notice,saved=false;
  try{
   const result=await fn(scope);
   saved=result.phase==='saved';
   notice=()=>success?.(result)||(result.phase==='queued'?c3Copy("c3.copy.queued-waiting-to-run","已排队，等待执行"):result.phase==='saved'?c3Copy("c3.copy.settings-saved-and-verified","设置已保存并读回确认"):c3Copy("c3.copy.request-sent-check-the-result-in-the-game","请求已发出，请核对游戏结果"));
  }catch(e){
   notice=()=>errors[e.code||e.message]||c3Copy("c3.copy.operation-unconfirmed-read-status-and-logs","操作未确认，请读取状态与日志");
  }
  if(generation!==actionGeneration)return false;
  try{
   if(!panel.hidden&&samePageScope(currentScope(),scope))await reader.read();
   if(generation!==actionGeneration)return false;
   verifyVisibleScope();
   if(!panel.hidden&&(!stale||saved)&&samePageScope(currentScope(),scope))setLocalized(el('notice'),notice);
  }finally{
   if(generation===actionGeneration){busy=false;enabled();void readPresetPreview();schedule();}
  }
  return true;
 }
 function schedule(){
  clearTimeout(timer);
  if(!canPollPanel())return;
  const reading=globalThis.Cor3PageDataLoader?.status()?.phase==='loading';
  const pending=['queued','requested'].includes(current?.operation?.phase);
  const active=globalThis.Cor3JobBatchFactory?.isActivePhase(current?.jobs?.batch?.phase);
  const delay=stale?4000:pending||reading?1500:active?3000:5000;
  timer=setTimeout(async()=>{if(!busy&&canPollPanel())await read();schedule();},delay);
 }
 const unsubscribeJobs=client()?.onJobsState?.(event=>{
  sampleStatus();
  if(!canPollPanel()||stale||!samePageScope(currentScope(),event.scope))return;
  const next=mergeJobEvent(current,event);
  if(!next)return;
  const previous=current?.jobs?.batch;
  current=next;
  showQueue(current.queue);
  if(event.batch?.phase==='reconnecting')stale=true;
  renderJobs(current.jobs,previous);enabled();
 });
 kitGuide=globalThis.Cor3LoadoutFinder?.mount({
  panel:el('loadoutGuide'),profiles:globalThis.Cor3LoadoutPresets.blueprints,client,observedScope:currentScope,
  state:()=>{
   if(!canPollPanel()||host.dataset.view!=='operations'||!el('loadoutSection').open||!el('loadoutGuide').open||
    stale||!current?.allowed||!samePageScope(current.scope,currentScope()))return null;
   const q=current.queue;
   return {scope:current.scope,idle:!busy&&!presetEquipmentPending()&&!q?.active&&!q?.blocked&&!q?.queued?.length,
    stamp:JSON.stringify([suggestionStamp(current),current.cache.marketDataUpdatedAt,current.cache.darkMarketDataUpdatedAt,
      current.cache.soyuzMarketDataUpdatedAt,current.cache.usolMarketDataUpdatedAt])};
  },
  t:(key,values)=>c3Copy(key,'',values),
  preview:renderPresetSteps,error:code=>errors[code]||errors.PAGE_PRESET_CHANGED,
  apply:(event,token)=>void act(event,scope=>client().applyLoadoutSuggestion(token,scope))
 });
 const unsubscribeLanguage=globalThis.Cor3UiLanguage?.onChanged?.(()=>{
  if(typeof kitGuide!=='undefined')kitGuide?.translate();
  for(const kind of ['merc','drone'])options(el(kind+'Goal'),expeditionGoals(kind));
  if(!canReadPanel()){sampleStatus();return;}
  verifyVisibleScope();
  renderSolverStatus();
  if(current){
   if(stale){
    renderResultTitle(current.jobs);
    renderJobResults(current.jobs);
    renderMercChoices(current);
    renderDroneDestinations(current);
    renderAccountDetails(current);
    enabled();
   }else render(current,false);
   if(presetPreview)renderPresetSteps(presetPreview.steps||[]);
   if(suggestionResult)renderPresetSteps(suggestionResult.steps,el('presetSuggestSteps'));
  }else{
   for(const id of ['hardware','software','mercenary','destination','droneLocation','droneMission'])
    options(el(id),[],c3Copy('c3.label.not-read','未读取'));
   renderSystemUsage(null);
   enabled();
  }
  renderAutoRead(currentScope());
  for(const [node,renderText] of localizedText)writeText(node,renderText());
 });
 shell.onOpen(tab=>{if(tab==='status')return;if(panel.hidden)sampleStatus(true);globalThis.Cor3PageDataLoader?.ensure();host.dataset.view=tab;panel.inert=panel.hidden=false;el('jobsArea').inert=el('jobsArea').hidden=tab!=='tasks';el('operationsArea').inert=el('operationsArea').hidden=tab!=='operations';void read();schedule();});
 shell.onClose(()=>{presetDeleteArmed=false;invalidatePresetPreview();for(const choice of choices.values())choice.close?.();host.dataset.view='closed';panel.inert=panel.hidden=true;clearTimeout(timer);sampleStatus();});
 const selectedJobTypes=()=>[...shadow.querySelectorAll('[data-job-type]')].filter(x=>x.checked).map(x=>x.dataset.jobType);
 async function saveJobSettings(event){
  const enabled=el('autoMarket').checked,types=selectedJobTypes();
  if(!await act(event,scope=>client().saveAutoMarket(enabled,types,scope)))syncJobTypes(current?.jobs);
 }
 el('autoMarket').addEventListener('change',event=>void saveJobSettings(event));
 el('jobTypes').addEventListener('change',event=>void saveJobSettings(event));
 el('runJobs').addEventListener('click',e=>void act(e,scope=>client().runJobs([...shadow.querySelectorAll('[data-job-type]')].filter(x=>x.checked).map(x=>x.dataset.jobType),scope),()=>c3Copy("c3.copy.batch-queued-progress-updates-automatically","本轮已加入队列，进度会自动更新")));
 el('stopJobs').addEventListener('click',e=>void act(e,scope=>client().stopJobs(scope),()=>c3Copy("c3.copy.cancellation-requested-waiting-for-the-current-step","已请求取消本轮，等待当前步骤结束")));
 el('state').addEventListener('click',()=>void read());
 shadow.querySelectorAll('[data-refresh]').forEach(button=>button.addEventListener('click',e=>void act(e,s=>client().refresh(button.dataset.refresh,s))));
 for(const [button,kind,install]of [['equipHardware','hardware',true],['equipSoftware','software',true],['unequipSoftware','software',false]])el(button).addEventListener('click',event=>{const id=el(kind).value;void act(event,scope=>client().equip(kind,id,install,scope));});
 el('loadoutSection').addEventListener('toggle',() => {
  if (!el('loadoutSection').open) {
   kitGuide?.reset();
   presetDeleteArmed=false;
   invalidatePresetPreview();
   return;
  }
  renderLoadout(current);
  renderSystemUsage(current);
  if(el('loadoutPresetsSection').open)renderLoadoutPresets(current);
  enabled();
 });
 el('loadoutPresetsSection').addEventListener('toggle',()=>{
  if(el('loadoutPresetsSection').open)renderLoadoutPresets(current);
  else{
   presetDeleteArmed=false;
   invalidatePresetPreview();
  }
  syncPresetControls();
 });
 el('presetSuggestSection').addEventListener('toggle',()=>{
  if(el('presetSuggestSection').open)renderLoadoutSuggestion(current);
  else clearLoadoutSuggestion();
 });
 for(const key of ['presetBest','presetWeakest'])el(key).addEventListener('click',event=>{
  if(!event.isTrusted||el(key).disabled||el(key).getAttribute('aria-pressed')==='true')return;
  for(const id of ['presetBest','presetWeakest'])el(id).setAttribute('aria-pressed',String(key===id));
  const weak=key==='presetWeakest',field=el('presetPower');
  field.min=weak?'1':'0';
  if(weak&&Number(field.value)===0)field.value='1';
  if(weak)setCopy(el('presetPowerLabel'),'c3.minimumPower','最低能力');
  else setCopy(el('presetPowerLabel'),'c3.planPower','能力要求（0 取最高）');
  clearLoadoutSuggestion();renderLoadoutSuggestion(current);
 });
 el('presetPower').addEventListener('input',()=>{
  clearLoadoutSuggestion();renderLoadoutSuggestion(current);
 });
 el('presetApplySuggestion').addEventListener('click',event=>{
  const token=suggestionResult?.token;
  if(!event.isTrusted||!token||el('presetApplySuggestion').disabled||!canReadLoadoutSuggestion()||suggestionStamp(current)!==suggestionAt)return;
  clearLoadoutSuggestion();
  void act(event,scope=>client().applyLoadoutSuggestion(token,scope));
 });
 el('presetSuggestRoles').addEventListener('click',event=>{
  if(!event.isTrusted)return;
  const row=event.target.closest('button');
  if(row&&!row.disabled&&el('presetSuggestRoles').contains(row))void readLoadoutSuggestion(current?.loadout.suggestionRoles?.[Number(row.value)],row.value);
 });
 el('presetName').addEventListener('input',syncPresetControls);
 function saveCurrentPreset(event){
  const name=presetDraftName(),allowOverwrite=willReplacePreset(name);
  if(el('presetSave').disabled||!canReadPresetPreview())return;
  void act(event,async scope=>{
   const result=await client().saveLoadoutPreset(name,scope,allowOverwrite);
   if(samePageScope(currentScope(),scope)){
    el('presetName').value='';
    presetSelection={kind:'saved',name:result.name||name};
    presetDeleteArmed=false;
    invalidatePresetPreview();
   }
   return result;
  },()=>c3Copy("c3.copy.current-loadout-saved-as-a-preset","已保存当前配装方案"));
 }
 el('presetSave').addEventListener('click',saveCurrentPreset);
 el('presetName').addEventListener('keydown',event=>{
  if(event.key!=='Enter'||event.isComposing)return;
  event.preventDefault();
  saveCurrentPreset(event);
 });
 el('presetChoices').addEventListener('click',event=>{
  if(!event.isTrusted)return;
  const row=event.target.closest('button');
  if(row&&!row.disabled&&el('presetChoices').contains(row))selectPreset('saved',row.value);
 });
 el('presetRestore').addEventListener('click',event=>{
  if(event.isTrusted&&!el('presetRestore').disabled)selectPreset('restore');
 });
 el('presetDelete').addEventListener('click',event=>{
  if(!event.isTrusted||el('presetDelete').disabled||presetSelection?.kind!=='saved')return;
  if(!presetDeleteArmed){
   presetDeleteArmed=true;
   syncPresetControls();
   return;
  }
  const {name}=presetSelection;
  void act(event,async scope=>{
   const result=await client().deleteLoadoutPreset(name,scope);
   if(samePageScope(currentScope(),scope)){
    presetSelection=null;
    presetDeleteArmed=false;
    invalidatePresetPreview();
   }
   return result;
  },()=>c3Copy("c3.copy.loadout-preset-deleted","已删除配装方案"));
 });
 el('presetApply').addEventListener('click',event=>{
  const selection=presetSelection,stamp=presetPreview?.stamp;
  if(!selection||!stamp||el('presetApply').disabled||!canReadPresetPreview())return;
  void act(event,scope=>selection.kind==='restore'
   ?client().restoreLoadoutPreset(scope,stamp):client().applyLoadoutPreset(selection.name,scope,stamp));
 });
 for (const kind of ['hardware','software']) {
  el(kind+'Types').addEventListener('keydown', event => {
   const keys = ['ArrowLeft','ArrowRight','Home','End'];
   if (!keys.includes(event.key)) return;
   const buttons = Array.from(el(kind+'Types').children);
   const index = buttons.indexOf(event.target);
   if (index < 0) return;
   const last = buttons.length - 1;
   const target = {Home:0, End:last, ArrowLeft:(index+last)%buttons.length, ArrowRight:(index+1)%buttons.length}[event.key];
   event.preventDefault();
   buttons[target].focus();
  });
 }
 for(const name of ['hardware','software'])el(name).addEventListener('change',()=>{typeSelection[name].set(loadoutFilter[name],el(name).value);renderEquipment(current);enabled();});
 for(const kind of ['hardware','software'])el(kind+'Types').addEventListener('click',event=>{const button=event.target.closest('[data-loadout-type]');if(!current||!button||!el(kind+'Types').contains(button))return;typeSelection[kind].set(loadoutFilter[kind],el(kind).value);loadoutFilter[kind]=button.dataset.loadoutType;for(const choice of choices.values())choice.close?.();renderLoadout(current);enabled();});
 for(const id of ['droneTarget','droneDurability']){
  el(id).addEventListener('input',()=>repairSettingsValid(false));
  el(id).addEventListener('blur',()=>repairSettingsValid(true));
 }
 el('droneLocation').addEventListener('change',()=>{
  const saved=savedExpeditionDrafts.drone;
  el('droneMission').value=saved?.droneLocation===el('droneLocation').value?saved.droneMission:'';
  renderDroneDestinations(current);
 });
 for(const event of ['input','change']){
  el('mercForm').addEventListener(event,()=>{markExpeditionDraft('merc');syncMercSettings(!el('mercForm').disabled);});
  el('droneForm').addEventListener(event,()=>{markExpeditionDraft('drone');enabled();});
 }
 for(const [kind,save]of [['merc','saveMerc'],['drone','saveDrone']])el(save).addEventListener('click',e=>void act(e,async scope=>{
  const patch=expeditionPatch(kind);
  if(kind==='drone'&&('repairTarget' in patch||'repairDurabilityThreshold' in patch)&&!repairSettingsValid(true)){
   if(el('droneRepair').checked){
    el('droneRepairSettings').open=true;
    el('droneTarget').focus();
    throw Object.assign(Error('PAGE_SETTING_INVALID'),{code:'PAGE_SETTING_INVALID'});
   }
   delete patch.repairTarget;delete patch.repairDurabilityThreshold;
  }
  const location=kind==='drone'?el('droneLocation').value||null:undefined;
  try{
   const result=await client()[save](patch,scope,location);
   if(samePageScope(currentScope(),scope))setExpeditionDirty(kind,false);
   return result;
  }catch(e){
   const stalePin=kind==='drone'&&Object.hasOwn(patch,'missionId')&&!Object.hasOwn(patch,'locationConfigId')&&e.code==='PAGE_SELECTION_UNAVAILABLE';
   if((e.code==='PAGE_DRONE_LOCATION_CHANGED'||stalePin)&&samePageScope(currentScope(),scope))rejectedDroneLocationScope=scope;
   throw e;
  }
 },result=>result.phase==='saved'?c3Copy('workflow.dispatch.saved','设置已保存。出动状态：{status}',{status:dispatchStatus(kind,current)}):null));
 el('autoMarket').indeterminate=true;
 function refreshVisiblePanel(event){
  if(event?.isTrusted===false||disposed||historyParked)return;
  if(document.visibilityState==='hidden'){
   reader.invalidate();
   presetDeleteArmed=false;
   invalidatePresetPreview();
   syncPresetControls();
   clearTimeout(timer);
   return;
  }
  if(!canReadPanel())return;
  if(current&&!stale)showReadError({code:'PAGE_RECHECKING'});
  void read();
  schedule();
 }
 function startStatusTimer(){sampleStatus();statusTimer=setInterval(sampleStatus,5000);}
 function restore(event){
  if(event?.isTrusted===false||event?.persisted!==true||!historyParked)return;
  historyParked=false;startStatusTimer();
 }
 function hide(event){
  if(event?.isTrusted===false)return;
  reader.invalidate();presetDeleteArmed=false;invalidatePresetPreview();clearTimeout(timer);clearInterval(statusTimer);statusTimer=null;
  ++actionGeneration;busy=false;historyParked=event?.persisted===true;
  if(historyParked){showReadError({code:'PAGE_CHANGED'});return;}
  disposed=true;unsubscribeJobs?.();kitGuide?.reset();unsubscribeLanguage?.();document.removeEventListener('visibilitychange',refreshVisiblePanel);window.removeEventListener('pageshow',restore);window.removeEventListener('pagehide',hide);host.remove();
 }
 enabled();startStatusTimer();
 document.addEventListener('visibilitychange',refreshVisiblePanel);
 window.addEventListener('pagehide',hide);
 window.addEventListener('pageshow',restore);
})();
