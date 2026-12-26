import type { Blueprint } from './loadout-blueprints.ts';

export type Goal = Blueprint['goals'][number];
export type Kit = {profile: Blueprint; goal: Goal};
export type Purpose = 'hybrid' | 'sweep' | 'access' | 'files';
export type Target = {ability: Goal['ability']; target: string; kits: Kit[]};

// Keep the catalog's exact build/ability/target triple, even when two CPUs reach the same goal.
export function organizeKits(profiles: Blueprint[]) {
    const groups: Record<Purpose, Target[]> = {hybrid: [], sweep: [], access: [], files: []};
    function add(purpose: Purpose, profile: Blueprint, goal: Goal) {
        const group = groups[purpose];
        let entry = group.find(entry => entry.ability === goal.ability && entry.target === goal.target);
        if (!entry) {
            entry = {ability: goal.ability, target: goal.target, kits: []};
            group.push(entry);
        }
        const preferred = (purpose === 'files' && profile.id === 'classic');
        if (preferred) entry.kits.unshift({profile, goal});
        else entry.kits.push({profile, goal});
    }
    for (const profile of profiles) {
        for (const goal of profile.goals) {
            if (profile.id === 'hybrid') add('hybrid', profile, goal);
            const purpose = goal.ability === 'HACK' ? 'access' : goal.ability === 'DECRYPT' ? 'files' : 'sweep';
            add(purpose, profile, goal);
        }
    }
    // Start search with the dedicated search kit, not a secondary goal of the all-round kit.
    groups.sweep.sort((a,b) => Number(b.kits[0]?.profile.id === 'sweep') - Number(a.kits[0]?.profile.id === 'sweep'));
    return groups;
}
