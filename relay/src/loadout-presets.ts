const slots = ['cpu', 'gpu', 'ram', 'psu'] as const;
type Slot = (typeof slots)[number];
type Fields = Record<string, unknown>;
type Kit = { hardware: Record<Slot, string>; software: string[] };
type Item = { id: string; name?: unknown; specs?: unknown; fallbackSpecs?: unknown; consuming?: unknown };
type Step = { kind: 'hardware'; moduleId: string; name: string; slot: Slot; install: true }
    | { kind: 'software'; moduleId: string; name: string; install: boolean };
type Plan = { steps: Step[]; blocked?: string };
type Preset = { name: string; updatedAt: number; kit: Kit };
type Library = { presets: Preset[]; previous: Kit | null };
const limit = 12;
const maxSoftware = 50;

const record = (value: unknown): Fields | null => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Fields : null;
const id = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const item = (value: unknown): Item | null => {
    const row = record(value);
    return row && id(row.id) ? { id: row.id, name: row.name, specs: row.specs, consuming: row.consuming } : null;
};
const amount = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER ? value : null;

export function presetName(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const name = value.normalize('NFC').trim();
    return name.length > 0 && name.length <= 48 && !/[\p{Cc}\p{Cf}]/u.test(name) ? name : null;
}

function kit(value: unknown): Kit | null {
    const data = record(value), hardware = record(data?.hardware);
    if (!hardware || !Array.isArray(data?.software) || data.software.length > maxSoftware) return null;
    const cpu = hardware.cpu, gpu = hardware.gpu, ram = hardware.ram, psu = hardware.psu;
    const software = [...data.software];
    if (!software.every(id)) return null;
    if (!id(cpu) || !id(gpu) || !id(ram) || !id(psu) ||
        new Set([cpu, gpu, ram, psu]).size !== slots.length || new Set(software).size !== software.length) return null;
    return { hardware: { cpu, gpu, ram, psu }, software: software.sort() };
}

export function readLibrary(value: unknown): Library {
    const data = record(value);
    const presets: Preset[] = [];
    const seen = new Set<string>();
    if (Array.isArray(data?.presets)) for (const entry of data.presets.slice(0, limit)) {
        const row = record(entry), name = presetName(row?.name), updatedAt = amount(row?.updatedAt), stored = kit(row?.kit);
        if (!name || updatedAt === null || !stored || seen.has(name)) continue;
        seen.add(name);
        presets.push({ name, updatedAt, kit: stored });
    }
    return { presets, previous: kit(data?.previous) };
}

type Inventory = { hardware: Record<Slot, Map<string, Item>>; software: Map<string, Item>; ambiguousHardware: Set<string> };
function slotOf(value: unknown): Slot | undefined {
    const name = typeof value === 'string' ? value.toLowerCase() : '';
    return slots.find(slot => slot === name);
}

export function capture(value: unknown): Kit | null {
    const data = record(value), equipped = record(data?.equippedHardware);
    if (!equipped || !Array.isArray(data?.equippedSoftware) || data.equippedSoftware.length > maxSoftware) return null;
    const hardware: Fields = {};
    for (const [key, row] of Object.entries(equipped)) {
        const slot = slotOf(key);
        if (!slot) continue;
        const fields = record(row);
        if (!fields || !id(fields.id) ||
            (fields.category != null && slotOf(fields.category) !== slot) || Object.hasOwn(hardware, slot)) return null;
        hardware[slot] = fields.id;
    }
    return kit({ hardware, software: data.equippedSoftware.map(row => record(row)?.id) });
}

