import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import{readFileSync}from'node:fs';
const source=readFileSync(new URL('../extension/helper-ui-shell.js',import.meta.url),'utf8');
function api(){const c=vm.createContext({});vm.runInContext(source,c);return c.Cor3HelperUiFactory;}
const plain=x=>JSON.parse(JSON.stringify(x));
test('a legacy pixel position recovers at the bottom and then follows restore/maximize',()=>{const a=api(),small={width:1280,height:816},large={width:2550,height:1340},anchor=a.restorePosition({x:12,y:764},large);for(const view of [small,large,small,large]){const p=a.layout({...view,...a.anchorPoint(anchor,view)});assert.equal(view.height-p.y-p.buttonHeight,20);assert.equal(p.x,12);}});
test('stored v2 top/right offsets survive a viewport resize and reopening',()=>{const a=api(),anchor=a.restorePosition({version:2,horizontal:'right',vertical:'top',offsetX:24,offsetY:48},{width:1280,height:800});for(const view of [{width:640,height:480},{width:2550,height:1400}]){const p=a.layout({...view,...a.anchorPoint(anchor,view)});assert.equal(view.width-p.x-p.buttonWidth,24);assert.equal(p.y,48);}});
test('shrinking clamps display without corrupting the preferred position when the viewport grows again',()=>{const a=api(),anchor={horizontal:'left',vertical:'bottom',offsetX:500,offsetY:300},small={width:240,height:180},large={width:1400,height:900};const p=a.layout({...small,...a.anchorPoint(anchor,small)});assert.ok(p.x+p.buttonWidth<=small.width-8);const restored=a.layout({...large,...a.anchorPoint(anchor,large)});assert.equal(restored.x,500);assert.equal(large.height-restored.y-restored.buttonHeight,300);});
test('panel and launcher stay inside narrow/short viewports without overlapping',()=>{const a=api();for(const width of [160,200,240,320,640,1280,2550])for(const height of [160,240,400,720,1400])for(const x of [-100,12,width/2,width+100])for(const y of [-100,12,height/2,height+100]){const p=a.layout({width,height,x,y,panelHeight:5000});assert.ok(p.left>=0&&p.left+p.width<=width,JSON.stringify(p));assert.ok(p.top>=0&&p.top+p.height<=height);assert.ok(p.x>=0&&p.x+p.buttonWidth<=width);assert.ok(p.y>=0&&p.y+p.buttonHeight<=height);assert.ok(p.top+p.height<=p.y||p.top>=p.y+p.buttonHeight);}});
test('invalid or old saved data cannot inject non-finite layout coordinates',()=>{const a=api();for(const raw of [null,{}, {x:NaN,y:Infinity},{version:2,horizontal:'other',vertical:'bottom',offsetX:0,offsetY:0},{version:2,horizontal:'left',vertical:'top',offsetX:-1,offsetY:0}]){const v={width:320,height:240},p=a.layout({...v,...a.anchorPoint(a.restorePosition(raw,v),v)});assert.ok(Object.values(p).every(Number.isFinite));assert.equal(v.height-p.y-p.buttonHeight,20);}});
class Target{constructor(){this.events={};}addEventListener(k,f){(this.events[k]??=[]).push(f);}removeEventListener(k,f){this.events[k]=(this.events[k]||[]).filter(x=>x!==f);}emit(k,e={}){for(const f of [...this.events[k]||[]])f(e);}}
class Node extends Target{constructor(id=''){super();this.id=id;this.style={};this.dataset={};this.attrs={};this.hidden=id==='window';this.scrollHeight=id==='window'?700:0;this.children=[];}append(n){this.children.push(n);}attachShadow(){return this.shadowRoot=new Shadow();}setAttribute(k,v){this.attrs[k]=String(v);}getAttribute(k){return this.attrs[k]??null;}closest(){return null;}setPointerCapture(){}remove(){this.removed=true;}focus(){this.focusCount=(this.focusCount||0)+1;} }
class Shadow{constructor(){this.nodes=Object.fromEntries(['window','launcher','version','close','grip','controls','status','tabOperationsShort'].map(id=>[id,new Node(id)]));this.tabs=['tasks','operations','status'].map(id=>{const n=new Node();n.dataset.tab=id;return n;});}getElementById(id){return this.nodes[id];}querySelectorAll(){return this.tabs;} }
function fixture(raw=null,held=false,extraContext={},extraWindow={}){let resolveStorage,language='zh',changed;const writes=[],timers=[];const doc=new Target();doc.body=new Node();doc.createElement=()=>new Node();const win=new Target();Object.assign(win,{innerWidth:1280,innerHeight:816,top:null},extraWindow);win.top=win;win.visualViewport=new Target();Object.assign(win.visualViewport,{width:1280,height:816,offsetLeft:0,offsetTop:0});const c=vm.createContext({Cor3UiLanguage:{get:()=>language,onChanged:fn=>changed=fn},setTimeout:fn=>(timers.push(fn),timers.length),clearTimeout(){},ResizeObserver:class{observe(){}disconnect(){}},...extraContext});vm.runInContext(source,c);const storage={get:()=>held?new Promise(r=>resolveStorage=r):Promise.resolve({cor3HelperUiPosition:raw}),set:async x=>writes.push(plain(x))};const shell=c.Cor3HelperUiFactory.create({doc,win,storage}),shadow=shell.host.shadowRoot;
 const resize=(width,height)=>{win.innerWidth=width;win.innerHeight=height;win.visualViewport.width=width;win.visualViewport.height=height;win.emit('resize');};
 return {doc,win,shell,shadow,writes,timers,resize,language:value=>{language=value;changed?.();},resolve:()=>resolveStorage({cor3HelperUiPosition:raw}),pos:()=>({x:parseFloat(shadow.getElementById('launcher').style.left),y:parseFloat(shadow.getElementById('launcher').style.top)})};
}
const flush=()=>new Promise(r=>setImmediate(r));
test('every English launcher phase uses a short label and retains the complete status in its tooltip',()=>{const f=fixture();f.language('en');const button=f.shadow.getElementById('launcher');for(const phase of ['queued','waiting-minigame','refreshing','starting','waiting-ack','running','finishing','reconnecting','cancelling','complete','cancelled','blocked','unconfirmed']){f.shell.setTaskStatus({phase});assert.ok(button.textContent.length<=4,phase+': '+button.textContent);assert.ok(button.title.startsWith('COR3 Relay: '));assert.equal(button.attrs['data-language-raw'],'');}f.shell.setTaskStatus({phase:'complete',total:20,processed:20});assert.equal(button.textContent,'Done');assert.match(button.title,/Complete, processed 20 \/ 20/);f.language('zh');assert.equal(button.textContent,'结束');});
test('large numeric progress keeps the full counter in metadata and scales the launcher text',()=>{const f=fixture();f.language('en');f.shell.setTaskStatus({phase:'running',total:250,processed:123});const button=f.shadow.getElementById('launcher');assert.equal(button.textContent,'123/250');assert.equal(button.style.fontSize,'9px');assert.equal(button.style.overflow,'hidden');assert.equal(button.dataset.processed,'123');assert.equal(button.dataset.total,'250');assert.match(button.title,/123 \/ 250/);});
test('the C3 locale and launcher type follow the preference without enlarging progress counters',()=>{
 const f=fixture(),button=f.shadow.getElementById('launcher');
 assert.equal(f.shell.host.getAttribute('lang'),'zh-CN');
 f.shell.setTaskStatus({phase:'complete'});
 assert.equal(button.dataset.caption,'phase');assert.equal(button.style.fontSize,'13px');
 f.shell.setTaskStatus({phase:'running',total:250,processed:123});
 assert.equal(button.dataset.caption,'progress');assert.equal(button.style.fontSize,'9px');
 f.language('en');assert.equal(f.shell.host.getAttribute('lang'),'en');
 assert.equal(button.textContent,'123/250');assert.equal(button.style.fontSize,'9px');
 f.shell.setTaskStatus({phase:'complete'});
 assert.equal(button.textContent,'Done');assert.equal(button.style.fontSize,'12px');
});
test('shell names, direction and language tag consume the typed locale service',()=>{
 let changed,locale={id:'en',tag:'en-GB',direction:'ltr'};
 const fallback={
  'c3.panel.close':'Typed close','c3.panel.open':'Typed open',
  'c3.tabs.tasks':'Typed tasks','c3.tabs.operations':'Typed operations',
  'c3.tabs.operationsShort':'Typed Ops','c3.tabs.status':'Typed status'
 };
 const f=fixture(null,false,{Cor3UiLanguage:{get:()=> 'en',locale:()=>locale,message:id=>fallback[id],onChanged:fn=>changed=fn}});
 assert.equal(f.shell.host.getAttribute('lang'),'en-GB');
 assert.equal(f.shell.host.getAttribute('dir'),'ltr');
 assert.equal(f.shadow.tabs[1].getAttribute('aria-label'),'Typed operations');
 assert.equal(f.shadow.getElementById('tabOperationsShort').textContent,'Typed Ops');
 assert.equal(f.shadow.getElementById('close').title,'Typed close');
 f.shell.setTaskStatus(null,true);
 assert.equal(f.shadow.getElementById('launcher').title,'Typed open');
 locale={...locale,tag:'en-IN'};
 changed();
 assert.equal(f.shell.host.getAttribute('lang'),'en-IN');
 assert.equal(f.shadow.getElementById('launcher').dataset.phase,'idle');
});
test('missing batch status is unconfirmed until the caller has a current queue read',()=>{
 const f=fixture(),button=f.shadow.getElementById('launcher');
 assert.equal(button.dataset.phase,'unconfirmed');
 assert.match(button.title,/读取|Reading/);
 f.shell.setTaskStatus(null,true);
 assert.equal(button.dataset.phase,'idle');
 f.language('en');
 assert.equal(button.dataset.phase,'idle');
 f.shell.setTaskStatus(null);
 assert.equal(button.dataset.phase,'unconfirmed');
 assert.match(button.title,/Unconfirmed/);
});
test('C3 fits localized captions by their glyphs and falls back to English for missing copy',()=>{
 let refresh,id='ru',phase='Сверка';
 const f=fixture(null,false,{Cor3UiLanguage:{
  locale:()=>({id,tag:id,direction:'ltr'}),
  message:key=>key==='c3.launcher.phase.finishing'?phase:key,
  onChanged:fn=>refresh=fn,
 }});
 const button=f.shadow.getElementById('launcher');
 f.shell.setTaskStatus({phase:'finishing'});
 assert.equal(button.textContent,'Сверка');
 assert.equal(button.style.fontSize,'9px');
 assert.equal(button.dataset.wideGlyphs,'false');
 assert.equal(button.title,'COR3 Relay: Verifying');
 assert.equal(f.shadow.tabs[1].getAttribute('aria-label'),'Operations');
 id='ja';phase='確認';refresh();
 assert.equal(f.shell.host.getAttribute('lang'),'ja');
 assert.equal(button.textContent,'確認');
 assert.equal(button.style.fontSize,'13px');
 assert.equal(button.dataset.wideGlyphs,'true');
});
test('an unknown phase from a newer runtime stays compact and never leaks a catalog key',()=>{
 const f=fixture(null,false,{Cor3UiLanguage:{get:()=> 'en',message:(id,values)=>({
  'c3.launcher.phase.unconfirmed':'Info','c3.launcher.full.unconfirmed':'Unconfirmed',
  'c3.launcher.status':'COR3 Relay: '+values?.phase,
 })[id]??id}}),button=f.shadow.getElementById('launcher');
 f.shell.setTaskStatus({phase:'new-runtime-phase'});
 assert.equal(button.textContent,'Info');
 assert.equal(button.title,'COR3 Relay: Unconfirmed');
 assert.equal(button.dataset.phase,'new-runtime-phase');
});
test('collapsed launcher distinguishes unknown, busy and idle and clears a previously observed queue',()=>{
 const f=fixture(),d=f.shadow.getElementById('launcher').dataset;assert.equal(f.shell.isOpen(),false);
 assert.equal(d.queueState,'unknown');f.shell.setQueueStatus({at:100,connection:'CENTER_CONNECTED',queue:{active:'initial-fetch',queued:['auto-daily'],owner:'initial-fetch'}});assert.equal(d.queueState,'busy');assert.equal(d.waiting,'1');
 f.shell.setQueueStatus({at:200,connection:'CENTER_CONNECTED',queue:{queued:[]}});assert.equal(d.queueState,'idle');assert.equal(d.statusObservedAt,'200');
 f.shell.setQueueStatus({at:300,connection:'CENTER_IDENTITY_HIDDEN'});assert.equal(d.queueState,'unknown');assert.equal(d.waiting,'');assert.equal(d.endpoint,'');assert.equal(d.connection,'CENTER_IDENTITY_HIDDEN');
});
test('production resize listeners actually reposition the button while open and collapsed',async()=>{const f=fixture({x:12,y:764});await flush();f.shell.show();f.resize(2550,1340);assert.equal(f.pos().y,1288);f.shell.close();f.resize(640,420);assert.equal(f.pos().y,368);assert.equal(f.writes.length,0);});
test('visual viewport resize/scroll keeps both surfaces inside the visible zoomed region',async()=>{const f=fixture();await flush();f.shell.show();Object.assign(f.win.visualViewport,{width:320,height:240,offsetLeft:120,offsetTop:160});f.win.visualViewport.emit('resize');const button=f.pos(),p=f.shadow.getElementById('window').style;assert.ok(button.x>=128&&button.x+46<=432);assert.equal(button.y,348);assert.ok(parseFloat(p.left)>=128);assert.ok(parseFloat(p.top)>=168);assert.ok(parseFloat(p.left)+parseFloat(p.width)<=432);assert.ok(parseFloat(p.top)+parseFloat(p.maxHeight)<=392);});
test('a dragged position is saved once as UI-only edge offsets; no account settings are written',async()=>{const f=fixture();await flush();const button=f.shadow.getElementById('launcher');button.emit('pointerdown',{button:0,currentTarget:button,target:button,clientX:20,clientY:770,pointerId:1});button.emit('pointermove',{clientX:1020,clientY:130,pointerId:1});button.emit('pointerup',{pointerId:1});for(const fn of f.timers)fn();await flush();assert.equal(f.writes.length,1);assert.deepEqual(Object.keys(f.writes[0]),['cor3HelperUiPosition']);const saved=f.writes[0].cor3HelperUiPosition;assert.equal(saved.version,2);assert.equal(saved.horizontal,'right');assert.equal(saved.vertical,'top');f.resize(1600,1000);assert.equal(f.pos().x,1600-46-saved.offsetX);assert.equal(f.pos().y,saved.offsetY);});
test('late storage completion cannot overwrite a position the user has already dragged',async()=>{const f=fixture({version:2,horizontal:'left',vertical:'top',offsetX:8,offsetY:8},true),button=f.shadow.getElementById('launcher');button.emit('pointerdown',{button:0,currentTarget:button,target:button,clientX:20,clientY:770,pointerId:1});button.emit('pointermove',{clientX:220,clientY:670,pointerId:1});button.emit('pointerup',{pointerId:1});const before=f.pos();f.resolve();await flush();assert.deepEqual(f.pos(),before);});
test('pagehide removes viewport listeners and the overlay without touching another surface',async()=>{const f=fixture();await flush();f.win.emit('pagehide');assert.equal(f.shell.host.removed,true);assert.equal(f.win.events.resize.length,0);assert.equal(f.win.visualViewport.events.resize.length,0);assert.equal(f.win.visualViewport.events.scroll.length,0);assert.equal(f.writes.length,0);});
test('the next click opens the panel even when dragging did not produce a click event',()=>{
 const f=fixture(),button=f.shadow.getElementById('launcher');
 button.emit('pointerdown',{button:0,currentTarget:button,target:button,clientX:20,clientY:20,pointerId:1});
 button.emit('pointermove',{clientX:120,clientY:40,pointerId:1});button.emit('pointerup',{pointerId:1});
 button.emit('pointerdown',{button:0,currentTarget:button,target:button,clientX:120,clientY:40,pointerId:2});
 button.emit('pointerup',{pointerId:2});button.emit('click',{detail:1});assert.equal(f.shell.isOpen(),true);
});

