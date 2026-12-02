import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = name => readFileSync(new URL('../extension/' + name, import.meta.url), 'utf8');
function fixture() {
    const injects = [], writes = [], reads = [];
    let listener, valid = true, allowed = true;
    const origin = 'https://fixture.invalid';
    const window = {addEventListener(_type, callback){listener=callback;}};
    const context = vm.createContext({
        window, location:{origin}, isContextValid:()=>true,
        cor3AutomationAllowed:()=>allowed,
        lifecycleScheduler:{capture:()=>1,valid:()=>valid,accepts:(_feature,data)=>valid&&data.lifecycleTicket==='current'},
        Cor3CenterStore:{
            get(key, respond){reads.push({key, respond});},
            set(value){writes.push(value);return Promise.resolve();},
        },
        injectDecryptSolver:()=>injects.push('decrypt'),
        injectSimpleDecryptSolver:()=>injects.push('simple'),
        injectIceWallSolver:()=>injects.push('ice'),
    });
    vm.runInContext(source('run-log.js'),context);
    const content = source('content.js');
    const start = content.indexOf('  function setupEngineRelay()');
    const end = content.indexOf('      if (event.data && event.data.type === "COR3_AUTOJOB_LOG")',start);
    assert.ok(start >= 0 && end > start);
    vm.runInContext(content.slice(start,end)+'}); } setupEngineRelay();',context);
    return {emit:(data, from=origin)=>listener({source:window,origin:from,data}),reads,writes,injects,
        revoke:()=>{valid=false;},pause:()=>{allowed=false;}};
}

test('MAIN hints never enable an explicitly disabled or unavailable preference', () => {
    const f=fixture();
    for(const name of ['DECRYPT','SIMPLE_DECRYPT','ICE_WALL']){
        f.emit({type:'COR3_AUTOJOB_ENABLE_'+name+'_SOLVER'});
        const read=f.reads.pop();
        read.respond({[read.key]:false});
        f.emit({type:'COR3_AUTOJOB_ENABLE_'+name+'_SOLVER'});
        f.reads.pop().respond({});
    }
    assert.deepEqual(f.writes,[]);
    assert.deepEqual(f.injects,[]);
});

test('solver hints need the current origin, scope and allowed confirmed preference', () => {
    const f=fixture(),data={type:'COR3_AUTOJOB_ENABLE_ICE_WALL_SOLVER'};
    f.emit(data,'https://unrelated.invalid');
    assert.equal(f.reads.length,0);
    f.emit(data);
    const enabled=f.reads.pop();
    enabled.respond({[enabled.key]:true});
    assert.deepEqual(f.injects,['ice']);
    f.emit(data);
    const stale=f.reads.pop();
    f.pause();
    stale.respond({[stale.key]:true});
    assert.deepEqual(f.injects,['ice']);
});

test('only current bounded, sanitized solver statuses reach local storage', () => {
    const f=fixture(),data={type:'COR3_ICE_WALL_STATUS',message:'token=fixture-secret ' + 'z'.repeat(2048),level:'unexpected'};
    f.emit({type:'COR3_DECRYPT_STATUS',code:{toString:null},lifecycleTicket:'current'});
    f.emit(data);
    f.emit({...data,lifecycleTicket:'current'},'https://unrelated.invalid');
    f.emit({...data,lifecycleTicket:'current',message:{incompatible:true}});
    assert.equal(f.writes.length,0);
    f.emit({...data,lifecycleTicket:'current'});
    const status=f.writes[0].iceWallSolverStatus;
    assert.equal(status.level,'info');
    assert.equal(status.message.length,240);
    assert.match(status.message,/\[REDACTED\]/);
    assert.doesNotMatch(status.message,/fixture-secret/);
});
