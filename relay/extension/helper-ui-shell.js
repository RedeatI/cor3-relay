/* One movable surface shared by status, operations and one-round jobs. */
(function(root){'use strict';
 const panelWidth=408;
 const tabNames={tasks:['任务','Tasks'],operations:['操作','Operations','Ops'],status:['状态','Status']};
 const finite=(value,fallback)=>Number.isFinite(value)?value:fallback;
 const clamp=(value,min,max)=>Math.max(min,Math.min(value,Math.max(min,max)));
 function viewport(win){const vv=win.visualViewport;return {width:Math.max(1,Math.min(win.innerWidth,finite(vv?.width,win.innerWidth))),height:Math.max(1,Math.min(win.innerHeight,finite(vv?.height,win.innerHeight))),left:Math.max(0,finite(vv?.offsetLeft,0)),top:Math.max(0,finite(vv?.offsetTop,0))};}
 function anchorPoint(anchor,{width,height}){return {x:anchor.horizontal==='right'?width-46-anchor.offsetX:anchor.offsetX,y:anchor.vertical==='top'?anchor.offsetY:height-32-anchor.offsetY};}
 function anchorFor({x,y},{width,height}){const horizontal=x<=(width-46)/2?'left':'right',vertical=y<=(height-32)/2?'top':'bottom';return {horizontal,vertical,offsetX:Math.max(0,horizontal==='left'?x:width-x-46),offsetY:Math.max(0,vertical==='top'?y:height-y-32)};}
 function restorePosition(raw,view){
  const fallback={horizontal:'left',vertical:'bottom',offsetX:12,offsetY:20};
  if(raw?.version===2&&['left','right'].includes(raw.horizontal)&&['top','bottom'].includes(raw.vertical)&&Number.isFinite(raw.offsetX)&&raw.offsetX>=0&&Number.isFinite(raw.offsetY)&&raw.offsetY>=0)return {horizontal:raw.horizontal,vertical:raw.vertical,offsetX:raw.offsetX,offsetY:raw.offsetY};
  // Legacy pixels did not record the original viewport; recover once at the bottom, without touching account settings.
  if(Number.isFinite(raw?.x)&&Number.isFinite(raw?.y)){const p=layout({...view,x:raw.x,y:view.height-52});return {...anchorFor({x:p.x,y:p.y},view),vertical:'bottom',offsetY:20};}
  return fallback;
 }
 function layout({width,height,x,y,panelHeight=470}){
  width=Math.max(1,finite(width,380));height=Math.max(1,finite(height,600));
  const margin=Math.min(8,width/4,height/4),gap=Math.min(8,height/8),w=Math.max(1,Math.min(panelWidth,width-margin*2)),buttonW=Math.min(46,Math.max(1,width-margin*2)),buttonH=Math.min(32,Math.max(1,height-margin*2));
  const bx=clamp(finite(x,margin),margin,width-buttonW-margin),by=clamp(finite(y,height-buttonH-20),margin,height-buttonH-margin);
  const above=Math.max(0,by-margin-gap),below=Math.max(0,height-by-buttonH-margin-gap),up=above>=below;
  const h=Math.max(1,Math.min(finite(panelHeight,470),up?above:below,Math.max(1,Math.floor(height*.72))));
  return {x:bx,y:by,buttonWidth:buttonW,buttonHeight:buttonH,width:w,height:h,maxHeight:h,left:clamp(bx<width/2?bx:bx+buttonW-w,margin,width-w-margin),top:clamp(up?by-h-gap:by+buttonH+gap,margin,height-h-margin)};
 }
 function create({doc=root.document,win=root.window,storage=(root.chrome||root.browser)?.storage?.local}={}){
  if(!doc?.body)return null;const host=doc.createElement('div');host.id='cor3-helper-shell';host.style.cssText='position:fixed;inset:0;z-index:2147483647;pointer-events:none';
  const runtime=(root.chrome||root.browser)?.runtime;
  const coverUrl=runtime?.getURL?.('art/relay-orbit.webp');
  const cover=coverUrl?'url('+JSON.stringify(coverUrl)+')':'none';
  host.style.setProperty?.('--c3-cover',cover);
  host.style.setProperty?.('--c3-panel-width',panelWidth+'px');
  const shadow=host.attachShadow({mode:'open'});shadow.innerHTML=`<style>
  :host{
   --c3-ink:#e7f4f7;--c3-muted:#a5bec9;--c3-accent:#83d2e0;
   --c3-ui-font:system-ui,sans-serif;--c3-code-font:ui-monospace,Consolas,monospace;
   font:12px/1.5 var(--c3-ui-font);color:var(--c3-ink);color-scheme:dark
  }
  :host([lang|="zh"]){
   --c3-ui-font:"Microsoft YaHei UI","Microsoft YaHei","PingFang SC","Noto Sans CJK SC","Noto Sans SC",system-ui,sans-serif;
   --c3-code-font:Consolas,ui-monospace,var(--c3-ui-font);
  }
  *{box-sizing:border-box}
  button{font:inherit;color:inherit;cursor:pointer;padding:0;border:0;background:none}
  button:focus-visible{outline:2px solid #a9e9f0;outline-offset:2px}
  #launcher{
   position:fixed;pointer-events:auto;width:46px;height:32px;touch-action:none;border-radius:13px;
   border:1px solid #41697a;color:#b9e6ec;background:linear-gradient(150deg,#254958,#112733 75%);
   font:700 12px ui-monospace,Consolas,monospace;box-shadow:inset 0 1px #d8f5ff20,0 4px 14px #02070c9c
  }
  #launcher[data-wide-glyphs=true]{font-family:var(--c3-ui-font)}
  #launcher:is(:hover,[aria-expanded=true]){background:#245060;border-color:#75b5c3;color:#effdff}
  #launcher[data-phase=running]{border-color:#78bdcc}
  #launcher[data-phase=complete]{color:#abe1c9}
  #launcher:is([data-phase=blocked],[data-phase=unconfirmed]){color:#f1ca8d}
  #window{
   position:fixed;pointer-events:auto;width:var(--c3-panel-width,408px);border:1px solid #375968;border-top-color:#598c9b;
   border-radius:17px;background:#0b1720;box-shadow:0 16px 42px #02070cc7,0 0 16px #25475533;
   overscroll-behavior:contain;scrollbar-gutter:stable;scrollbar-width:thin;scrollbar-color:#456673 transparent;
   scroll-padding-block-start:106px;overflow-x:hidden;overflow-y:auto
  }
  #window[hidden],.body[hidden]{display:none}
  #window[data-theme=abyss]{--relay-accent:#7bcbff;--relay-base:#0c1424}
  #window[data-theme=void]{--relay-accent:#fc9693;--relay-base:#190f15}
  #window[data-theme=nebula]{--relay-accent:#ceadff;--relay-base:#151224}
  #window[data-theme=tactical]{--relay-accent:#b7dd86;--relay-base:#121b12}
  #window[data-theme=cyberpunk]{--relay-accent:#f39bcf;--relay-base:#1b1022}
  #window[data-theme=ocean]{--relay-accent:#5ce4ea;--relay-base:#061e28}
  #window[data-theme=ember]{--relay-accent:#f4bf79;--relay-base:#1c1714}
  #window[data-theme=arctic]{--relay-accent:#b6dffe;--relay-base:#111926}
  #window[data-theme=original]{--relay-accent:#8be9fd;--relay-base:#1e1e2f}
  #window[data-theme]{
   background:linear-gradient(168deg,color-mix(in srgb,var(--relay-accent,#83d2e0) 5%,transparent),transparent 170px),var(--relay-base,#0b1720);
   border-color:color-mix(in srgb,var(--relay-accent,#83d2e0) 40%,#0b1720)
  }
  #window[data-theme]:not([data-theme=default]) #panelChrome{background:var(--relay-base)}
  #window[data-theme]:not([data-theme=default]) nav{--c3-tab-accent:var(--relay-accent);background:color-mix(in srgb,var(--relay-base) 92%,black)}
  #window[data-theme]:not([data-theme=default]) nav::before{
   background:linear-gradient(150deg,color-mix(in srgb,var(--relay-accent) 24%,var(--relay-base)),color-mix(in srgb,var(--relay-accent) 16%,var(--relay-base)))
  }
  #panelChrome{
   position:sticky;top:0;z-index:2;padding-bottom:7px;
   background:#101f2a;border-bottom:1px solid #304b58;
   box-shadow:0 5px 10px #070e1759
  }
  header{
   min-height:57px;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:7px;
   padding:8px 11px 7px 13px;touch-action:none;cursor:move;
   background:linear-gradient(124deg,#162e3b,#0d1c27 58%,#14242f)
  }
  #window:not([hidden]):not([data-short=true]) header{
   background-image:linear-gradient(90deg,#112735 0%,#0b1c286b 45%,#0b182239 84%,#0b182276),
    linear-gradient(0deg,#101f2a,transparent 56%),var(--c3-cover);
   background-size:auto,auto,max(100%,355px) auto;background-position:center,center,center 52%;
   background-repeat:no-repeat;
  }
  #brand{display:flex;flex-wrap:wrap;align-items:center;min-width:0;gap:3px 7px}
  #brand::before{
   content:'';flex:0 0 18px;height:18px;border-radius:6px;border:1px solid #577d8c;
   background:radial-gradient(circle,#b6e7eb 0 2px,#488190 2.4px 3.3px,transparent 3.8px),
    radial-gradient(ellipse at 30% 24%,#2b5766,#101f2a);
   box-shadow:inset 0 1px #d2f8ff24;
  }
  #brand strong{
   font:680 15px/1.2 system-ui,sans-serif;color:#f4fbff;letter-spacing:-.025em;
   min-width:0;overflow-wrap:anywhere;
   text-shadow:0 1px 6px #051018;
  }
  #version{
   flex:none;color:#b9cdd6;background:#0b1b26c9;border:1px solid #3d5867;
   border-radius:4px;padding:0 4px;font:500 9px/14px ui-monospace,Consolas,monospace;white-space:nowrap;
  }
  #close{
   flex:none;width:27px;height:27px;border-radius:8px;border:1px solid #547385;
   font-size:18px;line-height:24px;color:#e0eff2;background:#0c1c27ca;
  }
  #close:hover{background:#264653;color:#fff}
  nav{
   position:relative;isolation:isolate;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));
   margin-inline:9px;padding:3px;border-radius:10px;background:#0b1721;box-shadow:inset 0 0 0 1px #34505d;
  }
  nav::before{
   content:'';position:absolute;z-index:-1;top:3px;bottom:3px;left:3px;width:calc((100% - 6px) / 3);
   border-radius:7px;pointer-events:none;background:linear-gradient(163deg,#254858,#1a3444);
   box-shadow:inset 0 -2px var(--c3-tab-accent,#84cfdf),inset 0 1px #daffff17;
   transform:translateX(var(--tab-offset,0%))
  }
  nav::after{
   content:'';position:absolute;inset:2px auto 3px 3px;width:calc((100% - 6px) / 3);z-index:-1;
   transform:translateX(var(--tab-offset,0%));border-radius:50%;pointer-events:none;
   background:radial-gradient(ellipse at 50% 115%,color-mix(in srgb,var(--c3-tab-accent,#84cfdf) 26%,transparent),transparent 68%)
  }
  #window[data-view=operations] nav{--tab-offset:100%;--c3-tab-accent:#72d4bb}
  #window[data-view=status] nav{--tab-offset:200%;--c3-tab-accent:#aabfe9}
  nav button{
   min-width:0;min-height:29px;padding:3px 5px;border-radius:7px;color:#b7cad4;
   font-weight:560;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;
  }
  nav button::before{
   content:'';display:inline-block;vertical-align:-1px;margin-inline-end:5px;
   width:9px;height:9px;border:1px solid currentColor;opacity:.75;
  }
  #tabTasks::before{border-radius:2px;background:linear-gradient(currentColor,currentColor) center/5px 1px no-repeat}
  #tabOperations::before{width:9px;height:8px;border-width:1px 0;transform:skewY(-18deg)}
  #tabStatus::before{border-radius:50%;background:radial-gradient(circle,currentColor 0 1px,transparent 1.4px)}
  nav button:not([aria-selected=true]):hover{color:#ecf8ff;background:#182f3c}
  nav button[aria-selected=true]{color:#f1fbff;font-weight:700}
  :host([lang|="zh"]) nav button{font-size:13px;color:#cbdee7}
  :host([lang|="zh"]) nav button[aria-selected=true]{color:#f1fbff}
  nav button:focus-visible{outline-offset:-2px}
  #tabOperationsShort{display:none}
  #window[data-narrow=true] #tabOperationsFull{display:none}
  #window[data-narrow=true] #tabOperationsShort{display:inline}
  #window[data-narrow=true] nav{margin-inline:6px}
  #window[data-narrow=true] header{padding-inline:7px;gap:4px}
  #window[data-narrow=true] #brand{column-gap:4px}
  #window[data-narrow=true] #brand::before{display:none}
  #window[data-short=true]{scroll-padding-block-start:71px}
  #window[data-short=true] #panelChrome{padding-bottom:4px}
  #window[data-short=true] header{min-height:0;padding-block:3px}
  #window[data-short=true] #brand strong{font-size:13px}
  #window[data-short=true] nav button{min-height:25px}
  @media(max-width:350px){nav button::before{display:none}}
  @media(forced-colors:active){
   #window:not([hidden]):not([data-short=true]) header{background-image:none}
   nav button[aria-selected=true]{outline:1px solid Highlight;outline-offset:-3px}
  }
  .body{min-width:0;overflow-wrap:anywhere;padding:9px 10px 12px}
  #window[data-narrow=true] .body{padding-inline:6px}
  @media (prefers-reduced-motion:no-preference){
   @keyframes c3-panel-enter{from{opacity:.4;transform:perspective(950px) translateY(6px) rotateX(2deg) scale(.985)}to{opacity:1;transform:none}}
   #window:not([hidden]){transform-origin:50% 88%;animation:c3-panel-enter 185ms cubic-bezier(.2,.75,.3,1)}
   #window:not([hidden]) #panelChrome::after{
    content:'';position:absolute;inset:auto 0 -1px;height:1px;pointer-events:none;
    background:linear-gradient(95deg,transparent 36%,#70cbd666,#b0f9ff 50%,#70cbd666,transparent 64%) 100% 0/275% 100%;
    animation:c3-link 560ms ease-out both
   }
   @keyframes c3-link{to{background-position:0 0;opacity:0}}
   nav::before{transition:transform 205ms cubic-bezier(.25,.83,.26,1.07),box-shadow 160ms ease}
   nav::after{transition:transform 300ms cubic-bezier(.32,.7,.24,1)}
   nav:has(button:active)::before{border-radius:18px}
   #window:not([hidden]) #brand::before{animation:c3-lock 480ms cubic-bezier(.2,.76,.3,1)}
   @keyframes c3-lock{0%{scale:.8;opacity:.6}52%{scale:1.12;box-shadow:0 0 10px #8debff54}}
   #launcher,#close,nav button{transition:background-color 120ms ease-out,color 120ms ease-out,border-color 120ms ease-out}
  }
  ::slotted(*){min-width:0;max-width:100%;overflow-wrap:anywhere}
  </style><button id="launcher" type="button" title="COR3 Relay" aria-label="打开 COR3 Relay" aria-expanded="false" aria-controls="window">C3</button>
  <section id="window" aria-label="COR3 Relay" data-i18n-aria-label-key="c3.panel.title" hidden inert><div id="panelChrome">
   <header id="grip"><div id="brand"><strong data-i18n-key="c3.panel.title">COR3 Relay</strong><span id="version"></span></div><button id="close" type="button" aria-label="关闭面板" data-i18n-aria-label-key="c3.panel.close" data-i18n-title-key="c3.panel.close">×</button></header>
   <nav role="tablist">
    <button type="button" role="tab" id="tabTasks" data-tab="tasks" data-i18n-key="c3.tabs.tasks" data-i18n-title-key="c3.tabs.tasks" data-i18n-aria-label-key="c3.tabs.tasks" aria-controls="controls">任务</button>
    <button type="button" role="tab" id="tabOperations" data-tab="operations" data-i18n-title-key="c3.tabs.operations" data-i18n-aria-label-key="c3.tabs.operations" aria-controls="controls"><span id="tabOperationsFull" data-i18n-key="c3.tabs.operations">操作</span><span id="tabOperationsShort" aria-hidden="true" data-i18n-key="c3.tabs.operationsShort">操作</span></button>
    <button type="button" role="tab" id="tabStatus" data-tab="status" data-i18n-key="c3.tabs.status" data-i18n-title-key="c3.tabs.status" data-i18n-aria-label-key="c3.tabs.status" aria-controls="status">状态</button>
   </nav>
  </div><div class="body" id="controls" role="tabpanel" aria-labelledby="tabTasks"><slot name="controls"></slot></div><div class="body" id="status" role="tabpanel" aria-labelledby="tabStatus"><slot name="status"></slot></div></section>`;
  root.Cor3RelayMotion?.install(shadow);
  doc.body.append(host);const panel=shadow.getElementById('window'),launcher=shadow.getElementById('launcher'),opened=new Set(),closed=new Set();
  const mounted=new Set();
  launcher.setAttribute('data-language-raw','');launcher.style.padding='0 3px';launcher.style.whiteSpace='nowrap';launcher.style.overflow='hidden';launcher.style.textOverflow='ellipsis';
  let selected='tasks',anchor=restorePosition(null,viewport(win)),point=anchorPoint(anchor,viewport(win)),drag=null,suppressClick=false,savedTimer,wasBusy=false,positionTouched=false,layoutFrame=null,busyFrame=null;
  root.Cor3UiLanguage?.observe?.(shadow);
  const manifest=runtime?.getManifest?.();
  shadow.getElementById('version').textContent=manifest?.version_name||manifest?.version||'2.5.6';
  function styles(node,values){for(const [key,value]of Object.entries(values))if(node.style[key]!==value)node.style[key]=value;}
  function place(){
   const view=viewport(win),desired=drag?point:anchorPoint(anchor,view),bounds=layout({...view,...desired});
   const narrow=String(bounds.width<220),short=String(view.height<390);
   if(panel.dataset.narrow!==narrow)panel.dataset.narrow=narrow;
   if(panel.dataset.short!==short)panel.dataset.short=short;
   styles(panel,{width:bounds.width+'px'});
   const contentHeight=panel.hidden?0:panel.scrollHeight;
   const p=contentHeight>0?layout({...view,...desired,panelHeight:contentHeight+2}):bounds;
   point={x:p.x,y:p.y};
   styles(launcher,{left:p.x+view.left+'px',top:p.y+view.top+'px',width:p.buttonWidth+'px',height:p.buttonHeight+'px'});
   styles(panel,{left:p.left+view.left+'px',top:p.top+view.top+'px',maxHeight:p.maxHeight+'px'});
  }
  function schedulePlace(){if(layoutFrame!==null)return;if(typeof win.requestAnimationFrame!=='function'){place();return;}layoutFrame=win.requestAnimationFrame(()=>{layoutFrame=null;place();});}
  const pageMotion=win.matchMedia?.('(prefers-reduced-motion: no-preference)');
  let pageTransition;
  function stopPageTransition(){
   pageTransition?.cancel();
   pageTransition=null;
  }
  const tabScroll=new Map();
  function show(tab=selected){
   const next=Object.hasOwn(tabNames,tab)?tab:'tasks';
   const previous=selected,wasOpen=!panel.hidden;
   if(wasOpen&&previous===next)return;
   stopPageTransition();
   if(wasOpen)tabScroll.set(previous,panel.scrollTop);
   if(wasOpen)for(const fn of closed)fn(previous);
   selected=next;
   panel.dataset.view=next;
   wasBusy=root.Cor3PageBusy?.()===true;
   panel.hidden=false;
   panel.inert=false;
   launcher.setAttribute('aria-expanded','true');
   const controls=shadow.getElementById('controls');
   controls.hidden=next==='status';
   const status=shadow.getElementById('status');
   status.hidden=next!=='status';
   controls.inert=controls.hidden;
   status.inert=status.hidden;
   controls.setAttribute('aria-labelledby',next==='operations'?'tabOperations':'tabTasks');
   for(const button of tabs){const active=button.dataset.tab===next;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;}
   for(const fn of opened)fn(next);
   if(previous!==next)panel.scrollTop=tabScroll.get(next)||0;
   if(!wasOpen){
    if(!panel.hidden){
     gameObserver?.observe(doc.body,{childList:true,subtree:true});
     observer?.observe(panel);
     for(const node of mounted)observer?.observe(node);
    }
    place();return;
   }
   const content=next==='status'?status:controls;
   if(pageMotion?.matches)pageTransition=content.animate?.(
    [{opacity:.65,transform:'translateY(3px)'},{opacity:1,transform:'none'}],
    {id:'c3-tab-content',duration:145,easing:'cubic-bezier(.2,.73,.3,1)'}
   );
   schedulePlace();
  }
  function close(){
   if(panel.hidden)return;
   stopPageTransition();
   gameObserver?.disconnect();
   observer?.disconnect();
   if(layoutFrame!==null)win.cancelAnimationFrame?.(layoutFrame);
   layoutFrame=null;
   if(busyFrame!==null)win.cancelAnimationFrame?.(busyFrame);
   busyFrame=null;
   panel.inert=true;
   panel.hidden=true;
   launcher.setAttribute('aria-expanded','false');
   for(const fn of closed)fn(selected);
  }
  launcher.addEventListener('click',event=>{
   const fromDrag=suppressClick&&event.detail!==0;suppressClick=false;
   if(fromDrag)return;
   if(!panel.hidden){close();return;}
   show();
   if(event.detail===0)tabs.find(button=>button.dataset.tab===selected)?.focus({preventScroll:true});
  });
  function closeAndRestoreFocus(){close();launcher.focus({preventScroll:true});}
  const closeButton=shadow.getElementById('close'),shortOperations=shadow.getElementById('tabOperationsShort');
  closeButton.addEventListener('click',closeAndRestoreFocus);
  const tabs=Array.from(shadow.querySelectorAll('[data-tab]'));
  const copy=(id,fallback,values)=>{
   const translated=root.Cor3UiLanguage?.message?.(id,values);
   return translated&&translated!==id?translated:fallback;
  };
  function relabel(){
   const language=root.Cor3UiLanguage,locale=language?.locale?.();
   const chinese=(locale?.id||language?.get?.())==='zh',tag=locale?.tag||(chinese?'zh-CN':'en'),direction=locale?.direction||'ltr';
   if(host.getAttribute('lang')!==tag)host.setAttribute('lang',tag);
   if(host.getAttribute('dir')!==direction)host.setAttribute('dir',direction);
   const labelButton=(button,label)=>{
    if(button.getAttribute('aria-label')!==label)button.setAttribute('aria-label',label);
    if(button.title!==label)button.title=label;
   };
   labelButton(closeButton,copy('c3.panel.close',chinese?'关闭面板':'Close panel'));
   const shortLabel=copy('c3.tabs.operationsShort',tabNames.operations[chinese?0:2]);
   if(shortOperations.textContent!==shortLabel)shortOperations.textContent=shortLabel;
   for(const button of tabs){
    const key=button.dataset.tab;
    labelButton(button,copy('c3.tabs.'+key,tabNames[key][chinese?0:1]));
   }
  }
  for(const [index,button] of tabs.entries()){
   button.addEventListener('click',()=>show(button.dataset.tab));
   button.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    const last=tabs.length-1,positions={Home:0,End:last,ArrowLeft:(index+last)%tabs.length,ArrowRight:(index+1)%tabs.length};
    if(!Object.hasOwn(positions,event.key))return;
    event.preventDefault();
    const tab=tabs[positions[event.key]];
    show(tab.dataset.tab);tab.focus({preventScroll:true});
   });
  }
  const start=e=>{if(drag||e.button!==0||(e.currentTarget!==launcher&&e.target.closest('button')))return;suppressClick=false;positionTouched=true;
   for(const motion of panel.getAnimations?.()||[])if(motion.animationName==='c3-panel-enter')motion.cancel();
   drag={x:e.clientX,y:e.clientY,origin:{...point},moved:false,launcher:e.currentTarget===launcher,pointer:e.pointerId};e.currentTarget.setPointerCapture?.(e.pointerId);};
  const move=e=>{if(!drag||e.pointerId!==drag.pointer)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.abs(dx)+Math.abs(dy)>4)drag.moved=true;if(!drag.moved)return;point={x:drag.origin.x+dx,y:drag.origin.y+dy};place();};
  const end=e=>{if(!drag||e.pointerId!==drag.pointer)return;if(drag.moved){suppressClick=drag.launcher;const view=viewport(win);anchor=anchorFor(point,view);const saved={version:2,...anchor,x:point.x,y:point.y,viewport:{width:view.width,height:view.height}};clearTimeout(savedTimer);savedTimer=setTimeout(()=>{Promise.resolve(storage?.set?.({cor3HelperUiPosition:saved})).catch(()=>{});},100);}drag=null;};
  function cancelDrag(e){if(!drag||e.pointerId!==drag.pointer)return;suppressClick=drag.moved&&drag.launcher;drag=null;place();}
  for(const target of [launcher,shadow.getElementById('grip')]){
   target.addEventListener('pointerdown',start);
   target.addEventListener('pointermove',move);
   target.addEventListener('pointerup',end);
   target.addEventListener('pointercancel',cancelDrag);
   target.addEventListener('lostpointercapture',cancelDrag);
  }
  // Navigating the game UI from C3 emits synthetic clicks, including the shop guide's
  // map and product title. Only a player's outside action should dismiss the panel.
  const outside=e=>{if(e.isTrusted!==false&&!panel.hidden&&!e.composedPath().includes(host))close();};
  const key=e=>{if(e.key==='Escape'&&!e.defaultPrevented&&!panel.hidden&&e.composedPath().includes(host)){e.preventDefault?.();closeAndRestoreFocus();}};
  const resized=()=>{drag=null;place();};
  doc.addEventListener('pointerdown',outside,true);doc.addEventListener('click',outside,true);doc.addEventListener('keydown',key);win.addEventListener('resize',resized);win.addEventListener('pageshow',resized);win.visualViewport?.addEventListener('resize',resized);win.visualViewport?.addEventListener('scroll',resized);
  const observer=typeof root.ResizeObserver==='function'?new root.ResizeObserver(()=>{if(!panel.hidden)schedulePlace();}):null;
  function checkGameBusy(){
   busyFrame=null;
   if(panel.hidden)return;
   const current=root.Cor3PageBusy?.()===true;
   if(current&&!wasBusy)close();
   wasBusy=current;
  }
  const gameObserver=typeof root.MutationObserver==='function'?new root.MutationObserver(()=>{
   if(panel.hidden||busyFrame!==null)return;
   if(typeof win.requestAnimationFrame==='function')busyFrame=win.requestAnimationFrame(checkGameBusy);
   else checkGameBusy();
  }):null;
  Promise.resolve(storage?.get?.('cor3HelperUiPosition')).then(value=>{if(!drag&&!positionTouched){anchor=restorePosition(value?.cor3HelperUiPosition,viewport(win));place();}}).catch(()=>{});place();
  function hide(event){
   if(event?.isTrusted===false)return;
   stopPageTransition();
   clearTimeout(savedTimer);if(layoutFrame!==null)win.cancelAnimationFrame?.(layoutFrame);if(busyFrame!==null)win.cancelAnimationFrame?.(busyFrame);layoutFrame=busyFrame=null;
   if(event?.persisted===true){drag=null;suppressClick=false;close();setTaskStatus(null);setQueueStatus(null);return;}
   observer?.disconnect();gameObserver?.disconnect();doc.removeEventListener('pointerdown',outside,true);doc.removeEventListener('click',outside,true);doc.removeEventListener('keydown',key);win.removeEventListener('resize',resized);win.removeEventListener('pageshow',resized);win.visualViewport?.removeEventListener('resize',resized);win.visualViewport?.removeEventListener('scroll',resized);win.removeEventListener('pagehide',hide);host.remove();
  }
  win.addEventListener('pagehide',hide);
  let lastBatch=null,lastTaskStatusKnown=false,receivedStatus=false;
  function setTaskStatus(batch,known=false){lastBatch=batch||null;lastTaskStatusKnown=known;const phases={queued:'排队','waiting-minigame':'等待',refreshing:'读取',starting:'准备','waiting-ack':'确认',running:'执行',finishing:'核对',reconnecting:'核对',cancelling:'停止',complete:'结束',cancelled:'停止',blocked:'待查',unconfirmed:'待查'},english={queued:'Wait','waiting-minigame':'Wait',refreshing:'Read',starting:'Prep','waiting-ack':'Sync',running:'Run',finishing:'Sync',reconnecting:'Sync',cancelling:'Stop',complete:'Done',cancelled:'Stop',blocked:'Info',unconfirmed:'Info'},full={queued:'Queued','waiting-minigame':'Waiting for puzzle',refreshing:'Reading',starting:'Preparing','waiting-ack':'Waiting for confirmation',running:'Running',finishing:'Verifying',reconnecting:'Reconnecting',cancelling:'Stopping',complete:'Complete',cancelled:'Stopped',blocked:'Needs review',unconfirmed:'Unconfirmed'};
   const language=root.Cor3UiLanguage;
   const chinese=(language?.locale?.()?.id||language?.get?.())==='zh';
    const phase=batch?.executorActive?'running':Object.hasOwn(phases,batch?.phase)?batch.phase:'unconfirmed';
   const short=copy('c3.launcher.phase.'+phase,(chinese?phases:english)[phase]);
    const progress=phase==='running'&&batch?.total;
   const processed=batch?.processed??batch?.done??0;
   const text=progress?processed+'/'+batch.total:batch?short||'C3':'C3';
   const caption=progress?'progress':text==='C3'?'brand':'phase';
   const wideGlyphs=caption==='phase'&&/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
   const fontSize=text.length>(wideGlyphs?3:5)?'9px':wideGlyphs&&text.length<=2?'13px':'12px';
   if(launcher.textContent!==text)launcher.textContent=text;
   if(launcher.dataset.caption!==caption)launcher.dataset.caption=caption;
   if(launcher.dataset.wideGlyphs!==String(wideGlyphs))launcher.dataset.wideGlyphs=String(wideGlyphs);
   styles(launcher,{fontSize});
   if(batch||known)receivedStatus=true;
   // A newly injected launcher has no outcome to verify until the first queue read.
   const phaseName=!receivedStatus?copy('c3.launcher.full.refreshing',chinese?'正在读取':'Reading'):copy('c3.launcher.full.'+phase,chinese?(batch&&phases[phase]||'未确认'):full[phase]);
   const openLabel=copy('c3.panel.open',chinese?'打开 COR3 Relay':'Open COR3 Relay');
   const label=!batch&&known?openLabel:batch?.total
    ?copy('c3.launcher.status-progress',chinese?'COR3 Relay：'+phaseName+'，已处理 '+processed+' / '+batch.total:'COR3 Relay: '+phaseName+', processed '+processed+' / '+batch.total,{phase:phaseName,processed,total:batch.total})
    :copy('c3.launcher.status',chinese?'COR3 Relay：'+phaseName:'COR3 Relay: '+phaseName,{phase:phaseName});
   if(launcher.getAttribute('aria-label')!==label)launcher.setAttribute('aria-label',label);if(launcher.title!==label)launcher.title=label;
    for(const [key,value]of Object.entries({phase:batch?.executorActive?'running':batch?.phase||(known?'idle':'unconfirmed'),processed:batch?.processed??0,total:batch?.total??0,observedAt:batch?.observedAt||''}))if(launcher.dataset[key]!==String(value))launcher.dataset[key]=String(value);
  }
  function setQueueStatus(status){
   const queue=status?.queue;
   const fields={connection:status?.connection||'CENTER_ACCOUNT_NOT_READY',queueState:queue?(queue.active||queue.owner||queue.blocked||queue.queued.length?'busy':'idle'):'unknown',active:queue?.active||'',waiting:queue?queue.queued.length:'',endpoint:queue?.owner||'',blocked:queue?.blocked||'',statusObservedAt:status?.at||''};
   for(const [key,value]of Object.entries(fields))if(launcher.dataset[key]!==String(value))launcher.dataset[key]=String(value);
  }
  root.Cor3UiLanguage?.onChanged?.(()=>{relabel();setTaskStatus(lastBatch,lastTaskStatusKnown);schedulePlace();});
  relabel();
  setTaskStatus(null);
  setQueueStatus(null);
  function setTheme(input){
   const theme=['abyss','void','nebula','tactical','cyberpunk','ocean','ember','arctic','original'].includes(input)?input:'default';
   if(panel.dataset.theme!==theme)panel.dataset.theme=theme;
  }
  return Object.freeze({setTaskStatus,setQueueStatus,setTheme,host,mount(name,node){
   node.slot=name;
   host.append(node);mounted.add(node);
   if(node.shadowRoot)root.Cor3RelayMotion?.install(node.shadowRoot);
   root.Cor3UiLanguage?.observe?.(node.shadowRoot||node);
   if(!panel.hidden){observer?.observe(node);schedulePlace();}
  },onOpen:fn=>{opened.add(fn);if(!panel.hidden)fn(selected);},onClose:fn=>closed.add(fn),show,close,tab:()=>selected,isOpen:()=>!panel.hidden});
 }
 root.Cor3HelperUiFactory=Object.freeze({create,layout,viewport,anchorPoint,anchorFor,restorePosition});if(root.window?.top===root.window&&!root.Cor3HelperUi)root.Cor3HelperUi=create();
})(globalThis);
