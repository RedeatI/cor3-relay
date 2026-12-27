import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import{readFileSync}from'node:fs';
const src=readFileSync(new URL('../extension/ice-wall-solver.js',import.meta.url),'utf8');
const selection=src.slice(src.indexOf('\tfunction findCandidates('),src.indexOf('\t// --- Click Simulation'));
test('a single partly revealed candidate cannot exclude an entirely unrevealed position',()=>{
 const c={};vm.runInNewContext(selection,c);const map=new Map();
 const add=(col,fp,orient='up')=>map.set(col+',0,'+orient,{col,row:0,orientation:orient,fingerprint:fp});
 const pattern={anchorFingerprint:'A',offsets:[{dc:1,dr:0,orient:'down',fingerprint:'B'},{dc:2,dr:0,orient:'up',fingerprint:'C'}]};
 add(0,'A');add(1,'B','down');add(2,null);add(10,null);add(11,null,'down');add(12,null);
 assert.equal(c.findCandidates(map,pattern,new Set()).length,1);
 assert.equal(c.confidentCandidate(map,pattern,new Set()),null);
 add(10,'wrong');assert.equal(c.confidentCandidate(map,pattern,new Set()).col,0);
 add(10,null);add(2,'C');assert.equal(c.confidentCandidate(map,pattern,new Set()).col,0);
});

function puzzle({duplicate=false,full=false,mounted=true}={}) {
 const selectors = {
  counter: '[data-sentry-element="SidebarCounterStyled"]',
  clock: '[data-sentry-element="TimerBoxesStyled"]',
  preview: '[data-component-name="TargetPreview"]',
  board: '[data-component-name="WallBoard"]'
 };
 let now = 0, serial = 0, active = true, overlapping = false;
 const timers = new Map(), clicks = [], statuses = [];
 const observers = new Set();
 const counter = { textContent: '0/3' };
 let clock = null;
 const app = { innerText:"",get isConnected(){return mounted;},getClientRects:()=>active&&mounted?[{}]:[],
  getAttribute:key=>key==='data-component-name'?'IceWallBreakApplication':null,querySelector(selector) {
  return ({[selectors.counter]:counter,[selectors.clock]:clock,[selectors.preview]:preview,[selectors.board]:board})[selector] ?? null;
 }};
 function region(signature, offset, owner) {
  const shapes = [0,1,2].map((shape,index) => {
   const transform = 'translate(' + ((offset + index) * 31.5) + ', ' + (index === 1 ? 54 : 0) + ')';
   const value = duplicate && index !== 1 ? signature : signature + shape;
   const curve = signature === null ? [] : [{
    tagName: 'path', getAttribute: name => name === 'd' ? 'M ' + value + ' 0' : null
   }];
   return {
    children:curve, isConnected:true,
    getAttribute:name => name === 'transform' ? transform : null,
    querySelector:() => null,
    dispatchEvent:() => clicks.push({ signature, owner, completed:counter.textContent, at:now })
   };
  });
  return { querySelectorAll:() => shapes, getAttribute:() => null };
 }
 let preview = region(10,0,'preview'), board = region(10,10,'first');
 if (duplicate) {
  const first = board.querySelectorAll();
  const second = region(10,20,'second').querySelectorAll();
  board = {querySelectorAll:() => [...first,...second]};
 }
 const schedule = (callback, delay, repeat = 0) => {
  const id = ++serial;
  timers.set(id,{callback, at:now + delay, repeat});
  return id;
 };
 const handlers=new Set();
 let enabled=true;
 const window = { __iceWallGameEnded:false,
  __cor3SolverLifecycle:{begin:()=>({valid:()=>enabled,finish:()=>{},sleep:ms=>new Promise(resolve=>schedule(resolve,ms))})},
  addEventListener:(type,fn)=>{if(type==='message')handlers.add(fn);},
  removeEventListener:(type,fn)=>{if(type==='message')handlers.delete(fn);},
  postMessage:msg=>statuses.push(msg)
 };
 const ctx = {
  window, masterAllowed:()=>true, findIceWallApp:()=>active ? app : null,
  Date:{now:()=>now}, MouseEvent:class {},
  MutationObserver:class {
   constructor(callback){ this.callback=callback; }
   observe(node){ this.node=node;observers.add(this); }
   disconnect(){ observers.delete(this); }
  },
  document:{documentElement:{},querySelectorAll:()=>mounted?(overlapping?[{...app},app]:[app]):[],addEventListener(){},removeEventListener(){}},
  location:{origin:'https://example.test'},console:{log(){}},getComputedStyle:()=>({visibility:'visible'}),
  setTimeout:schedule, setInterval:(callback, delay) => schedule(callback,delay,delay),
  clearTimeout:id=>timers.delete(id), clearInterval:id=>timers.delete(id),
  sleep:delay=>new Promise(resolve=>schedule(resolve,delay)),
  postStatus:(message,level,state)=>statuses.push({message,level,state})
 };
 const geometry = src.slice(src.indexOf('const COL_STEP'),src.indexOf('// Post a status'));
 const scope = src.slice(src.indexOf('	// --- Glyph Fingerprinting'),src.indexOf('	// --- Watcher & External API'));
 if(!full)vm.runInNewContext(geometry+scope,ctx);

 async function advance(ms) {
  const end = now + ms;
  await new Promise(setImmediate);
  for (;;) {
   const due = [...timers].filter(([,timer]) => timer.at <= end).sort((a,b) => a[1].at - b[1].at)[0];
   if (!due) break;
   const [id,timer] = due;
   now = timer.at;
   if (timer.repeat) timer.at += timer.repeat;
   else timers.delete(id);
   timer.callback();
   await new Promise(setImmediate);
  }
  now = end;
 }
 return {
  app, ctx, clicks, statuses, timers, advance, observers,
  async render() {
   for (const observer of [...observers]) if (observer.node===app||full) observer.callback([{type:'childList',addedNodes:[app],removedNodes:[]}]);
   await new Promise(setImmediate);
  },
  start:()=>full?vm.runInNewContext(src,ctx):ctx.runIceWallSolver(),
  mount:value=>{mounted=value;}, visible:value=>{active=value;},disable:()=>{enabled=false;},
  overlap:value=>{overlapping=value;},
  announce:(type='COR3_ICE_WALL_MINIGAME_START')=>{for(const receive of [...handlers])receive({source:window,origin:ctx.location.origin,data:{type}});},
  setCount:(completed,total=3)=>{counter.textContent=completed+'/'+total},
  setClock:textContent=>{clock={textContent}},
  setTarget:signature=>{preview=region(signature,0,'preview')},
  setBoard:(signature,owner)=>{board=signature === undefined ? null : region(signature,10,owner)},
  paintBoard:(signature,owner,retainOldGlyphs=false)=>{
   const oldSide=retainOldGlyphs?board.querySelectorAll():region(40,10,'replacement').querySelectorAll();
   const newSide=region(signature,20,owner).querySelectorAll();
   board.querySelectorAll=()=>[...oldSide,...newSide];
  },
  stop:()=>{active=false;mounted=false;}
 };
}