test('tab changes reset scroll but showing the same tab preserves the reading position', () => {
 const {shell,shadow}=fixture();
 const panel=shadow.getElementById('window');
 const events=[];
 shell.onOpen(tab=>events.push(['open',tab]));
 shell.onClose(tab=>events.push(['close',tab]));
 shell.show('operations');
 panel.scrollTop=243;
 shell.show('tasks');
 assert.equal(panel.scrollTop,0);
 panel.scrollTop=27;
 shadow.tabs[0].emit('click');
 assert.equal(panel.scrollTop,27);
 assert.deepEqual(events,[['open','operations'],['close','operations'],['open','tasks']]);
});

test('keyboard launch focuses the selected tab and only plain navigation keys switch tabs',()=>{
 const {shell,shadow}=fixture(),launcher=shadow.getElementById('launcher'),[tasks,operations,status]=shadow.tabs;
 const panel=shadow.getElementById('window'),controlBody=shadow.getElementById('controls'),statusBody=shadow.getElementById('status');
 launcher.emit('click',{detail:0});
 assert.equal(shell.tab(),'tasks');assert.equal(tasks.focusCount,1);
 assert.equal(panel.inert,false);assert.equal(controlBody.inert,false);assert.equal(statusBody.inert,true);
 const key=(tab,name,options={})=>{let handled=false;tab.emit('keydown',{key:name,preventDefault:()=>handled=true,...options});return handled;};
 assert.equal(key(tasks,'ArrowRight',{altKey:true}),false);
 assert.equal(key(tasks,'Home',{defaultPrevented:true}),false);
 assert.equal(key(tasks,'constructor'),false);
 assert.equal(shell.tab(),'tasks');
 assert.equal(key(tasks,'ArrowRight'),true);assert.equal(shell.tab(),'operations');assert.equal(operations.focusCount,1);
 assert.equal(key(operations,'End'),true);assert.equal(shell.tab(),'status');assert.equal(status.focusCount,1);
 assert.equal(controlBody.inert,true);assert.equal(statusBody.inert,false);
 assert.equal(status.tabIndex,0);assert.equal(tasks.tabIndex,-1);
 launcher.emit('click',{detail:0});assert.equal(panel.inert,true);
 launcher.emit('click',{detail:0});assert.equal(status.focusCount,2);
});

