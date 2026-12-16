import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=name=>readFileSync(new URL('../extension/'+name,import.meta.url),'utf8');
function fixture(initialLanguage) {
 const observers=[];
 const context=vm.createContext({MutationObserver:class {
  constructor(callback){this.callback=callback;observers.push(this);}
  observe(){}
  disconnect(){this.closed=true;}
 }});
 vm.runInContext(src('ui-language.js'),context);
 const factory=context.Cor3UiLanguageFactory;
 return {language:factory.create(initialLanguage),observers};
}

test('game preference controls the documented languages and English is the standalone default',()=>{
 for(const [initial,expected] of [[undefined,'en'],['en','en'],['zh','zh'],['fr','fr'],['it','en'],[null,'en']]){
  const {language}=fixture(initial);
  assert.equal(language.get(),expected);
  assert.equal(language.set,undefined);
  assert.equal(language.refreshPreference,undefined);
 }
});

test('legacy extension preferences and browser language cannot override a game locale',()=>{
 const preferenceReads=[],preferenceWrites=[];
 const context=vm.createContext({
  chrome:{storage:{local:{
   get:async key=>{preferenceReads.push(key);return {cor3RelayUiLanguage:'zh'};},
   set:async value=>{preferenceWrites.push(value);},
  },onChanged:{addListener:()=>assert.fail('language must not listen to old preferences')}},
  i18n:{getUILanguage:()=> 'zh-CN'}},
  navigator:{language:'zh-CN',languages:['zh-CN','en-US']},
  window:{},document:{},location:{protocol:'https:',origin:'https://fixture.invalid'},
 });
 vm.runInContext(src('ui-language.js'),context);
 const language=context.Cor3UiLanguage;
 assert.ok(language);
 assert.equal(language.get(),'en');
 language.useGameLanguage('zh');
 assert.equal(language.get(),'zh');
 assert.deepEqual(preferenceReads,[]);
 assert.deepEqual(preferenceWrites,[]);
});

test('separate surfaces render independently until each receives its game locale',()=>{
 const popup=fixture(), page=fixture('zh'), updates=[];
 popup.language.onChanged(id=>updates.push(id));
 popup.language.useGameLanguage('zh');
 popup.language.useGameLanguage('zh');
 assert.equal(page.language.get(),'zh');
 popup.language.useGameLanguage('unsupported');
 assert.equal(page.language.get(),'zh');
 assert.equal(popup.language.get(),'en');
 assert.deepEqual(updates,['zh','en']);
});

test('empty market messages use complete sentences in both languages',()=>{
 const {language}=fixture('zh');
 const labels=['popup.noMarketDataAvailable','popup.makeSureYouHaveTheCor3GgTab'];
 assert.deepEqual(labels.map(id=>language.message(id)),['暂无市场数据。','请确认已打开 cor3.gg 游戏页。']);
 language.useGameLanguage('en');
 assert.deepEqual(labels.map(id=>language.message(id)),['No market data available.','Make sure you have the cor3.gg tab open.']);
});
test('reward-mail diagnostics localize all states and render only valid counts when supplied',()=>{
 const fixed=['read-started','stash-fallback','sorting','read-unconfirmed','claim-sent',
  'claim-not-sent','claim-send-unconfirmed','claim-confirmed','claim-unconfirmed','capacity',
  'claim-rejected','claim-reply-unmatched','sale-no-candidate'];
 for(const locale of ['en','zh','de','es','fr','ja','ru']){
  const {language}=fixture(locale);
  const labels=fixed.map(step=>language.logText('expedition-mail.'+step,''));
  assert.equal(new Set(labels).size,fixed.length);
  for(const label of labels)assert.doesNotMatch(label,/^$|^(?:runtime\.event|expedition-mail)\./);
  const text=language.logText('expedition-mail.state','',undefined,{pending:28,eligible:0});
  assert.match(text,/28/);
  assert.match(text,/0/);
  const base=language.logText('expedition-mail.state','');
  assert.equal(language.logText('expedition-mail.state','',undefined,{pending:'99',eligible:-5,other:'masked'}),base);
  assert.match(language.logText('expedition-mail.state','',undefined,{eligible:3}),/3/);
  assert.doesNotMatch(language.logText('expedition-mail.state','',undefined,{pending:1.2,eligible:3}),/1\.2/);
 }
 const {language}=fixture('en');
 assert.equal(language.logText('event.unknown',''),'event.unknown');
 assert.equal(language.logText('event.unknown','Original message'),'Original message');
 assert.equal(language.logText('invalid free text',''),'');
});

