import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import{readFileSync}from'node:fs';
const src=readFileSync(new URL('../extension/solver-popup-ui.js',import.meta.url),'utf8');
function setup({label=null,language}={}){let scope={windowId:2,tabId:4,url:'https://cor3.gg/',documentId:'a'.repeat(32),epoch:1};const values={helperMode:false,autoDecryptEnabled:true,autoIceWallEnabled:true,autoSimpleDecryptEnabled:true};const messages=[];const api={windows:{getCurrent:async()=>({id:2,type:'normal'})},runtime:{sendMessage:async m=>{messages.push(m);if(m.type==='solverProfileSet'){if(m.expectedScope.documentId!==scope.documentId)return{ok:false,code:'SOLVER_SCOPE_STALE'};Object.assign(values,m.values)}return{ok:true,scope:{...scope},values:{...values}}}}};const c={chrome:api,Cor3UiLanguage:language,document:{getElementById:()=>label}};vm.runInNewContext(src,c);return{c,values,messages,change(){scope={...scope,documentId:'b'.repeat(32),epoch:2}}}}
test('real popup adapter reads and saves three prefs without any account request',async()=>{const f=setup();assert.equal((await f.c.Cor3SolverPopup.get('autoDecryptEnabled')).autoDecryptEnabled,true);await f.c.Cor3SolverPopup.set({autoDecryptEnabled:false});assert.equal(f.values.autoDecryptEnabled,false);assert.ok(f.messages.every(m=>['solverPageResolve','solverProfileSet'].includes(m.type)))});
test('real popup adapter stays pinned and never writes changed document',async()=>{const f=setup();await f.c.Cor3SolverPopup.current();f.change();await assert.rejects(f.c.Cor3SolverPopup.set({autoDecryptEnabled:false}),/STALE/);assert.equal(f.values.autoDecryptEnabled,true);assert.ok(!f.messages.some(m=>m.type==='solverProfileSet'));await assert.rejects(f.c.Cor3SolverPopup.current(),/STALE/)});
test('paused preference saves and unrelated preference is rejected',async()=>{const f=setup();await f.c.Cor3SolverPopup.master(true);const r=await f.c.Cor3SolverPopup.set({autoSimpleDecryptEnabled:false});assert.equal(r.savedOnly,true);await assert.rejects(f.c.Cor3SolverPopup.set({autoDailyHackEnabled:true}),/INVALID/)});

test('late account migration runtime cannot overwrite a later explicit global pause',async()=>{let writes=0;const c={chrome:{storage:{local:{get:async()=>({helperMode:true}),set:async()=>writes++}}}};vm.runInNewContext(readFileSync(new URL('../extension/center-migration.js',import.meta.url),'utf8'),c);let checked=0;const r=await c.Cor3CenterMigration.apply('FREEL_FF000005-0005',async()=>checked++);assert.equal(writes,0);assert.equal(r.applied,false);assert.equal(checked,1)});


test('a stale connection report stays invalid even if an older reply claims success',async()=>{
 const scope={windowId:2,tabId:4,url:'https://cor3.gg/',documentId:'a'.repeat(32),epoch:1};
 const values={helperMode:false,autoDecryptEnabled:true,autoIceWallEnabled:true,autoSimpleDecryptEnabled:true};
 const ok={ok:true,scope,values};
 const label={textContent:''},waiting=[];
 let calls=0,hold=false;
 const c={chrome:{windows:{getCurrent:async()=>({id:2,type:'normal'})},runtime:{sendMessage(){
  ++calls;
  return hold?new Promise(resolve=>waiting.push(resolve)):Promise.resolve(ok);
 }}},document:{getElementById:()=>label}};
 vm.runInNewContext(src,c);
 await c.Cor3SolverPopup.current();
 assert.match(label.textContent,/已连接/);
 hold=true;
 const old=c.Cor3SolverPopup.current(),recent=c.Cor3SolverPopup.current();
 waiting[1]({ok:false,code:'SOLVER_SCOPE_STALE'});
 await assert.rejects(recent,/SOLVER_SCOPE_STALE/);
 waiting[0](ok);
 await assert.rejects(old,/SOLVER_SCOPE_STALE/);
 assert.match(label.textContent,/请重新打开插件/);
 const settledCalls=calls;
 await assert.rejects(c.Cor3SolverPopup.current(),/SOLVER_SCOPE_STALE/);
 assert.equal(calls,settledCalls);
});

test('solver popup renders keyed connection and stale states without introducing account access',async()=>{
 const label={textContent:''},keys=[];
 const f=setup({label,language:{setMessage(node,id){keys.push(id);node.textContent=id;}}});
 await f.c.Cor3SolverPopup.current();
 assert.equal(label.textContent,'solver.connected');
 f.change();
 await assert.rejects(f.c.Cor3SolverPopup.current(),/SOLVER_SCOPE_STALE/);
 assert.deepEqual(keys,['solver.connected','solver.scopeChanged']);
 assert.ok(f.messages.every(m=>m.type==='solverPageResolve'));
});