test('tab motion follows the current preference and never delays page changes or closing',()=>{
 const preference={matches:true},animations=[],lifecycle=[];
 const {shell,shadow}=fixture(null,false,{},{
  matchMedia:query=>{assert.equal(query,'(prefers-reduced-motion: no-preference)');return preference;}
 });
 for(const id of ['controls','status'])shadow.getElementById(id).animate=(_frames,options)=>{
  const active={target:id,duration:options.duration,cancelled:false,cancel(){this.cancelled=true;}};
  animations.push(active);return active;
 };
 shell.onOpen(tab=>lifecycle.push('open:'+tab));
 shell.onClose(tab=>lifecycle.push('close:'+tab));
 shell.show();
 shell.show('operations');
 shell.show('operations');
 assert.equal(animations.length,1);
 assert.equal(animations[0].duration,145);
 assert.equal(animations[0].target,'controls');
 shell.show('status');
 assert.equal(animations[0].cancelled,true);
 assert.equal(animations[1].target,'status');
 assert.equal(shadow.getElementById('window').dataset.view,'status');
 preference.matches=false;
 shell.show('tasks');
 assert.equal(animations[1].cancelled,true);
 assert.equal(animations.length,2);
 shell.close();
 assert.equal(shell.isOpen(),false);
 assert.deepEqual(lifecycle,['open:tasks','close:tasks','open:operations','close:operations','open:status','close:status','open:tasks','close:tasks']);
});