test('an advanced counter cannot reuse the old preview while the board is being replaced', async()=>{
 const f=puzzle(), run=f.start();
 await f.advance(100);
 assert.deepEqual(f.clicks.map(x=>x.owner),['first']);

 f.setCount(1);
 await f.advance(300); // Counter advanced but both old SVGs are still visible.
 assert.equal(f.clicks.length,1);
 f.setBoard(undefined);
 await f.advance(300); // The board may briefly disappear.
 f.setTarget(30);
 f.setBoard(40,'revealing');
 await f.advance(300); // Zero possible positions while the board is being initialized.
 assert.equal(f.clicks.length,1);

 f.setBoard(30,'second');
 await f.advance(300);
 assert.deepEqual(f.clicks.map(x=>x.owner),['first','second']);
 f.setCount(2);
 f.setTarget(50);
 f.setBoard(50,'third');
 await f.advance(300);
 f.setCount(3);
 await f.advance(200);
 await run;
 assert.deepEqual(f.clicks.map(x=>x.completed),['0/3','1/3','2/3']);
 assert.equal(f.statuses.at(-1).state,'complete');
 assert.equal(f.timers.size,0);
});

test('a late counter acknowledgement does not cause a retry', async()=>{
 const f=puzzle(),run=f.start();
 await f.advance(7200);
 assert.equal(f.clicks.length,1);
 f.setCount(1);
 f.setTarget(30);
 f.setBoard(30,'second');
 await f.advance(300);
 assert.deepEqual(f.clicks.map(x=>x.owner),['first','second']);
 f.stop();
 await f.advance(250);
 await run;
});

test('no counter acknowledgement stops the puzzle without a second click', async()=>{
 const f=puzzle(),run=f.start();
 await f.advance(16000);
 await run;
 assert.equal(f.clicks.length,1);
 assert.equal(f.statuses.at(-1).message,'Round did not advance; stopping this attempt');
});