function inventory(data: Fields): Inventory {
    const hardware = { cpu: new Map<string, Item>(), gpu: new Map<string, Item>(), ram: new Map<string, Item>(), psu: new Map<string, Item>() };
    const categories = new Map<string, Slot>();
    const ambiguousHardware = new Set<string>();
    function track(slot: Slot, current: Item) {
        const previous = categories.get(current.id);
        if (previous && previous !== slot) ambiguousHardware.add(current.id);
        categories.set(current.id, slot);
        hardware[slot].set(current.id, current);
    }
    if (Array.isArray(data.ownedHardware)) for (const row of data.ownedHardware) {
        const current = item(row), fields = record(row), slot = slotOf(fields?.category ?? fields?.slot);
        if (current && slot && !hardware[slot].has(current.id)) track(slot, current);
    }
    for (const [key, row] of Object.entries(record(data.equippedHardware)!)) {
        const slot = slotOf(key), current = item(row);
        if (!slot || !current) continue;
        const known = hardware[slot].get(current.id);
        track(slot, { ...current, name: current.name ?? known?.name, fallbackSpecs: known?.specs });
    }
    const software = new Map<string, Item>();
    if (Array.isArray(data.ownedSoftware)) for (const row of data.ownedSoftware) {
        const current = item(row);
        if (current && !software.has(current.id)) software.set(current.id, current);
    }
    for (const row of data.equippedSoftware as unknown[]) {
        const current = item(row);
        if (!current) continue;
        const known = software.get(current.id);
        // Inventory describes the install requirement. The equipped entry can include live allocations.
        software.set(current.id, { ...current, name: current.name ?? known?.name, consuming: known?.consuming ?? current.consuming });
    }
    return { hardware, software, ambiguousHardware };
}

export function equal(left: Kit | null, right: Kit | null): boolean {
    return Boolean(left && right && slots.every(slot => left.hardware[slot] === right.hardware[slot]) &&
        left.software.length === right.software.length && left.software.every((id, index) => id === right.software[index]));
}

const resources = [
    ['cpu', 'cpu_frequency', 'cpuFrequency'],
    ['cpu', 'cpu_cores', 'cpuCores'],
    ['gpu', 'gpu_power', 'gpuPower'],
    ['gpu', 'gpu_memory', 'gpuMemory'],
    ['ram', 'ram_frequency', 'ramFrequency'],
    ['ram', 'ram_memory', 'ramMemory'],
] as const;
const tolerance = 1e-9;
const power = (item: Item | undefined, snake: string, camel: string) => {
    const specs = record(item?.specs), fallback = record(item?.fallbackSpecs);
    return amount(specs?.[camel] ?? specs?.[snake] ?? fallback?.[camel] ?? fallback?.[snake]);
};

function demandFor(data: Inventory, modules: string[]): number[] | null {
    const base = resources.map(() => 0), peak = resources.map(() => 0);
    for (const moduleId of modules) {
        const consuming = record(data.software.get(moduleId)?.consuming);
        if (!consuming) return null;
        for (const [index, [, snake, camel]] of resources.entries()) {
            const requirement = consuming[snake] ?? consuming[camel];
            if (requirement === undefined) continue;
            if (!Array.isArray(requirement) || ![2, 3].includes(requirement.length)) return null;
            const reserved = requirement.length === 3 ? amount(requirement[0]) : 0;
            const minimum = amount(requirement[requirement.length - 2]);
            const maximum = amount(requirement[requirement.length - 1]);
            if (reserved === null || minimum === null || maximum === null || reserved > minimum || minimum > maximum) return null;
            base[index] = base[index]! + reserved;
            peak[index] = Math.max(peak[index]!, minimum - reserved);
        }
    }
    return base.map((value, index) => value + peak[index]!);
}

function fits(data: Inventory, candidate: Kit, demand: number[]): 'fits' | 'insufficient' | 'unknown' {
    const cpu = power(data.hardware.cpu.get(candidate.hardware.cpu), 'cpu_consuming', 'cpuConsuming');
    const gpu = power(data.hardware.gpu.get(candidate.hardware.gpu), 'gpu_consuming', 'gpuConsuming');
    const psu = power(data.hardware.psu.get(candidate.hardware.psu), 'psu_power', 'psuPower');
    if (cpu === null || gpu === null || psu === null) return 'unknown';
    if (psu + tolerance < cpu + gpu) return 'insufficient';
    for (const [index, [slot, snake, camel]] of resources.entries()) {
        const required = demand[index]!;
        if (required === 0) continue;
        const supply = power(data.hardware[slot].get(candidate.hardware[slot]), snake, camel);
        if (supply === null) return 'unknown';
        if (supply + tolerance < required) return 'insufficient';
    }
    return 'fits';
}