test('compact viewport retains bilingual accessible names and supports an abbreviated operations label',()=>{
 const f=fixture(),panel=f.shadow.getElementById('window'),ops=f.shadow.tabs[1],short=f.shadow.getElementById('tabOperationsShort');
 assert.equal(panel.style.width,'408px');
 f.language('en');f.resize(205,310);
 assert.equal(panel.dataset.narrow,'true');assert.equal(panel.dataset.short,'true');
 assert.equal(ops.getAttribute('aria-label'),'Operations');assert.equal(short.textContent,'Ops');
 assert.equal(f.shadow.getElementById('close').getAttribute('aria-label'),'Close panel');
 f.language('zh');f.resize(700,540);
 assert.equal(panel.dataset.narrow,'false');assert.equal(panel.dataset.short,'false');
 assert.equal(ops.getAttribute('aria-label'),'操作');assert.equal(short.textContent,'操作');
});

test('the close button and a panel Escape restore focus without intercepting the game keyboard',()=>{
 const {doc,shell,shadow}=fixture(),launcher=shadow.getElementById('launcher');
 shell.show();
 const escape={key:'Escape',composedPath:()=>[shell.host]};
 doc.emit('keydown',{...escape,composedPath:()=>[]});
 doc.emit('keydown',{...escape,defaultPrevented:true});
 assert.equal(shell.isOpen(),true);
 doc.emit('keydown',escape);
 assert.equal(shell.isOpen(),false);assert.equal(launcher.focusCount,1);
 shell.show();shadow.getElementById('close').emit('click');
 assert.equal(shell.isOpen(),false);assert.equal(launcher.focusCount,2);
 shell.show();doc.emit('pointerdown',{composedPath:()=>[]});
 assert.equal(shell.isOpen(),false);assert.equal(launcher.focusCount,2);
});