test('inventory, resource and expedition hints use explicit Chinese labels',()=>{
 const {language}=fixture('zh');
 for(const [id,zh] of [
  ['popup.noMatches','没有匹配项'],
  ['popup.noResourceData','暂无资源数据'],
  ['popup.minimumCrToKeepAutoExpeditionRunning','维持自动远征所需的最低 CR'],
 ]) assert.equal(language.message(id),zh);
});

function textNode(value){return {nodeType:3,nodeValue:value,childNodes:[],parentElement:{closest:()=>null}};}
function ownedRoot(children){
 const root={nodeType:11,childNodes:children,contains(node){for(let x=node;x;x=x.parentNode)if(x===this)return true;return false;}};
 children.forEach(node=>node.parentNode=root);
 return root;
}

function keyedElement(values = {}, children = []) {
 const attrs=new Map(Object.entries(values));
 const node={
  nodeType:1,
  childNodes:children,
  get children(){return this.childNodes.filter(child=>child.nodeType===1);},
  get firstChild(){return this.childNodes[0];},
  get textContent(){return this.childNodes.map(child=>child.nodeValue??child.textContent).join('');},
  set textContent(value){this.childNodes=[textNode(value)];this.firstChild.parentElement=this;this.firstChild.parentNode=this;},
  getAttribute:key=>attrs.get(key)??null,
  hasAttribute:key=>attrs.has(key),
  setAttribute:(key,value)=>attrs.set(key,value),
  removeAttribute:key=>attrs.delete(key),
  closest:()=>null,
 };
 for(const child of children){child.parentNode=node;child.parentElement=node;}
 return node;
}

test('keyed labels, accessible attributes and owned shadow metadata follow the shared language',()=>{
 const {language}=fixture('en');
 const label=keyedElement({'data-i18n-key':'c3.tabs.tasks','data-i18n-aria-label-key':'c3.panel.close'});
 const icon=keyedElement(), button=keyedElement({'data-i18n-key':'c3.tabs.tasks'},[icon]);
 const root=ownedRoot([label,button]);root.host=keyedElement();
 language.observe(root);
 assert.equal(label.textContent,'Tasks');
 assert.equal(root.host.getAttribute('lang'),'en');
 assert.equal(root.host.getAttribute('dir'),'ltr');
 assert.equal(label.getAttribute('aria-label'),'Close panel');
 assert.equal(button.firstChild,icon);
 language.useGameLanguage('zh');
 assert.equal(label.textContent,'任务');
 assert.equal(root.host.getAttribute('lang'),'zh-CN');
 assert.equal(label.getAttribute('aria-label'),'关闭面板');
 assert.equal(button.firstChild,icon);
 assert.equal(language.locale().formatTag,'zh-CN');
});

test('dynamic keyed messages keep raw substitution data rather than re-translating it',()=>{
 const {language,observers}=fixture('en');
 const node=keyedElement({'data-i18n-key':'c3.tabs.tasks'}),root=ownedRoot([node]);
 language.observe(root);
 const raw='FREEL_FF000001-0001 任务.eb52x {published}';
 language.setMessage(node,'popup.installedAndPublicVersions',{installed:raw,published:'2.3.36'});
 observers[0].callback([{type:'childList',addedNodes:[node.firstChild]}]);
 assert.equal(node.textContent,'Installed v'+raw+' / Public v2.3.36');
 language.useGameLanguage('zh');
 assert.equal(node.textContent,'已安装 v'+raw+' / 公开版 v2.3.36');
 language.setText(node,'操作状态未读取');
 language.useGameLanguage('en');
 assert.equal(node.textContent,'操作状态未读取');
 assert.equal(language.message('popup.lootItemCount',{count:1}),'Loot (1 item)');
 assert.equal(language.message('popup.lootItemCount',{count:2}),'Loot (2 items)');
});