export function afterStep(current: Kit, step: Step): Kit {
    if (step.kind === 'hardware') return { ...current, hardware: { ...current.hardware, [step.slot]: step.moduleId } };
    const software = step.install ? [...new Set([...current.software, step.moduleId])].sort() : current.software.filter(id => id !== step.moduleId);
    return { ...current, software };
}

export function verifiesStep(value: unknown, step: Step): boolean {
    const current = capture(value);
    if (!current) return false;
    if (step.kind === 'hardware') return current.hardware[step.slot] === step.moduleId;
    if (step.install) return current.software.includes(step.moduleId);
    const owned = record(value)?.ownedSoftware;
    return !current.software.includes(step.moduleId) && Array.isArray(owned) && owned.some(row => record(row)?.id === step.moduleId);
}

function label(row: Item): string {
    return typeof row.name === 'string' && row.name.trim() ? row.name.slice(0, 160) : row.id;
}

export function makePlan(value: unknown, target: Kit): Plan {
    const source = record(value), current = capture(source);
    if (!source || !current) return { steps: [], blocked: 'PAGE_PRESET_LOADOUT_INCOMPLETE' };
    if (equal(current, target)) return { steps: [] };
    const data = inventory(source);
    for (const slot of slots) {
        const moduleId = target.hardware[slot];
        const ambiguousReplacement = current.hardware[slot] !== moduleId && data.ambiguousHardware.has(moduleId);
        if (ambiguousReplacement || !data.hardware[slot].has(moduleId)) return { steps: [], blocked: 'PAGE_PRESET_ITEM_UNAVAILABLE' };
    }
    if (target.software.some(id => !data.software.has(id))) return { steps: [], blocked: 'PAGE_PRESET_ITEM_UNAVAILABLE' };
    const targetDemand = demandFor(data, target.software);
    const requirement = targetDemand ? fits(data, target, targetDemand) : 'unknown';
    if (requirement !== 'fits') return { steps: [], blocked: requirement === 'unknown' ? 'PAGE_PRESET_CAPACITY_UNKNOWN' : 'PAGE_PRESET_CAPACITY_INSUFFICIENT' };
    const softwareStep = (moduleId: string, install: boolean): Step => ({
        kind: 'software', moduleId, name: label(data.software.get(moduleId)!), install,
    });
    const targetSoftware = new Set(target.software), currentSoftware = new Set(current.software);
    const removals = current.software.filter(id => !targetSoftware.has(id)).map(id => softwareStep(id, false));
    const additions = target.software.filter(id => !currentSoftware.has(id)).map(id => softwareStep(id, true));
    const pending = slots.filter(slot => current.hardware[slot] !== target.hardware[slot]);
    if (!pending.length) return { steps: [...removals, ...additions] };
    const retained = { ...current, software: current.software.filter(id => targetSoftware.has(id)) };
    const retainedDemand = additions.length ? demandFor(data, retained.software) : targetDemand;
    if (!retainedDemand) return { steps: [], blocked: 'PAGE_PRESET_CAPACITY_UNKNOWN' };
    // A PSU change and a power-hungry CPU may need different orderings depending on direction.
    // Hardware search uses the same requirements until all hardware changes are complete.
    function arrange(current: Kit, remaining: readonly Slot[], demand: number[]): Step[] | null {
        if (!remaining.length) return [];
        for (const slot of remaining) {
            const moduleId = target.hardware[slot];
            const step = { kind: 'hardware', slot, moduleId, name: label(data.hardware[slot].get(moduleId)!), install: true } as const;
            const next = afterStep(current, step);
            if (fits(data, next, demand) !== 'fits') continue;
            const suffix = arrange(next, remaining.filter(other => other !== slot), demand);
            if (suffix) return [step, ...suffix];
        }
        return null;
    }
    const changes = arrange(retained, pending, retainedDemand);
    return changes ? { steps: [...removals, ...changes, ...additions] } : { steps: [], blocked: 'PAGE_PRESET_INTERMEDIATE' };
}