test('opening the map, server, shop and item programmatically keeps the C3 owner alive',()=>{
 const {doc,shell}=fixture();
 shell.show('operations');
 for(const step of ['map','server','connect','market','item']){
  doc.emit('click',{isTrusted:false,composedPath:()=>[{step}]});
  assert.equal(shell.isOpen(),true,step);
 }
 doc.emit('click',{isTrusted:true,composedPath:()=>[shell.host]});
 assert.equal(shell.isOpen(),true);
 doc.emit('click',{isTrusted:true,composedPath:()=>[]});
 assert.equal(shell.isOpen(),false);
 shell.show('operations');
 doc.emit('pointerdown',{isTrusted:true,composedPath:()=>[]});
 assert.equal(shell.isOpen(),false);
});

test('only an open C3 watches game DOM and overlay detection remains frame-coalesced',()=>{
 let onMutation,busy=false,reads=0,frameId=0,observations=0;
 const frames=new Map();
 const {shell,win}=fixture(null,false,{
  Cor3PageBusy:()=>{reads++;return busy;},
  MutationObserver:class{
   constructor(callback){this.callback=callback;}
   observe(){observations++;onMutation=this.callback;}
   disconnect(){onMutation=null;}
  },
 },{
  requestAnimationFrame:callback=>{frames.set(++frameId,callback);return frameId;},
  cancelAnimationFrame:id=>frames.delete(id),
 });
 assert.equal(observations,0);
 for(let i=0;i<100;i++)onMutation?.();
 assert.equal(reads,0);
 assert.equal(frames.size,0);
 shell.show();assert.equal(reads,1);
 assert.equal(observations,1);
 busy=true;
 for(let i=0;i<15;i++)onMutation();
 assert.equal(reads,1);assert.equal(shell.isOpen(),true);
 for(const [id,callback] of [...frames]){frames.delete(id);callback();}
 assert.equal(reads,2);assert.equal(shell.isOpen(),false);
 assert.equal(onMutation,null);
 shell.show();onMutation();win.emit('pagehide',{persisted:true});
 assert.equal(frames.size,0);assert.equal(onMutation,null);
 win.emit('pageshow',{persisted:true});
 shell.show();assert.equal(observations,3);
 onMutation();win.emit('pagehide');
 assert.equal(frames.size,0);assert.equal(onMutation,null);
});

