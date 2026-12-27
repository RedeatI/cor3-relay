import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../extension/expedition-diagnostics.js',import.meta.url),'utf8');
function fixture(){let identity={documentId:'doc-a'},at=10000,reader;const listeners={};const w={addEventListener:(t,f)=>listeners[t]=f};w.top=w;
 const c=vm.createContext({window:w,location:{origin:'https://cor3.gg'},Date:{now:()=>at},Cor3CenterIdentity:{snapshot:()=>identity},chrome:{runtime:{id:'fixture',onMessage:{addListener:f=>reader=f}}}});
 vm.runInContext(src.slice(0,src.indexOf('  const version ='))+'})();',c);
 return {log:c.Cor3ExpeditionDiagnostics.log,emit(message,source=w,origin='https://cor3.gg'){listeners.message({source,origin,data:{type:'COR3_ICE_WALL_STATUS',state:'error',message}})},advance:()=>at+=100,change:()=>identity={documentId:'doc-b'},read:()=>reader({action:'cor3ExpeditionReadLog',centerIdentityDocumentId:identity.documentId},{id:'fixture'})};
}
test('all collapsible status headings have a visible glyph inside the shared icon frame',()=>{
 const kinds=[...src.matchAll(/addStatusSection\([^\n]+?, "(\w+)", true\)/g)].map(m=>m[1]);
 assert.deepEqual(kinds,['flags','cache','week','events']);
 for(const kind of kinds){
  const rule=src.split('.diagnostic-'+kind+' summary::before {')[1]?.split('}')[0];
  assert.match(rule,/background-image:\s*(?:linear-gradient|radial-gradient|var)\(/,kind);
  assert.match(rule,/background-size:\s*\d+px/,kind);
 }
});
test('a game cooldown logs only a valid deadline once and never crosses the document boundary',async()=>{
 const f=fixture();for(const value of ['internal-id',9999,Infinity,1210000,1210000])f.log('game-lock',value);
 const records=(await f.read()).entries.filter(e=>e.code==='game-lock');
 assert.equal(records.length,1);assert.equal(records[0].unlockAt,1210000);
 assert.deepEqual(Object.keys(records[0]).sort(),['at','code','text','unlockAt']);
 f.change();assert.equal((await f.read()).entries.some(e=>e.code==='game-lock'),false);
});
test('ICE errors expose bounded fixed reasons instead of an opaque generic error',async()=>{const f=fixture();f.emit('Max retries reached, skipping round');f.emit('Round did not advance; stopping this attempt');const r=await f.read();assert.deepEqual(Array.from(r.entries.filter(x=>x.reason),x=>x.reason),['match-retries','round-unconfirmed']);assert.match(r.entries.at(-1).text,/轮次未推进/);});
test('untrusted origins and arbitrary message strings cannot enter the read-only log',async()=>{const f=fixture();f.emit('private-token-unrelated');f.emit('Round did not advance; stopping this attempt',{},'https://elsewhere.invalid');const r=await f.read();assert.ok(!JSON.stringify(r).includes('private-token-unrelated'));assert.equal(r.entries.filter(x=>x.reason).length,0);});
test('repeated ICE reasons are coalesced and another document cannot inherit them',async()=>{const f=fixture();f.emit('Round did not advance; stopping this attempt');f.advance();f.emit('Round did not advance; stopping this attempt');assert.equal((await f.read()).entries.filter(x=>x.reason).length,1);f.change();assert.equal((await f.read()).entries.filter(x=>x.reason).length,0);});

test('a missing round target and an ambiguous board produce different fixed reasons', async () => {
 const f=fixture();
 f.emit('Next round target did not become ready');
 f.emit('No reliable glyph match before the deadline');
 const log=await f.read();
 assert.deepEqual(Array.from(log.entries.filter(x=>x.reason), x=>x.reason), ['target-unready','no-match']);
});

function panelFixture(uiLanguage){
 let page={documentId:'page-a'},identity={accountId:'FREEL_FF000001-0001',documentId:'account-a'},open,close,clock=0,sendError=false;
 const requests=[],timers=new Map(),windowEvents={};
 class Node{
  constructor(){this.value='';this.style={};this.children=[];this.events={};this.attributes={};this.open=false;}
  get textContent(){return this.value+this.children.map(node=>node.textContent).join('\n');}
  set textContent(value){this.value=value;this.children=[];}
  attachShadow(){this.shadowRoot=new Node();return this.shadowRoot;}
  setAttribute(name,value){this.attributes[name]=String(value);}
  replaceChildren(...children){this.children=children;}
  append(...children){this.children.push(...children)}
  addEventListener(type,callback){this.events[type]=callback}
  remove(){this.removed=true}
 }
 const body=new Node(),win={
  addEventListener:(type,handler)=>windowEvents[type]=handler,
  removeEventListener(type,handler){if(windowEvents[type]===handler)delete windowEvents[type];}
 };win.top=win;
 const center={snapshot:()=>identity};
 const runtime={id:'fixture',getManifest:()=>({version:'2.4.0',version_name:'2.4-beta'}),onMessage:{addListener(){}},sendMessage(message){
  if(sendError)throw Error('Extension context unavailable');
  return new Promise(resolve=>requests.push({message,resolve}));
 }};
 const doc={
  body,visibilityState:'visible',createElement:()=>new Node(),
  addEventListener:(type,handler)=>windowEvents[type]=handler,
  removeEventListener(type,handler){if(windowEvents[type]===handler)delete windowEvents[type];}
 };
 const shell={mount:(_name,host)=>body.append(host),onOpen:fn=>open=fn,onClose:fn=>close=fn};
 vm.runInNewContext(src,{window:win,document:doc,location:{origin:'https://cor3.gg'},chrome:{runtime},Cor3HelperUi:shell,
  Cor3SolverPageDocument:{snapshot:()=>page},Cor3CenterIdentity:center,Cor3UiLanguage:uiLanguage,
  setTimeout(fn,ms){const id=++clock;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id)});
 const host=body.children[0],details=host.shadowRoot.children[1],output=details.children.at(-1);
 return {open:()=>open('status'),close:()=>close(),toggle:()=>details.events.toggle?.(),requests,
  filter(title,isTrusted=true){const events=output.children.at(-1);events.children[1].children.find(button=>button.textContent===title).events.click({isTrusted});return events.children[2].textContent;},
  eventHistory:()=>output.children.at(-1).children.at(-1),
  log:()=>windowEvents.message({source:win,origin:'https://cor3.gg',data:{type:'COR3_ICE_WALL_STATUS',state:'progress'}}),
  change:()=>{page={documentId:'page-b'};identity={accountId:'FREEL_FF000002-0002',documentId:'account-b'}},
  failTransport:()=>sendError=true,hide:()=>windowEvents.pagehide(),host,output,
  visibility(state,isTrusted=true){doc.visibilityState=state;windowEvents.visibilitychange?.({isTrusted});},
  timers:(ms)=>[...timers.values()].filter(timer=>timer.ms===ms).length,
  tick(ms){for(const [id,timer] of [...timers])if(timer.ms===ms){timers.delete(id);timer.fn();}}
 };
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const summary=tag=>({ok:true,expeditionSettings:{mercenaryEnabled:false,droneEnabled:false},counts:{},values:{},operationState:{active:tag,queued:[]}});
test('Status updates typed headings and formats verified timestamps and counts without requesting data again',async()=>{
 let tag='zh-CN',localeChanged;
 const ids=[];
 const service={locale:()=>({formatTag:tag}),setMessage(node,id){ids.push(id);node.textContent=id;},onChanged:fn=>{localeChanged=fn;}};
 const f=panelFixture(service),at=Date.UTC(2026,11,1,0,0);
 assert.deepEqual(ids.slice(0,6),['c3.status.connection','c3.status.automation','c3.status.cache','c3.activity.title','c3.activity.note','c3.status.events']);
 assert.equal(f.output.children.at(-1).children[1].attributes['data-i18n-aria-label-key'],'c3.status.events');
 f.open();await flush();
 f.requests[0].resolve({ok:true,values:{}});
 f.requests[1].resolve({...summary('fixture-operation'),counts:{marketData:123456},values:{marketDataUpdatedAt:at},operationEvents:[{at,code:'queue.started',message:'fixture event'}]});
 await flush();
 assert.match(f.output.textContent,/123,456 项/);
 tag='en-IN';
 localeChanged();
 assert.match(f.output.textContent,/1,23,456 项/);
 assert.match(f.output.textContent,/\b0?8:00:00\b/);
 assert.match(f.output.textContent,/queue\.started fixture event/);
 assert.equal(f.requests.length,2);
 assert.equal(f.timers(2500),1);
});
test('a delayed Status read uses one request pair and publishes before scheduling the next poll',async()=>{
 const f=panelFixture();f.open();f.toggle();f.log();f.tick(2500);await flush();
 assert.equal(f.requests.length,2);
 assert.equal(f.timers(2500),0);
 f.requests[0].resolve({ok:true,values:{}});f.requests[1].resolve(summary('fresh-read'));await flush();
 assert.match(f.output.textContent,/fresh-read/);
 assert.equal(f.timers(2500),1);
 f.tick(2500);await flush();
 assert.equal(f.requests.length,4);
});
test('page status publishes as soon as its own reply arrives even if the account read times out',async()=>{
 const f=panelFixture();f.open();await flush();
 f.requests[0].resolve({ok:true,values:{autoDecryptEnabled:true,autoIceWallEnabled:false}});await flush();
 assert.match(f.output.textContent,/解密 开 · ICE Wall 关/);
 assert.match(f.output.textContent,/读取当前页/);
 assert.equal(f.timers(8000),1);
 f.tick(2500);await flush();
 assert.equal(f.requests.length,2);
 f.tick(8000);await flush();
 assert.match(f.output.textContent,/解密 开 · ICE Wall 关/);
 assert.match(f.output.textContent,/账号缓存未确认/);
 assert.doesNotMatch(f.output.textContent,/读取当前页/);
 assert.equal(f.timers(2500),1);
});
test('primary C3 Status shows recognized mailbox counts and localized retry outcome',async()=>{
 const languageRuntime=vm.createContext({});
 vm.runInContext(readFileSync(new URL('../extension/ui-language.js',import.meta.url),'utf8'),languageRuntime);
 const language=languageRuntime.Cor3UiLanguageFactory.create('zh');
 const f=panelFixture(language);
 f.open();await flush();
 f.requests[0].resolve({ok:true,values:{}});
 f.requests[1].resolve({...summary(null),operationEvents:[
  {at:10,code:'expedition-mail.read-started',message:''},
  {at:20,code:'expedition-mail.state',message:'',mailCounts:{pending:28,eligible:20}},
  {at:30,code:'expedition-mail.read-unconfirmed',message:''},
 ]});await flush();
 const visible=f.filter('远征');
 assert.match(visible,/正在读取远征信箱/);
 assert.match(visible,/已读取远征信箱 · 待领取 28 · 已识别 20/);
 assert.match(visible,/重试后仍未收到已确认的远征信箱状态/);
 assert.doesNotMatch(visible,/expedition-mail\./);
 language.useGameLanguage('en');
 assert.match(f.output.textContent,/Expedition mailbox refreshed · Pending 28 · Recognized 20/);
 assert.equal(f.requests.length,2);
});

test('Status filters recent events locally and leaves the request schedule untouched',async()=>{
 const f=panelFixture();f.open();await flush();
 f.requests[0].resolve({ok:true,values:{}});
 f.requests[1].resolve({...summary(null),operationEvents:[
  {at:12,code:'jobs.accepted',message:'market fixture'},
  {at:15,code:'expedition-mail.capacity',message:'expedition fixture'},
  {at:20,code:'queue.started',message:'queue fixture'}
 ]});await flush();
 assert.match(f.filter('远征',false),/market fixture/);
 assert.match(f.filter('远征'),/expedition fixture/);
 assert.doesNotMatch(f.filter('远征'),/market fixture|queue fixture/);
 assert.match(f.filter('市场'),/market fixture/);
 assert.match(f.filter('连接与队列'),/queue fixture/);
 assert.equal(f.filter('日常'),'');
 assert.match(f.output.textContent,/当前筛选暂无事件/);
 assert.equal(f.requests.length,2);
});
test('Status retains verified same-page cache on transient failure while invalidating the live queue',async()=>{
 const f=panelFixture();f.open();await flush();
 f.requests[0].resolve({ok:true,values:{autoDecryptEnabled:true}});
 f.requests[1].resolve({...summary('previously-running'),operationEvents:[{at:15,code:'jobs.accepted',message:'previously-observed'}]});await flush();
 assert.match(f.output.textContent,/previously-running/);
 assert.equal(f.eventHistory().hidden,true);
 f.tick(2500);await flush();
 f.requests[3].resolve({ok:false,code:'CENTER_CACHE_UNAVAILABLE'});
 f.tick(8000);await flush();
 assert.match(f.output.textContent,/显示上次设置/);
 assert.match(f.output.textContent,/显示上次缓存/);
 assert.match(f.output.textContent,/previously-observed/);
 assert.equal(f.eventHistory().hidden,false);
 f.filter('日常');assert.equal(f.eventHistory().hidden,true);f.filter('全部事件');
 assert.equal(f.eventHistory().hidden,false);
 assert.doesNotMatch(f.output.textContent,/previously-running/);
 f.tick(2500);await flush();
 f.requests[4].resolve({ok:true,values:{autoDecryptEnabled:false}});
 f.requests[5].resolve({ok:false,code:'CENTER_ACCOUNT_NOT_READY'});await flush();
 assert.doesNotMatch(f.output.textContent,/显示上次|previously-observed/);
 assert.equal(f.eventHistory().hidden,true);
});
test('the event filter clears old-account cache immediately when the document changes before the next poll',async()=>{
 const f=panelFixture();f.open();await flush();
 f.requests[0].resolve({ok:true,values:{}});
 f.requests[1].resolve({...summary(null),operationEvents:[{at:12,code:'jobs.accepted',message:'previous account market'}]});await flush();
 assert.match(f.filter('市场'),/previous account market/);
 f.change();
 assert.equal(f.filter('市场'),'');
 assert.doesNotMatch(f.output.textContent,/previous account market/);
 assert.equal(f.requests.length,2);
});
test('the event feed drops the duplicate Daily mirror while retaining a distinct older event',async()=>{
 const f=panelFixture();f.open();await flush();f.requests[0].resolve({ok:true,values:{}});
 f.requests[1].resolve({...summary(null),operationEvents:[{at:8000,code:'daily.session.ready',message:'current details'}],
  dailyEvents:[{at:6000,step:'session.ready'},{at:8002,step:'session.ready'}]});await flush();
 assert.match(f.filter('日常'),/current details/);
 assert.equal(f.filter('日常').match(/Daily session\.ready/g)?.length,1);
});
test('account status publishes independently and is cleared when the pending page reply detects a changed scope',async()=>{
 const f=panelFixture();f.open();await flush();
 f.requests[1].resolve(summary('first-account'));await flush();
 assert.match(f.output.textContent,/first-account/);
 assert.equal(f.timers(8000),1);
 f.change();
 f.requests[0].resolve({ok:true,values:{autoDecryptEnabled:true}});await flush();
 assert.doesNotMatch(f.output.textContent,/first-account|解密 开/);
 assert.match(f.output.textContent,/游戏页面或账号已变化/);
 assert.equal(f.timers(2500),1);
});
test('a new poll clears the previous account before rendering its first partial reply',async()=>{
 const f=panelFixture();f.open();await flush();
 f.requests[0].resolve({ok:true,values:{}});
 f.requests[1].resolve(summary('previous-account'));await flush();
 assert.match(f.output.textContent,/previous-account/);
 f.change();f.tick(2500);await flush();
 assert.doesNotMatch(f.output.textContent,/previous-account/);
 f.requests[2].resolve({ok:true,values:{autoDecryptEnabled:true}});await flush();
 assert.match(f.output.textContent,/解密 开/);
 assert.doesNotMatch(f.output.textContent,/previous-account/);
 f.requests[3].resolve(summary('current-account'));await flush();
 assert.match(f.output.textContent,/current-account/);
});
test('closing and reopening during a slow proof discards the old read and tries only the new document',async()=>{
 const f=panelFixture();f.open();await flush();f.close();f.change();f.open();f.toggle();await flush();
 assert.equal(f.requests.length,2);
 f.requests[0].resolve({ok:true,values:{}});f.requests[1].resolve(summary('old-account'));await flush();
 assert.doesNotMatch(f.output.textContent,/old-account/);
 assert.deepEqual(f.requests.slice(2).map(r=>r.message.documentId),['page-b','account-b']);
 f.requests[2].resolve({ok:true,values:{}});f.requests[3].resolve(summary('new-account'));await flush();
 assert.match(f.output.textContent,/new-account/);
 f.hide();f.tick(2500);await flush();assert.equal(f.requests.length,4);
});
test('a synchronous browser diagnostic disconnect settles the read and schedules only one retry',async()=>{
 const f=panelFixture();f.failTransport();f.open();await flush();
 assert.match(f.output.textContent,/账号缓存未确认/);
 assert.equal(f.timers(8000),0);
 assert.equal(f.timers(2500),1);
});
test('mixed-version or incomplete summaries keep missing queue data unknown',async()=>{
 const f=panelFixture();f.open();await flush();
 f.requests[0].resolve({ok:true,values:{}});
 f.requests[1].resolve({ok:true,operationState:{active:'stale',queued:null},operationEvents:{},dailyEvents:[null]});await flush();
 assert.match(f.output.textContent,/操作状态未读取/);
 assert.doesNotMatch(f.output.textContent,/stale/);
});

test('Status stops periodic work while hidden and refreshes before showing an old cache as current',async()=>{
 const f=panelFixture();
 f.open();await flush();
 f.requests[0].resolve({ok:true,values:{}});f.requests[1].resolve(summary('old-status'));await flush();
 assert.equal(f.timers(2500),1);
 f.visibility('hidden');
 assert.equal(f.timers(2500),0);
 for(let i=0;i<24;i++)f.tick(2500);
 await flush();
 assert.equal(f.requests.length,2);
 f.visibility('visible');await flush();
 assert.equal(f.requests.length,4);
 assert.doesNotMatch(f.output.textContent,/old-status/);
 assert.match(f.output.textContent,/读取当前页/);
 f.requests[2].resolve({ok:true,values:{}});f.requests[3].resolve(summary('new-status'));await flush();
 assert.match(f.output.textContent,/new-status/);
 assert.equal(f.timers(2500),1);
});

test('opening Status while hidden defers the request pair until the page is shown',async()=>{
 const f=panelFixture();
 f.visibility('hidden');f.open();await flush();
 assert.equal(f.requests.length,0);
 f.visibility('visible');await flush();
 assert.equal(f.requests.length,2);
});

test('a passive Status reply started before hiding cannot overwrite the visible refresh',async()=>{
 const f=panelFixture();
 f.open();await flush();
 f.visibility('hidden');
 f.requests[0].resolve({ok:true,values:{autoDecryptEnabled:true}});await flush();
 assert.doesNotMatch(f.output.textContent,/解密 开/);
 f.visibility('visible');await flush();
 assert.equal(f.requests.length,2);
 f.requests[1].resolve(summary('hidden-status'));await flush();
 assert.doesNotMatch(f.output.textContent,/hidden-status/);
 assert.equal(f.requests.length,4);
});

test('weekly aggregates use the existing status reply and never create an extra polling loop',async()=>{
 const languageRuntime=vm.createContext({});
 vm.runInContext(readFileSync(new URL('../extension/ui-language.js',import.meta.url),'utf8'),languageRuntime);
 const f=panelFixture(languageRuntime.Cor3UiLanguageFactory.create('zh'));
 f.open();await flush();
 f.requests[0].resolve({ok:true,values:{}});
 f.requests[1].resolve({...summary('weekly'),activityHistory:[{lastAt:Date.UTC(2026,11,25,16,0,0),counts:{done:25,skipped:1,cooldown:1,navigation:1,feedback:3,submitted:3}}]});
 await flush();
 assert.match(f.output.textContent,/成功 25.*跳过 1/);
 assert.match(f.output.textContent,/冷却或维护 1/);
 assert.match(f.output.textContent,/参数切换异常 1/);
 assert.match(f.output.textContent,/提交 3.*收到反馈 3/);
 assert.equal(f.requests.length,2);assert.equal(f.timers(2500),1);
});

test('game log fragments are displayed as bounded redacted text without a document or live HTML parser',()=>{
 const ctx=vm.createContext({});
 vm.runInContext(readFileSync(new URL('../extension/run-log.js',import.meta.url),'utf8'),ctx);
 const plain=ctx.Cor3RunLog.plainLog;
 assert.equal(plain('<div>A&amp;B <b>&#51;</b></div><style>x</style><p>你好&#x21;<br>line</p>'),'A&B 3\n你好!\nline');
 assert.equal(plain('<script>unsafe()</script><img src="https://example.invalid/foo">ok'),'ok');
 assert.equal(plain('Bearer&#32;placeholder'),'Bearer [REDACTED]');
 assert.equal(plain('a'.repeat(70000)).length,65536);
 assert.equal(plain(null),'');
});