const suggestionAbilities = ['HACK', 'SEARCH', 'DECRYPT'] as const;
type SuggestionAbility = (typeof suggestionAbilities)[number];
type Role = { ability: SuggestionAbility; target: string };
type SuggestionEngine = {
    abilityList: (software: Fields) => unknown[];
    plan: (loadout: Fields, candidates: { sw: Fields; spec: Fields }[], ability: SuggestionAbility, target: string, requiredPower: number) => unknown;
};
const suggestionRowLimit = 240;
const suggestionWorkLimit = 4096;
const suggestionRoleLimit = 80;
const validAbility = (value: unknown): value is SuggestionAbility =>
    suggestionAbilities.some((ability) => value === ability);
const roleTarget = (value: unknown): value is string =>
    typeof value === 'string' && value.length > 0 && value.length <= 100 && value.trim() === value &&
    !/[\p{Cc}\p{Cf}]/u.test(value);

function suggestionSoftware(data: Fields) {
    const owned = data.ownedSoftware;
    const equipped = data.equippedSoftware;
    if (!Array.isArray(owned) || !Array.isArray(equipped) || owned.length + equipped.length > suggestionRowLimit) return null;
    const byId = new Map<string, Fields>();
    for (const value of [...owned, ...equipped]) {
        const row = record(value);
        if (!row || !id(row.id)) continue;
        const base = byId.get(row.id);
        const software = { ...base, ...row, consuming: base?.consuming ?? row.consuming } as Fields;
        byId.set(row.id, software);
    }
    return [...byId.values()].filter((software) => {
        const specs = Array.isArray(software.abilities) ? software.abilities : software.specs;
        return !Array.isArray(specs) || specs.length <= 32;
    });
}

function roleTargets(spec: Fields): { ability: SuggestionAbility; targets: unknown[] } | null {
    const { type } = spec;
    const min = amount(spec.minPower), max = amount(spec.maxPower);
    if (!validAbility(type) || min === null || max === null || min > max || max <= 0) return null;
    const field = type === 'DECRYPT' ? spec.fileTypes : spec.serverTypes;
    return Array.isArray(field) && field.length <= 64 ? { ability: type, targets: field } : null;
}

export function suggestionRoles(value: unknown, optimizer?: SuggestionEngine): Role[] {
    const data = record(value), roles = new Map<string, Role>();
    if (!data || !optimizer) return [];
    for (const software of suggestionSoftware(data) ?? []) {
        for (const value of optimizer.abilityList(software)) {
            const spec = record(value);
            const role = spec && roleTargets(spec);
            if (!role) continue;
            for (const target of role.targets) {
                if (!roleTarget(target)) continue;
                const key = JSON.stringify([role.ability, target]);
                if (!roles.has(key)) roles.set(key, { ability: role.ability, target });
                if (roles.size >= suggestionRoleLimit) return [...roles.values()];
            }
        }
    }
    return [...roles.values()];
}