test('C3 only observes its panel and mounted surfaces while open',()=>{
 const watched=new Set(),frames=new Map();
 let onResize,nextFrame=0;
 const f=fixture(null,false,{
  ResizeObserver:class{
   constructor(callback){onResize=callback;}
   observe(node){watched.add(node);}
   disconnect(){watched.clear();}
  },
 },{
  requestAnimationFrame:callback=>{frames.set(++nextFrame,callback);return nextFrame;},
  cancelAnimationFrame:id=>frames.delete(id),
 });
 const panel=f.shadow.getElementById('window'),controls=new Node(),status=new Node();
 f.shell.mount('controls',controls);
 f.shell.mount('status',status);
 assert.equal(watched.size,0);
 for(let index=0;index<15;index++)onResize();
 assert.equal(frames.size,0);
 f.shell.show();
 assert.deepEqual([...watched],[panel,controls,status]);
 for(let index=0;index<15;index++)onResize();
 assert.equal(frames.size,1);
 f.shell.close();
 assert.equal(watched.size,0);
 assert.equal(frames.size,0);
 onResize();
 assert.equal(frames.size,0);
 f.resize(320,440);
 assert.equal(f.pos().y,388);
 f.shell.show('status');
 assert.deepEqual([...watched],[panel,controls,status]);
});

