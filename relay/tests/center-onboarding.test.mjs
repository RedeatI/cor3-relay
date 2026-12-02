import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../extension/center-ui.js',import.meta.url),'utf8');
const localeSource=readFileSync(new URL('../extension/ui-language.js',import.meta.url),'utf8');
const bound=()=>({windowId:10,tabId:4,id:4,accountId:'FREEL_FF000008-0008',documentId:'11'.repeat(16),url:'https://cor3.gg/',epoch:1});
function fixture({gecko=false,chromium=false,sideFails=false,code=null,windowType='normal',windowFailure=false}={}){let current=bound();const sent=[],opened=[],side=[],status={textContent:'',getAttribute:()=>null},warning={...status,hidden:true};let windowReads=0;const api={windows:{getCurrent:async()=>{windowReads++;if(windowFailure)throw Error('unavailable');return {id:10,type:windowType}}},runtime:{getURL:p=>'moz-extension://fixture/'+p,sendMessage:async m=>{sent.push(m);if(m.type==='cor3-center-auto-bind')return code?{ok:false,code}:{ok:true,tab:current};if(m.type==='centerResolve')return {ok:true,tab:current};return {ok:true,value:'fixture'}}},tabs:{create:async x=>{opened.push(x);return {id:99}}},scripting:{executeScript:async()=>assert.fail('UI-only route must not execute content')}};if(gecko)api.sidebarAction={open:async()=>{side.push('gecko');if(sideFails)throw Error('unavailable');return 'sidebar'}};if(chromium)api.sidePanel={open:async o=>{side.push(o);if(sideFails)throw Error('unavailable');return 'sidepanel'}};const context={chrome:api,document:{getElementById:id=>id==='centerConnectionStatus'?status:id==='centerAccountWarning'?warning:null}};vm.runInNewContext(localeSource,context);context.Cor3UiLanguage=context.Cor3UiLanguageFactory.create('zh');vm.runInNewContext(source,context);return {ui:context.Cor3CenterUi,api,opened,sent,side,status,warning,windowReads:()=>windowReads,set:b=>current=b};}
test('automatic init uses own browser window once, no webpage and no master command',async()=>{const f=fixture();const b=await f.ui.ready;assert.equal(b.windowId,10);assert.equal(f.sent.filter(m=>m.type==='cor3-center-auto-bind').length,1);assert.equal(f.sent[0].windowId,10);assert.equal(f.opened.length,0);assert.ok(!f.sent.some(m=>m.action));assert.match(f.status.textContent,/FREEL_FF000008-0008/)});
test('startup store callers share singleflight init',async()=>{const f=fixture();const [a,b,c]=await Promise.all([f.ui.binding(),f.ui.binding(),f.ui.openBinding()]);assert.equal(a.epoch,b.epoch);assert.equal(b.epoch,c.epoch);assert.equal(f.sent.filter(m=>m.type==='cor3-center-auto-bind').length,1);assert.equal(f.opened.length,0)});
test('window API failure or popout refuses with no focus fallback',async()=>{for(const options of [{windowFailure:true},{windowType:'popup'}]){const f=fixture(options);assert.equal(await f.ui.ready,null);await assert.rejects(()=>f.ui.binding());assert.equal(f.sent.length,0);assert.equal(f.opened.length,0)}});
test('ambiguous or not-ready automatic result exposes specific reason without retry',async()=>{for(const code of ['CENTER_ACCOUNT_AMBIGUOUS','CENTER_ACCOUNT_NOT_READY','CENTER_OTHER_WINDOW_BOUND']){const f=fixture({code});assert.equal(await f.ui.ready,null);await assert.rejects(()=>f.ui.master(false));await assert.rejects(()=>f.ui.send(4,{action:'fixture-write'}));assert.equal(f.sent.length,1);assert.equal(f.opened.length,0);assert.ok(f.status.textContent.length>10)}});
test('Chromium and Gecko open the native sidebar synchronously even without a bound game account',async()=>{
 for (const mode of ['chromium','gecko']) {
  const f=fixture({[mode]:true,code:'CENTER_ACCOUNT_NOT_FOUND'});
  assert.equal(await f.ui.panelReady,true);
  const reads=f.windowReads(),messages=f.sent.length;
  const opening=f.ui.panel({isTrusted:true,tabId:7,windowId:20});
  assert.equal(f.side.length,1,'native API called before any await');
  assert.equal(f.windowReads(),reads);
  assert.equal(f.sent.length,messages);
  if(mode==='chromium')assert.deepEqual({...f.side[0]},{windowId:10});
  else assert.equal(f.side[0],'gecko');
  assert.equal(await opening,mode==='chromium'?'sidepanel':'sidebar');
  assert.equal(await f.ui.ready,null);
  assert.equal(f.opened.length,0);
 }
});
test('side panel can be opened before a pending account verification completes',async()=>{
 let resolveProof;
 const f=fixture({chromium:true});
 f.api.runtime.sendMessage=()=>new Promise(resolve=>{resolveProof=resolve;});
 assert.equal(await f.ui.panelReady,true);
 assert.equal(await f.ui.panel({isTrusted:true}),'sidepanel');
 resolveProof({ok:false,code:'CENTER_ACCOUNT_NOT_FOUND'});
 assert.equal(await f.ui.ready,null);
});
test('side panel refuses early, synthetic, unsupported and non-normal window calls',async()=>{
 const f=fixture({chromium:true});
 await assert.rejects(f.ui.panel({isTrusted:true}),/CENTER_SIDEBAR_UNAVAILABLE/);
 assert.equal(await f.ui.panelReady,true);
 await assert.rejects(f.ui.panel({isTrusted:false}),/CENTER_SIDEBAR_UNAVAILABLE/);
 assert.equal(f.side.length,0);
 for(const options of [{},{chromium:true,windowFailure:true},{gecko:true,windowType:'popup'}]){
  const unavailable=fixture(options);
  assert.equal(await unavailable.ui.panelReady,false);
  await assert.rejects(unavailable.ui.panel({isTrusted:true}),/CENTER_SIDEBAR_UNAVAILABLE/);
  assert.equal(unavailable.side.length,0);
 }
});
test('a failed native open does not switch browser APIs or navigate a tab',async()=>{
 const f=fixture({chromium:true,gecko:true,sideFails:true});
 assert.equal(await f.ui.panelReady,true);
 await assert.rejects(f.ui.panel({isTrusted:true}),/unavailable/);
 assert.equal(f.side.length,1);
 assert.deepEqual({...f.side[0]},{windowId:10});
 assert.equal(f.opened.length,0);
});
test('invalid old UI never auto changes binding or resumes new account',async()=>{const f=fixture();await f.ui.ready;await f.ui.binding();f.set({...bound(),windowId:20,tabId:8,accountId:'FREEL_FF000004-0004',documentId:'22'.repeat(16),epoch:2});await assert.rejects(()=>f.ui.binding(),/CENTER_UI_REOPEN_REQUIRED/);const count=f.sent.length;await assert.rejects(()=>f.ui.openBinding(),/CENTER_UI_REOPEN_REQUIRED/);await assert.rejects(()=>f.ui.master(false),/CENTER_UI_REOPEN_REQUIRED/);await assert.rejects(()=>f.ui.send(8,{action:'fixture-write'}),/CENTER_UI_REOPEN_REQUIRED/);assert.equal(f.sent.length,count);assert.equal(f.sent.filter(m=>m.type==='cor3-center-auto-bind').length,1);assert.equal(f.opened.length,0)});
test('HTML has in-plugin status and no binding page/button',()=>{const html=readFileSync(new URL('../extension/popup.html',import.meta.url),'utf8');assert.ok(html.includes('id="centerConnectionStatus"'));assert.ok(!html.includes('id="centerOpenBinding"'));assert.ok(!html.includes('href="center-bind.html"'))});
test('migration uncertainty has explicit fixed no-retry UI notice',async()=>{for(const code of ['CENTER_MIGRATION_INCOMPLETE','CENTER_MIGRATION_REVIEW_REQUIRED','CENTER_MIGRATION_UNAVAILABLE']){const f=fixture({code});assert.equal(await f.ui.ready,null);assert.match(f.status.textContent,/设置升级/);assert.match(f.status.textContent,/本次未启动/);await assert.rejects(()=>f.ui.binding());assert.equal(f.sent.length,1)}});

test('blocked binding exposes its localized reason above collapsed details',async()=>{const bad=fixture({code:'CENTER_OTHER_WINDOW_BOUND'});await bad.ui.ready;assert.equal(bad.warning.hidden,false);assert.equal(bad.warning.textContent,bad.status.textContent);const good=fixture();await good.ui.ready;assert.equal(good.warning.hidden,true);});