test('a round can finish revealing after the former 45-second deadline', async()=>{
 const f=puzzle();
 f.setBoard(null,'hidden');
 f.setClock('0M00S');
 const run=f.start();
 await f.advance(500);
 assert.equal(f.clicks.length,0);
 f.setClock('1M25S');
 await f.advance(50000);
 assert.equal(f.clicks.length,0);
 assert.equal(f.statuses.some(entry=>entry.level==='error'),false);
 f.setClock('0M35S');
 f.setBoard(10,'late reveal');
 await f.render();
 assert.deepEqual(f.clicks.map(click=>click.owner),['late reveal']);
 f.setCount(3);
 await f.render();
 await run;
 assert.equal(f.statuses.at(-1).state,'complete');
});

test('a visible timer expiring prevents another click even if a match appears simultaneously', async()=>{
 const f=puzzle();
 f.setBoard(null,'hidden');
 f.setClock('0M03S');
 const run=f.start();
 await f.advance(1000);
 f.setClock('0M00S');
 f.setBoard(10,'expired');
 await f.render();
 await run;
 assert.equal(f.clicks.length,0);
 assert.equal(f.statuses.at(-1).message,'No reliable glyph match before the deadline');
 assert.equal(f.timers.size,0);
});

test('an acknowledgement can arrive after the no-clock fallback while the game still has time', async()=>{
 const f=puzzle();
 f.setClock('1M45S');
 const run=f.start();
 await f.advance(21000);
 assert.equal(f.clicks.length,1);
 f.setCount(1);
 f.setTarget(30);
 f.setBoard(30,'second');
 await f.render();
 assert.deepEqual(f.clicks.map(click=>click.owner),['first','second']);
 f.stop();
 await f.advance(200);
 await run;
 assert.equal(f.timers.size,0);
});

test('an ending event by itself never marks a round complete', async()=>{
 const f=puzzle(),run=f.start();
 await f.advance(100);
 f.ctx.window.__iceWallGameEnded=true;
 await f.advance(300);
 await run;
 assert.equal(f.clicks.length,1);
 assert.equal(f.statuses.some(x=>x.state==='complete'),false);
});

test('an explicit final count still confirms completion if the ending event arrives together', async()=>{
 const f=puzzle();
 f.setCount(2);
 const run=f.start();
 await f.advance(100);
 f.setCount(3);
 f.ctx.window.__iceWallGameEnded=true;
 await f.advance(200);
 await run;
 assert.equal(f.statuses.at(-1).state,'complete');
});

test('the next round may deal the same shapes after replacing the preview and board', async()=>{
 const f=puzzle(),run=f.start();
 await f.advance(100);
 f.setCount(1);
 f.setTarget(10);
 f.setBoard(10,'redealt');
 await f.advance(250);
 assert.deepEqual(f.clicks.map(x=>x.owner),['first','redealt']);
 f.stop();
 await f.advance(150);
 await run;
});

test('a repeated target can use recycled SVGs after the board is actually redealt', async()=>{
 const f=puzzle(),run=f.start();
 await f.advance(100);
 f.setCount(1);
 f.paintBoard(10,'more reveals',true);
 await f.render();
 assert.deepEqual(f.clicks.map(click=>click.owner),['first']);
 f.paintBoard(10,'new board');
 await f.render();
 assert.deepEqual(f.clicks.map(click=>click.owner),['first','new board']);
 f.stop();
 await f.advance(200);
 await run;
});

test('two fully matching groups no longer stop the first round at zero', async()=>{
 const f=puzzle({duplicate:true});
 const run=f.start();
 await f.advance(100);
 assert.deepEqual(f.clicks.map(click=>click.owner),['first']);
 f.setCount(3);
 await f.advance(250);
 await run;
 assert.equal(f.statuses.at(-1).state,'complete');
});

test('an explicit new mismatch permits one different complete match', async()=>{
 const f=puzzle({duplicate:true});
 const run=f.start();
 await f.advance(100);
 assert.deepEqual(f.clicks.map(click=>click.owner),['first']);
 f.app.innerText='EVENT LOG\n13:25 New glyph revealed\n13:26 Glyph mismatch!';
 await f.advance(200);
 assert.deepEqual(f.clicks.map(click=>click.owner),['first','second']);
 f.app.innerText+='\n13:26 Glyph mismatch!';
 await f.advance(200);
 await run;
 assert.equal(f.clicks.length,2);
 assert.equal(f.statuses.at(-1).message,'The game rejected the matching glyph');
});