test('every statically referenced C3 control exists in the mounted panel template',()=>{
 const controls=readFileSync(new URL('../extension/inpage-controls.js',import.meta.url),'utf8');
 const markup=controls.match(/shadow\.innerHTML\s*=\s*`([\s\S]*?)<\/section>`/)?.[1];
 assert.ok(markup,'C3 panel template');
 const ids=new Set([...markup.matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]));
 for(const [,id] of controls.matchAll(/\b(?:el|getElementById)\('([\w-]+)'\)/g)){
  if(id==='cor3-helper-controls')continue;
  assert.ok(ids.has(id),id);
 }
});
test('a foreign pointer cannot commit the active drag, and lost capture restores the prior anchor',async()=>{
 const f=fixture(),button=f.shadow.getElementById('launcher');
 await flush();
 const before=f.pos();
 button.emit('pointerdown',{button:0,currentTarget:button,target:button,clientX:20,clientY:20,pointerId:1});
 button.emit('pointermove',{clientX:120,clientY:80,pointerId:1});
 const moved=f.pos();
 assert.notDeepEqual(moved,before);
 button.emit('pointerup',{pointerId:2});
 assert.equal(f.timers.length,0);
 assert.deepEqual(f.pos(),moved);
 button.emit('lostpointercapture',{pointerId:1});
 assert.deepEqual(f.pos(),before);
 assert.equal(f.timers.length,0);
 button.emit('pointerdown',{button:0,currentTarget:button,target:button,clientX:20,clientY:20,pointerId:3});
 button.emit('pointermove',{clientX:120,clientY:80,pointerId:3});
 button.emit('pointerup',{pointerId:3});button.emit('lostpointercapture',{pointerId:3});
 for(const fn of f.timers)fn();await flush();
 assert.equal(f.writes.length,1);
 assert.deepEqual(f.pos(),moved);
});

