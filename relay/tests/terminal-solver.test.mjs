import test from'node:test';import assert from'node:assert/strict';import vm from'node:vm';import{readFileSync}from'node:fs';
const code=readFileSync(new URL('../extension/decrypt-solver.js',import.meta.url),'utf8');
function fixture({drop=()=>false,localized=false,delayMs=60,reply=true,secret=[2,1,2,0]}={}){
 let at=0,live=true,cursor=0,app,active,afterSleep=null;const values=['v1.0','GET','LTE','AES'],fields=[['v1.0','v1.1','v2.0'],['GET','PUT','POST'],['LTE','Fiber','Sat'],['AES','RSA','DES']],pending=[],submissions=[],reports=[];
 let text=fields.map((f,i)=>'F'+i+' → '+f.join(' / ')).join('\n')+'\n'+(localized?'剩余尝试：8':'Attempts: 8');
 const log={isConnected:true,getClientRects:()=>[{}],get innerText(){return text;}};
 const buttons=fields.map((f,i)=>({getAttribute:()=>null,querySelectorAll:()=>[{textContent:'F'+i},{get textContent(){return values[i];}}]}));
 app={isConnected:true,getClientRects:()=>[{}],querySelector:()=>log,querySelectorAll:()=>buttons,focus(){},dispatchEvent(e){if(e.type!=='keydown'||drop(e.key,submissions.length))return;if(e.key==='ArrowLeft')cursor=Math.max(0,cursor-1);if(e.key==='ArrowRight')cursor=Math.min(fields.length-1,cursor+1);if(['ArrowDown','ArrowUp'].includes(e.key)){const field=cursor,step=e.key==='ArrowUp'?1:-1;pending.push({at:at+delayMs,fn:()=>{const f=fields[field],i=f.indexOf(values[field]);values[field]=f[(i+step+f.length)%f.length];}});}if(e.key==='Enter'){const combo=values.join(' ');submissions.push(combo);const mismatch=values.reduce((n,v,i)=>n+(v!==fields[i][secret[i]]),0);if(reply)pending.push({at:at+80,fn:()=>{text+='\n'+(localized?'输入：'+combo+'\n结果：\n不匹配数：'+mismatch:'Input: '+combo+'\nResult:\nMismatched '+mismatch);}});}}};active=app;
 const ctx=vm.createContext({lifecycleTicket:'fixture',console:{log(){}},Date:{now:()=>at},KeyboardEvent:class{constructor(type,o){Object.assign(this,{type},o);}},document:{querySelectorAll:()=>active?[active]:[]},getComputedStyle:()=>({visibility:'visible'}),lifecycleRun:{sleep:async ms=>{at+=ms;for(let i=pending.length-1;i>=0;i--)if(pending[i].at<=at){pending.splice(i,1)[0].fn();}if(afterSleep)afterSleep();await new Promise(r=>setImmediate(r));}},masterAllowed:()=>live,report:code=>reports.push(code),window:{postMessage:m=>reports.push(m.code)},location:{origin:'https://cor3.gg'}});
 const start=code.indexOf('  const sleep='),end=code.indexOf('  waitForMinigame().catch');vm.runInContext(code.slice(start,end)+'\nthis.T={detectFields,responseRecords,freshResponse,combinations,distance,chooseGuess,submitGuess,waitValueChange,waitForResponse,runSolver,waitForMinigame};',ctx);
 return {T:ctx.T,session:{app,log,fields},submissions,values,reports,fields,get text(){return text;},clock:()=>at,advance:ms=>at+=ms,stop:()=>live=false,replace:()=>active={...app},onSleep:f=>afterSleep=f,append:t=>text+='\n'+t};
}
test('bounded Hamming minimax solves every 4x3 answer without repeating a guess',()=>{const f=fixture(),all=f.T.combinations(f.fields);let worst=0;for(let target=0;target<all.length;target++){let candidates=all.map((_,i)=>i),tried=new Set(),solved=false;for(let round=0;round<8;round++){const g=f.T.chooseGuess(all,candidates,tried);assert.ok(g>=0);assert.equal(tried.has(g),false);tried.add(g);const mismatch=f.T.distance(all[g],all[target]);if(mismatch===0){solved=true;worst=Math.max(worst,tried.size);break;}candidates=candidates.filter(p=>f.T.distance(all[g],all[p])===mismatch);}assert.equal(solved,true,'target '+target);}assert.ok(worst<=6,'maximum '+worst);});
test('delayed rendered parameter updates are observed before Enter; full game reaches a verified match',async()=>{const f=fixture({delayMs:180});await f.T.runSolver(f.session);assert.ok(f.submissions.length>0);assert.equal(new Set(f.submissions).size,f.submissions.length);assert.equal(f.submissions.at(-1),'v2.0 PUT Sat AES');assert.ok(f.reports.includes('TERMINAL_MATCHED'));});
test('Chinese input/result/mismatch feedback works without an English Attempts header',async()=>{const f=fixture({localized:true});await f.T.runSolver(f.session);assert.equal(f.submissions.at(-1),'v2.0 PUT Sat AES');assert.ok(f.reports.includes('TERMINAL_MATCHED'));});
test('old matching input feedback cannot satisfy a new pending submission',()=>{const f=fixture(),old=[{combo:'A B',mismatch:3}];assert.equal(f.T.freshResponse(old,old,'A B'),null);assert.equal(f.T.freshResponse(old,[...old,{combo:'A B',mismatch:2}],'A B'),2);assert.equal(f.T.freshResponse(old,[...old,{combo:'A B',mismatch:3}],'A B'),3);});
test('a parameter that never renders aborts before Enter',async()=>{const f=fixture({delayMs:10000});await assert.rejects(f.T.submitGuess(f.session,[2,1,2,0]),/TERMINAL_NAVIGATION_UNCONFIRMED/);assert.equal(f.submissions.length,0);});
test('a replaced challenge cannot receive a late parameter or Enter',async()=>{const f=fixture();f.onSleep(()=>f.replace());await assert.rejects(f.T.submitGuess(f.session,[2,1,2,0]),/TERMINAL_SESSION_CHANGED/);assert.equal(f.submissions.length,0);});
test('a stopped page solver cannot send any further input',async()=>{const f=fixture();f.stop();await assert.rejects(f.T.submitGuess(f.session,[0,0,0,0]),/TERMINAL_SESSION_CHANGED/);assert.equal(f.submissions.length,0);});
test('missing response causes one submission and no automatic resubmit',async()=>{const f=fixture({reply:false});await assert.rejects(f.T.runSolver(f.session),/TERMINAL_RESPONSE_UNCONFIRMED/);assert.equal(f.submissions.length,1);});
test('unsupported or duplicated field options are rejected before combinatorial work',()=>{const f=fixture();assert.throws(()=>f.T.combinations([['a','a']]),/TERMINAL_FIELDS_UNSUPPORTED/);assert.throws(()=>f.T.combinations(Array(8).fill(['a','b','c'])),/TERMINAL_FIELDS_UNSUPPORTED/);});
test('two identical support lists are recognized as one challenge by the page watcher',async()=>{
 const f=fixture();
 f.append(f.text);
 f.onSleep(()=>{if(f.reports.includes('TERMINAL_STARTED')||f.clock()>1200)f.stop();});
 await f.T.waitForMinigame();
 assert.equal(f.reports.filter(code=>code==='TERMINAL_STARTED').length,1);
});
test('partial, differently ordered or conflicting duplicate support lists leave the puzzle untouched',async()=>{
 for(const edit of [lines=>lines.slice(1),lines=>lines.reverse(),lines=>lines.map((line,i)=>i===2?line.replace('Sat','Radio'):line)]){
  const f=fixture();
  f.append(edit(f.text.split('\n').filter(line=>line.includes('→'))).join('\n'));
  f.onSleep(()=>{if(f.clock()>1000)f.stop();});
  await f.T.waitForMinigame();
  assert.ok(!f.reports.includes('TERMINAL_STARTED'));
  assert.equal(f.submissions.length,0);
 }
});
test('an unrelated zero-mismatch log cannot mark this parameter set solved',async()=>{const f=fixture();f.append('Input: not the current fields\nResult:\nMismatched 0');await f.T.runSolver(f.session);assert.ok(f.submissions.length>0);assert.equal(f.submissions.at(-1),'v2.0 PUT Sat AES');});