test('an existing mismatch and an unconfirmed click do not trigger an alternate match', async()=>{
 const f=puzzle({duplicate:true});
 f.app.innerText='EVENT LOG\n13:24 Glyph mismatch!';
 const run=f.start();
 await f.advance(16000);
 await run;
 assert.deepEqual(f.clicks.map(click=>click.owner),['first']);
 assert.equal(f.statuses.at(-1).message,'Round did not advance; stopping this attempt');
});

test('a background tab can finish from reveals and counter changes before a single timer runs', async()=>{
 const f=puzzle();
 f.setBoard(undefined);
 const run=f.start();
 await f.render();
 for (let i=0;i<3;i++) {
  f.setTarget(10+i*10);
  f.setBoard(10+i*10,'round-'+i);
  await f.render();
  await f.render();
  assert.deepEqual(f.clicks.map(click=>click.owner),Array.from({length:i+1},(_,j)=>'round-'+j));
  f.setCount(i+1);
  await f.render();
 }
 assert.equal(f.statuses.at(-1).state,'complete');
 await run;
 assert.equal(f.observers.size,0);
 assert.equal(f.timers.size,0);
});

test('a completed window can start again on a fresh deal even if the end notice was lost or the SVG was reused',async()=>{
 for(const ended of [true,false])for(const reused of [true,false]){
  const f=puzzle({full:true});f.start();await f.render();
  f.setCount(3);await f.render();assert.equal(f.statuses.at(-1).state,'complete');
  if(ended)f.announce('COR3_ICE_WALL_GAME_ENDED');
  f.announce();await f.render();
  f.setCount(0);await f.render();
  assert.equal(f.clicks.length,1);
  f.setTarget(20);
  if(reused)f.paintBoard(20,'fresh');else f.setBoard(20,'fresh');
  await f.render();assert.deepEqual(f.clicks.map(x=>x.owner),['first','fresh']);
  f.disable();f.announce('COR3_STOP_ICE_WALL_SOLVER');await new Promise(setImmediate);
  assert.equal(f.timers.size,0);assert.equal(f.observers.size,0);
 }
});
test('overlapping visible windows hold a pending move without repeating it after the second window closes',async()=>{
 const f=puzzle({full:true});f.start();await f.render();
 f.overlap(true);await f.render();await f.advance(300);
 f.overlap(false);await f.render();await f.advance(300);
 assert.equal(f.clicks.length,1);
 f.setCount(1);f.setTarget(20);f.setBoard(20,'second');await f.render();
 assert.deepEqual(f.clicks.map(x=>x.owner),['first','second']);
 f.disable();f.announce('COR3_STOP_ICE_WALL_SOLVER');await new Promise(setImmediate);
 assert.equal(f.timers.size,0);assert.equal(f.observers.size,0);
});
test('a late board still starts after 46 seconds in the same loading view',async()=>{
 const f=puzzle();f.setBoard(undefined);const run=f.start();
 await f.advance(46000);f.setClock('1M00S');f.setBoard(10,'late');await f.render();
 assert.deepEqual(f.clicks.map(c=>c.owner),['late']);
 f.setCount(3);await f.render();await run;assert.equal(f.statuses.at(-1).state,'complete');
});
test('the same visible clock governs feedback and the next target even on a simultaneous zero',async()=>{
 const f=puzzle();f.setClock('0M01S');const run=f.start();await f.advance(900);
 f.setClock('0M00S');f.setCount(1);f.setTarget(20);f.setBoard(20,'expired');await f.render();
 assert.equal(f.clicks.length,1);await run;assert.equal(f.observers.size,0);
});
test('a new preview does not authorize a coincidental match on the old board',async()=>{
 const f=puzzle();f.paintBoard(20,'old',true);const run=f.start();await f.render();
 f.setCount(1);f.setTarget(20);await f.render();assert.equal(f.clicks.length,1);
 f.setBoard(20,'next');await f.render();assert.deepEqual(f.clicks.map(c=>c.owner),['first','next']);
 f.setCount(3);await f.render();await run;
});
test('document mutations wake hidden ICE and neither a late start nor a visibility gap resubmits',async()=>{
 const f=puzzle({full:true,mounted:false});f.setClock('1M00S');f.start();
 f.announce();f.mount(true);await f.render();await f.render();
 assert.equal(f.clicks.length,1);
 f.announce();await f.advance(500);f.visible(false);await f.advance(500);f.visible(true);await f.advance(500);
 assert.equal(f.clicks.length,1);
 f.setCount(1);f.setTarget(20);f.setBoard(20,'second');await f.render();
 assert.deepEqual(f.clicks.map(c=>c.owner),['first','second']);
 f.disable();await f.advance(2000);assert.equal(f.observers.size,0);assert.equal(f.timers.size,0);
});