test('unchanged raw values write to the DOM once and stay unchanged when switching language',()=>{
 const {language}=fixture('en');
 const node=keyedElement();
 let writes=0,text='';
 Object.defineProperty(node,'textContent',{get:()=>text,set:value=>{writes++;text=value;}});
 language.observe(ownedRoot([node]));
 for(let i=0;i<100;i++)language.setText(node,'操作状态未读取');
 assert.equal(writes,1);
 assert.equal(node.textContent,'操作状态未读取');
 language.useGameLanguage('zh');
 assert.equal(text,'操作状态未读取');
 assert.equal(writes,1);
});
test('new logs and unkeyed text that resemble translations stay raw',()=>{
 const {language,observers}=fixture();
 const text=textNode('本轮已加入队列，进度会自动更新');
 const root=ownedRoot([text]);language.observe(root);
 language.useGameLanguage('en');
 const newText=keyedElement({},[textNode('操作状态未读取')]);
 root.childNodes.push(newText);newText.parentNode=root;
 observers[0].callback([{type:'childList',addedNodes:[newText]}]);
 for(const locale of ['zh','en']){
  language.useGameLanguage(locale);
  assert.equal(text.nodeValue,'本轮已加入队列，进度会自动更新');
  assert.equal(newText.textContent,'操作状态未读取');
 }
});
test('the extension has no manual language selector and the C3 language runtime loads before the shell',()=>{
 for(const name of ['popup.html','popup.css','inpage-controls.js','helper-ui-shell.js']){
  assert.doesNotMatch(src(name),/uiLanguageSettings|ui-language-options|data-ui-language|langToggleBtn|langDropdown/,name);
 }
 const manifest=JSON.parse(src('manifest.json'));
 const gamePage=manifest.content_scripts.find(entry=>entry.js.includes('helper-ui-shell.js'));
 assert.ok(gamePage.js.indexOf('ui-language.js')<gamePage.js.indexOf('helper-ui-shell.js'));
 assert.ok(src('helper-ui-shell.js').includes('Cor3UiLanguage?.observe?.(node.shadowRoot||node)'));
});