test('a late scheduled observation accepts an already rendered field before declaring timeout',async()=>{const f=fixture();f.onSleep(()=>{f.values[0]='v1.1';f.advance(5000);});await f.T.waitValueChange(f.session,0,'v1.0',1500);assert.equal(f.values[0],'v1.1');assert.equal(f.submissions.length,0);});

test('a single dropped change after three confirmed submissions recovers before the one Enter',async()=>{
 let lost=false;
 const f=fixture({drop:(key,n)=>n===3&&!lost&&['ArrowUp','ArrowDown'].includes(key)&&(lost=true)});
 await f.T.runSolver(f.session);
 assert.ok(lost);
 assert.ok(f.reports.includes('TERMINAL_NAVIGATION_RECOVERED'));
 assert.equal(f.submissions.at(-1),'v2.0 PUT Sat AES');
 assert.equal(new Set(f.submissions).size,f.submissions.length);
});
test('a dropped horizontal move repairs the wrong column and rechecks the entire selection',async()=>{
 let lost=false;
 const f=fixture({drop:key=>!lost&&key==='ArrowRight'&&(lost=true)});
 await f.T.submitGuess(f.session,[2,1,2,0]);
 assert.deepEqual(f.submissions,['v2.0 PUT Sat AES']);
});
test('a late paint in the recovery window is read without a second change',async()=>{
 let changes=0;
 const f=fixture({delayMs:1660,drop:key=>{if(key==='ArrowUp'||key==='ArrowDown')changes++;return false;}});
 await f.T.submitGuess(f.session,[1,0,0,0]);
 assert.equal(changes,1);
 assert.deepEqual(f.submissions,['v1.1 GET LTE AES']);
});
test('recovery stops when a new result appears or the session is interrupted',async()=>{
 for(const mode of ['feedback','replace','stop']){
  const f=fixture({drop:key=>key==='ArrowUp'||key==='ArrowDown'});
  let changed=false;
  f.onSleep(()=>{if(!changed&&f.clock()>1720){changed=true;if(mode==='feedback')f.append('Input: outstanding\nResult: Mismatched 2');else f[mode]();}});
  await assert.rejects(f.T.submitGuess(f.session,[1,0,0,0]),/TERMINAL_SESSION_CHANGED/);
  assert.ok(changed);
  assert.deepEqual(f.submissions,[]);
 }
});
