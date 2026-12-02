import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../extension/simple-decrypt-solver.js',import.meta.url),'utf8');
const selectors=source.slice(source.indexOf('\tfunction buttonScore('),source.indexOf('\tfunction getProgressPercent('));
const button=(text,attrs={},disabled=false)=>({textContent:text,disabled,getAttribute:key=>attrs[key]||''});
function fixture(){const context=vm.createContext({});vm.runInContext(selectors,context);return context;}
test('Simple Decrypt never selects force, brute, skip or cancel controls, including class-only labels',()=>{const f=fixture();for(const label of ['Force Decrypt','Brute Hack','Skip','Cancel','强制解密','暴力破解','关闭'])assert.equal(f.buttonScore(button(label)),-1,label);assert.equal(f.buttonScore(button('Decrypt',{class:'force-decrypt'})),-1);assert.equal(f.buttonScore(button('Decrypt',{},true)),-1);assert.ok(f.buttonScore(button('Decrypt'))>0);assert.ok(f.buttonScore(button('Crack'))>0);assert.ok(f.buttonScore({...button(''),value:'Decrypt'})>0);});
test('a missing game button cannot fall through to another dialog or a generated CSS class',()=>{const f=fixture(),outside=button('Decrypt'),doc={querySelector(){assert.fail('must not search the whole document');},querySelectorAll(){return [outside];}},app={querySelectorAll:()=>[button('Force Decrypt'),button('Close')]};assert.equal(f.findDecryptButton(app,doc),null);assert.equal(f.findDecryptButton(null,doc),null);const safe=button('',{'data-sentry-element':'DecryptButtonStyled'});assert.equal(f.findDecryptButton({querySelectorAll:()=>[safe]},doc),safe);});
test('one persistent challenge is handled once, while a new appearance can start a new solve',async()=>{const app={},doc={},appearance={app,doc};let index=0,solves=0;const appearances=[appearance,appearance,appearance,null,appearance,appearance];const context=vm.createContext({POLL_MS:300,log(){},masterAllowed:()=>index<appearances.length,sleep:async()=>{},findApp:()=>appearances[index++],solveOnce:async()=>solves++,Date});const watch=source.slice(source.indexOf('\tasync function watch()'),source.indexOf('  // Restart requires'));
 vm.runInContext(watch,context);await context.watch();assert.equal(solves,2);
});
test('a scoped external game can render a localized start button before any Decrypt text appears',()=>{const body={textContent:'Взлом'},doc={body,querySelector:()=>null};const context=vm.createContext({APP_SELECTOR:'game-container',getDocuments:()=>[doc],isExternalGamePage:()=>true,document:doc});vm.runInContext(source.slice(source.indexOf('\tfunction findApp('),source.indexOf('\tfunction buttonScore(')),context);assert.equal(context.findApp().app,body);});
test('an external 100 percent reading is settled before completion and never clicks twice',async()=>{let time=0,clicks=0;const states=[],app={},doc={body:app};const context=vm.createContext({POLL_MS:300,GAME_TIMEOUT_MS:120000,Date:{now:()=>time},log(){},postStatus:(message,level)=>states.push({message,level,time}),masterAllowed:()=>true,findApp:()=>({app,doc}),findDecryptButton:()=>({dispatchEvent:()=>clicks++}),getProgressPercent:()=>100,isExternalGamePage:()=>true,sleep:async ms=>time+=ms,MouseEvent:class{},window:{},location:{origin:'https://example.invalid'}});vm.runInContext(source.slice(source.indexOf('\tasync function solveOnce('),source.indexOf('\t// --- Watcher')),context);assert.equal(await context.solveOnce(doc),'complete');assert.equal(clicks,1);assert.equal(states.find(x=>x.level==='success').time,3000);});

test('a disappearing challenge or throwing dispatch never confirms or repeats the input',async()=>{
 for(const uncertain of [false,true]){
  const statuses=[],app={},doc={body:app};let time=0,dispatched=0,fallback=0;
  const context=vm.createContext({POLL_MS:300,GAME_TIMEOUT_MS:120000,Date:{now:()=>time},log(){},
   postStatus:(message,level)=>statuses.push({message,level}),masterAllowed:()=>true,
   findApp:()=>dispatched?null:{app,doc},findDecryptButton:()=>({dispatchEvent(){dispatched++;if(uncertain)throw Error('fixture');},click(){fallback++;}}),
   getProgressPercent:()=>null,isExternalGamePage:()=>false,sleep:async ms=>time+=ms,MouseEvent:class{},window:{},location:{origin:'https://fixture.invalid'}});
  vm.runInContext(source.slice(source.indexOf('	async function solveOnce('),source.indexOf('	// --- Watcher')),context);
  assert.equal(await context.solveOnce(doc),'unconfirmed');
  assert.equal(dispatched,1);assert.equal(fallback,0);assert.equal(statuses.filter(x=>x.level==='success').length,0);
 }
});