export function suggestOwnedLoadout(value: unknown, role: unknown, optimizer?: SuggestionEngine) {
    const data = record(value), choice = record(role);
    const blocked = (code: string) => ({ blocked: code, steps: [] as Step[] });
    if (!data || !optimizer || !choice || !validAbility(choice.ability) || !roleTarget(choice.target))
        return blocked('PAGE_PRESET_SUGGEST_UNAVAILABLE');
    const current = capture(data), software = suggestionSoftware(data);
    if (!current || !Array.isArray(data.ownedHardware) || data.ownedHardware.length > suggestionRowLimit || !software)
        return blocked('PAGE_PRESET_SUGGEST_UNAVAILABLE');
    const { ability, target } = choice;
    const stock = inventory(data);
    const candidates = software.flatMap((sw) => {
        if (!id(sw.id) || !demandFor(stock, [sw.id])) return [];
        const consuming = record(stock.software.get(sw.id)?.consuming);
        const spec = optimizer.abilityList(sw).flatMap((entry) => {
            const fields = record(entry);
            const role = fields && roleTargets(fields);
            if (!fields || !role || role.ability !== ability || !role.targets.includes(target)) return [];
            return [{ type: ability, minPower: fields.minPower, maxPower: fields.maxPower,
                [ability === 'DECRYPT' ? 'fileTypes' : 'serverTypes']: [target] }];
        });
        // Pass only the matching ability metadata to the existing engine.
        const requirements = Object.fromEntries(resources.map(([, snake, camel]) => [snake, consuming?.[snake] ?? consuming?.[camel]]));
        return spec.length ? [{ sw: { id: sw.id, name: sw.name, consuming: requirements, abilities: spec }, spec: spec[0]! }] : [];
    });
    if (!candidates.length) return blocked('PAGE_PRESET_SUGGEST_UNAVAILABLE');

    const draws = {
        cpu: ['cpu_consuming', 'cpuConsuming'], gpu: ['gpu_consuming', 'gpuConsuming'],
        ram: null, psu: ['psu_power', 'psuPower'],
    } as const;
    const hardware = slots.flatMap((slot) => [...stock.hardware[slot].values()].flatMap((entry) => {
        if (stock.ambiguousHardware.has(entry.id)) return [];
        const dimensions = resources.filter(([kind]) => kind === slot).map(([, ...fields]) => fields);
        const required = draws[slot] ? [...dimensions, draws[slot]] : dimensions;
        const specs = Object.fromEntries(required.map(([snake, camel]) => [camel, power(entry, snake, camel)]));
        if (Object.values(specs).some((number) => number === null)) return [];
        const protection = slot === 'psu' ? power(entry, 'psu_protection', 'psuProtection') : null;
        return [{ id: entry.id, slot, name: entry.name, specs: { ...specs, ...(protection === null ? {} : { psuProtection: protection }) } }];
    }));
    const abilityCount = candidates.reduce((count, { sw }) => count + sw.abilities.length, 0);
    const work = slots.reduce((n, slot) => n * hardware.filter((row) => row.slot === slot).length, abilityCount);
    if (!work) return blocked('PAGE_PRESET_CAPACITY_UNKNOWN');
    if (work > suggestionWorkLimit) return blocked('PAGE_PRESET_SUGGEST_LIMIT');
    const planned = record(optimizer.plan({
        ownedHardware: hardware,
        equippedHardware: Object.fromEntries(hardware.filter((row) => current.hardware[row.slot] === row.id).map((row) => [row.slot, row])),
        ownedSoftware: candidates.map(({ sw }) => sw),
        equippedSoftware: current.software.map((id) => candidates.find(({ sw }) => sw.id === id)?.sw ?? { id }),
    }, candidates, ability, target, 1));
    const chosen = record(planned?.hardware), softwareId = planned?.softwareId, powerValue = amount(planned?.power);
    if (!chosen || !id(softwareId) || !stock.software.has(softwareId) || powerValue === null || powerValue <= 0)
        return blocked('PAGE_PRESET_SUGGEST_UNAVAILABLE');
    const next = kit({
        hardware: Object.fromEntries(slots.map((slot) => [slot, record(chosen[slot])?.id])),
        software: [softwareId],
    });
    if (!next) return blocked('PAGE_PRESET_SUGGEST_UNAVAILABLE');
    const changes = makePlan(data, next);
    if (changes.blocked) return changes;
    return { ...changes, softwareName: label(stock.software.get(softwareId)!), power: powerValue, role: { ability, target } };
}

const host = globalThis as typeof globalThis & { Cor3LoadoutPresets?: object };
host.Cor3LoadoutPresets = Object.freeze({ presetName, readLibrary, capture, equal, makePlan, afterStep, verifiesStep, suggestionRoles, suggestOwnedLoadout, limit });