test('popup connection and account verification follow one language and retain the account ID',()=>{
 const {language}=fixture(),account='FREEL_FF000001-0001';
 const heading=src('popup.html').match(/<details><summary data-i18n-key="([^"]+)">[^<]+<\/summary><p id="centerAccountStatus"/)[1];
 const connected=src('solver-popup-ui.js').match(/status\('(solver[.]connected)'/)[1];
 const accountKey=src('center-ui.js').match(/status\('(binding[.]accountVerified)'/)[1];
 const expected={
  en:['Puzzle solvers are connected to this game page without account identification. Other features verify the account separately.','Account verification for other features','Account in this window: '+account+'. Saved settings for this account apply.'],
  zh:['三个解密功能已连接当前游戏页面，无需识别账号。其他功能单独核验账号。','其他功能账号核验','已识别当前窗口账号：'+account+'。功能状态遵循此账号的已保存设置。'],
 };
 for(const lang of ['en','zh','en']){
  language.useGameLanguage(lang);
  assert.deepEqual([language.message(connected),language.message(heading),language.message(accountKey,{account})],expected[lang]);
 }
});

test('one tooltip update localizes only that attribute and leaves descendants untouched',()=>{
 const f=fixture('en');
 let visits=0;
 const attributes=new Map();
 const child=textNode('关闭');
 Object.defineProperty(child,'nodeValue',{get(){visits++;return '关闭';},set(){}});
 const node={nodeType:1,childNodes:[child],closest:()=>null,matches:()=>false,getAttribute:key=>attributes.get(key)??null,setAttribute:(key,value)=>attributes.set(key,value)};
 f.language.observe(ownedRoot([node]));
 visits=0;
 node.setAttribute('data-i18n-title-key','c3.panel.close');
 f.observers[0].callback([{type:'attributes',target:node,attributeName:'data-i18n-title-key'}]);
 assert.equal(node.getAttribute('title'),'Close panel');
 assert.equal(visits,0);
});
test('new content inside a raw subtree keeps its attributes verbatim',()=>{
 const f=fixture('en');
 const attributes=new Map([['aria-label','关闭'],['data-i18n-aria-label-key','c3.panel.close']]);
 const node={nodeType:1,childNodes:[],closest:()=>({}),matches:()=>false,getAttribute:key=>attributes.get(key)??null,setAttribute:(key,value)=>attributes.set(key,value)};
 const root=ownedRoot([]);f.language.observe(root);
 root.childNodes.push(node);node.parentNode=root;
 f.observers[0].callback([{type:'childList',addedNodes:[node]}]);
 f.observers[0].callback([{type:'attributes',target:node,attributeName:'data-i18n-aria-label-key'}]);
 assert.equal(node.getAttribute('aria-label'),'关闭');
});
test('mutation bursts visit nested insertions once and ignore detached nodes',()=>{
 const {language,observers}=fixture('en');
 const root=ownedRoot([]);language.observe(root);
 let reads=0,detachedReads=0;
 const child=keyedElement({'data-i18n-aria-label-key':'c3.panel.close'});
 const get=child.getAttribute;
 child.getAttribute=name=>{if(name==='aria-label')reads++;return get(name);};
 const parent=keyedElement({},[child]);root.childNodes.push(parent);parent.parentNode=root;
 const detached=keyedElement();
 detached.getAttribute=()=>{detachedReads++;return null;};
 observers[0].callback([
  {type:'childList',addedNodes:[parent]},
  {type:'childList',addedNodes:[child,detached]},
  ...Array.from({length:60},()=>({type:'attributes',target:child,attributeName:'data-i18n-aria-label-key'})),
 ]);
 assert.equal(reads,1);
 assert.equal(detachedReads,0);
 assert.equal(get('aria-label'),'Close panel');
 language.useGameLanguage('zh');
 assert.equal(get('aria-label'),'关闭面板');
});

test('dynamic accessible attributes switch languages and can be replaced with raw values',()=>{
 const {language}=fixture('en');
 const raw='Widget X-1 {reference}';
 const node=keyedElement({'data-i18n-aria-description-key':'c3.panel.close'});language.observe(ownedRoot([node]));
 language.setMessageAttribute(node,'aria-description','popup.detectedAndReference',{detected:raw,reference:'12'});
 assert.equal(node.getAttribute('aria-description'),'Detected: '+raw+' · Reference: 12');
 language.useGameLanguage('zh');
 assert.equal(node.getAttribute('aria-description'),'检测到：'+raw+' · 参考版本：12');
 language.setRawAttribute(node,'aria-description',null);
 language.useGameLanguage('en');
 assert.equal(node.getAttribute('aria-description'),null);
});

test('language disposal disconnects owned roots and rejects future updates',()=>{
 const {language,observers}=fixture('zh');
 const node=keyedElement({'data-i18n-key':'c3.label.operation-status-not-read'});
 language.observe(ownedRoot([node]));
 assert.equal(node.textContent,'操作状态未读取');
 language.useGameLanguage('en');
 assert.equal(node.textContent,'Operation status not read');
 language.dispose();
 assert.equal(observers[0].closed,true);
 language.useGameLanguage('zh');
 assert.equal(node.textContent,'Operation status not read');
});

test('the legacy helper-only row is gone and the saved pause remains available beside toolbar preferences',()=>{
 const html=src('popup.html');
 assert.ok(!html.includes('Helper-Only Mode'));
 assert.equal((html.match(/id="helperModeToggle"/g)||[]).length,1);
 assert.ok(html.indexOf('id="helperModeToggle"')>html.indexOf('id="status"'));
 assert.ok(!html.includes('id="uiLanguageSettings"'));
 assert.match(html,/<span id="helperModeLabel" data-i18n-key="popup.pauseAutomation">暂停自动化<\/span>/);
});

test('read, daily and wake events follow the game language and distinguish outcomes',()=>{
 for(const locale of ['en','zh','de','fr','es','ja','ru']){
  const {language}=fixture(locale);
  const log=(code,message)=>language.logText(code,message,undefined,undefined,true);
  assert.equal(log('event.unknown','detail'),'event.unknown detail');
  const queued=language.message('runtime.event.queued');
  assert.equal(log('queue.queued',queued),queued);
  for(const [code,raw] of [['read.ok','READ_COMPLETE'],['read.loading','READ_STARTED'],['daily.schedule.next','Next daily hack check scheduled']]){
   assert.ok(log(code,raw));assert.notEqual(log(code,raw),raw);assert.notEqual(log(code,raw),code);
  }
  assert.notEqual(log('read.loading','READ_STARTED'),log('read.loading','READ_RESUMED'));
  assert.notEqual(log('read.partial','MARKET_DATA_TIMEOUT'),log('read.partial','MERC_DATA_TIMEOUT'));
  assert.notEqual(log('daily.auto.api','Daily claim state parsed'),log('daily.auto.api','Daily claim API failed — will retry later'));
  assert.equal(log('daily.auto.api','additional detail'),'daily.auto.api additional detail');
  assert.equal(language.logText('daily.auto.api','additional detail'),'additional detail');
  assert.match(log('market.heartbeat.gap','后台检查间隔 125 秒，已恢复'),/125/);
 }
});
