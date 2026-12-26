import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blueprints,matchBuild} from './loadout-blueprints.ts';
import {organizeKits} from './loadout-choices.ts';

test('every original kit and target is still reachable by task, including secondary uses',()=>{
    const groups=organizeKits(blueprints);
    for(const profile of blueprints)for(const goal of profile.goals){
        const category=goal.ability==='HACK'?groups.access:goal.ability==='DECRYPT'?groups.files:groups.sweep;
        const entries=category.filter(entry=>entry.target===goal.target&&entry.ability===goal.ability);
        assert.equal(entries.length,1);
        assert.equal(entries[0]!.kits.filter(k=>k.profile===profile&&k.goal===goal).length,1);
        assert.ok(matchBuild(profile.id,goal.ability,goal.target));
    }
    assert.equal(groups.sweep[0]!.target,'CEDRT public');
    assert.equal(groups.sweep[0]!.kits[0]!.profile.id,'sweep');
    assert.equal(groups.hybrid.length,blueprints.find(p=>p.id==='hybrid')!.goals.length);
    assert.ok(groups.hybrid.every(t=>t.kits.every(k=>k.profile.id==='hybrid')));
});

test('six file extensions select the right software and keep both equal-power CPU choices',()=>{
    const files=organizeKits(blueprints).files;
    const expected=new Map([
        ['.12vvsh','Lyapun AA8'],['.xvct','Lyapun AA8'],['.jjqv','5CRYPt0L 0J'],
        ['.eb52x','5CRYPt0L 09'],['.ab52p','5CRYPt0L 09'],['.eb54x','5CRYPt0L 09'],
    ]);
    assert.deepEqual(new Set(files.map(entry=>entry.target)),new Set(expected.keys()));
    for(const entry of files){
        assert.ok(entry.kits.every(k=>k.goal.software===expected.get(entry.target)));
        if(expected.get(entry.target)!=='5CRYPt0L 09'){assert.equal(entry.kits.length,1);continue;}
        assert.deepEqual(entry.kits.map(k=>k.profile.parts.cpu),['Hex Lattice 14+','I-Partner C16-10']);
        assert.deepEqual(entry.kits.map(k=>k.goal.peak),[38,38]);
    }
});