test('the cached shell keeps its launcher but drops old queue state and closes until reopened',()=>{
 const f=fixture(),launcher=f.shadow.getElementById('launcher');
 f.shell.show();
 f.shell.setTaskStatus({phase:'running',total:10,processed:6});
 f.shell.setQueueStatus({at:100,queue:{active:'auto-jobs',queued:[]}});
 f.win.emit('pagehide',{isTrusted:true,persisted:true});
 assert.equal(f.shell.host.removed,undefined);
 assert.equal(f.shell.isOpen(),false);
 assert.equal(launcher.dataset.phase,'unconfirmed');
 assert.equal(launcher.dataset.queueState,'unknown');
 f.win.emit('pageshow',{isTrusted:true,persisted:true});
 launcher.emit('click');
 assert.equal(f.shell.isOpen(),true);
 f.win.emit('pagehide',{isTrusted:true,persisted:false});
 assert.equal(f.shell.host.removed,true);
});


test('Update status uses the shared action styling and keeps keyboard focus visible',()=>{
 const controls=readFileSync(new URL('../extension/inpage-controls.js',import.meta.url),'utf8');
 assert.match(controls,/<button id="state" type="button" data-i18n-title-key="c3.label.update-status" data-i18n-aria-label-key="c3.label.update-status" data-i18n-key="c3.ops.status">[^<]+<\/button>/);
 assert.doesNotMatch(controls, /\.operation-actions\s+#state\s*\{/);
 assert.match(controls, /\.operation-actions\s+#state::before\s*\{/);
 assert.match(controls, /\.operation-actions\s+button:not\(:disabled\):hover\s*\{/);
 assert.match(controls, /\.operation-actions\s+button:focus-visible\s*\{/);
});

test('switching C3 tabs restores independent reading positions',()=>{
 const {shell,shadow}=fixture(),panel=shadow.getElementById('window');
 shell.show('tasks');panel.scrollTop=72;shell.show('operations');panel.scrollTop=244;
 shell.show('status');assert.equal(panel.scrollTop,0);shell.show('tasks');assert.equal(panel.scrollTop,72);
 shell.show('operations');assert.equal(panel.scrollTop,244);
});
test('result filtering resets for a new round and follows the running item',()=>{
 const text=readFileSync(new URL('../extension/inpage-controls.js',import.meta.url),'utf8');
 const buttons=['all','review','running'].map(show=>({dataset:{show},setAttribute(){}}));
 const filters={dataset:{},querySelectorAll:()=>buttons},c=vm.createContext({el:()=>filters,c3Copy:(_,fallback)=>fallback});
 vm.runInContext(text.slice(text.indexOf(' function updateResultFilters'),text.indexOf(' function renderJobResults')),c);
 const list={children:['done','running','failed','start-unconfirmed'].map(result=>({dataset:{result}}))};
 c.updateResultFilters(list,'first');filters.dataset.filter='review';c.updateResultFilters(list,'first');
 assert.deepEqual(list.children.map(x=>x.hidden),[true,true,false,false]);
 filters.dataset.filter='running';c.updateResultFilters(list,'first');assert.equal(list.children[1].hidden,false);
 list.children[1].dataset.result='done';c.updateResultFilters(list,'first');assert.equal(filters.dataset.filter,'all');
 filters.dataset.filter='review';c.updateResultFilters(list,'new');assert.equal(filters.dataset.filter,'all');
});
