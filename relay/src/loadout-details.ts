import { object, optional, unknown } from 'zod/mini';

const itemSchema = object({ manufacturer: optional(unknown()), version: optional(unknown()), specs: optional(unknown()), abilities: optional(unknown()), consuming: optional(unknown()), itemVulnerability: optional(unknown()), image: optional(unknown()) });
const imageOrigins = new Set(['https://cor3.gg', 'https://os.cor3.gg', 'https://cdn.cor3.gg']);

export function imageUrl(value: unknown): string | null {
    if (typeof value !== 'string' || !value.trim() || value.length > 2048) return null;
    try {
        const origin = globalThis.location?.origin;
        const url = new URL(value, imageOrigins.has(origin) ? origin : 'https://cor3.gg');
        if (!imageOrigins.has(url.origin) || url.username || url.password ||
            !/\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(url.pathname)) return null;
        return url.origin + url.pathname;
    } catch {
        return null;
    }
}
const nonnegative = (value: unknown): number | null =>
    typeof value === 'number' && value >= 0 && value < 1e15 ? value : null;
const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const definitions = [
    ['cpuConsuming', '功耗', 'kW', 'cpu_consuming'],
    ['cpuCores', '核心数', '', 'cpu_cores'],
    ['cpuFrequency', '频率', 'GHz', 'cpu_frequency'],
    ['gpuConsuming', '功耗', 'kW', 'gpu_consuming'],
    ['gpuPower', '算力', 'PFLOPS', 'gpu_power'],
    ['gpuMemory', '显存', 'TB', 'gpu_memory'],
    ['ramFrequency', '频率', 'GHz', 'ram_frequency'],
    ['ramMemory', '内存', 'TB', 'ram_memory'],
    ['psuPower', '供电', 'kW', 'psu_power'],
    ['psuProtection', '防护', '%', 'psu_protection'],
] as const;
const systemKeys = new Set<string>(['cpuFrequency', 'cpuCores', 'gpuPower', 'gpuMemory', 'ramFrequency', 'ramMemory', 'psuPower']);
const systemDefinitions = definitions.filter(([key]) => systemKeys.has(key));
type Stat = { key: string; label: string; unit: string; value: number };
type Capability = { type: string; min: number | null; max: number | null };
type Demand = { key: string; label: string; unit: string; min: number | null; max: number | null; allocated: number | null };

function demandRange(value: unknown) {
    if (!Array.isArray(value) || (value.length !== 2 && value.length !== 3)) return null;
    const min = nonnegative(value[value.length - 2]);
    const max = nonnegative(value[value.length - 1]);
    if (min === null && max === null || min !== null && max !== null && min > max) return null;
    const allocated = value.length === 3 ? nonnegative(value[0]) : null;
    return { min, max, allocated };
}

/** Project server-reported totals. An absent reading stays unknown, including PSU usage. */
export function projectResources(value: unknown) {
    const resources = record(value);
    const supply = record(resources.supply);
    const demand = record(resources.demand);
    return systemDefinitions.flatMap(([key, label, unit, alias]) => {
        const capacity = nonnegative(supply[alias]) ?? nonnegative(supply[key]);
        const total = key === 'psuPower' ? nonnegative(demand.psu_total) : null;
        const used = total ?? nonnegative(demand[alias]) ?? nonnegative(demand[key]);
        return capacity === null && used === null ? [] : [{ key, label: key.slice(0, 3).toUpperCase() + ' ' + label, unit, capacity, used }];
    });
}

export function project(value: unknown, kind: 'hardware' | 'software') {
    const parsed = itemSchema.safeParse(value);
    const item = parsed.success ? parsed.data : {};
    const stats: Stat[] = [], functions: Capability[] = [], demands: Demand[] = [];
    if (kind === 'hardware') {
        const specs = record(item.specs);
        for (const [key, label, unit, alias] of definitions) {
            const amount = nonnegative(specs[key]) ?? nonnegative(specs[alias]);
            if (amount !== null) stats.push({ key, label, unit, value: amount });
        }
        const vulnerability = nonnegative(item.itemVulnerability);
        if (vulnerability !== null) stats.push({ key: 'vulnerability', label: '漏洞率', unit: '%', value: vulnerability });
    } else {
        const specs = Array.isArray(item.specs) ? item.specs : item.specs && typeof item.specs === 'object' ? [item.specs] : [];
        const abilities = specs.length === 0 && Array.isArray(item.abilities) ? item.abilities : specs;
        for (const entry of abilities.slice(0, 32)) {
            const spec = record(entry), power = Array.isArray(spec.power) ? spec.power : [];
            const type = typeof spec.type === 'string' ? spec.type.trim().slice(0, 40).toUpperCase().slice(0, 40) : '';
            if (type) functions.push({ type, min: nonnegative(power[0]) ?? nonnegative(spec.minPower), max: nonnegative(power[1]) ?? nonnegative(spec.maxPower) });
        }
        const consuming = record(item.consuming);
        for (const [key, label, unit, alias] of definitions) {
            const range = demandRange(consuming[key]) ?? demandRange(consuming[alias]);
            if (range) demands.push({ key, label: key.slice(0, 3).toUpperCase() + ' ' + label, unit, ...range });
        }
    }
    return { stats, functions, demands, image: imageUrl(item.image), manufacturer: typeof item.manufacturer === 'string' ? item.manufacturer.slice(0,100) : '', version: typeof item.version === 'string' ? item.version.slice(0,40) : '' };
}

const hardwareSlots = ['cpu', 'gpu', 'ram', 'psu'] as const;
const resourceTolerance = 1e-9;
const marketPreviewMaxAgeMs = 5 * 60 * 1000;
type MarketKind = (typeof hardwareSlots)[number] | 'software';
type MarketFitRow = {
    key: string; unit: string; available: number | null; min: number | null; max: number | null;
};

export function marketFitKind(value: unknown): MarketKind | null {
    const lot = record(value), details = record(lot.details);
    const category = (raw: unknown) => typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    const lotCategory = category(lot.category), itemCategory = category(details.category);
    if (lotCategory === 'access' || itemCategory === 'access') return null;
    const lotSlot = hardwareSlots.find(slot => slot === lotCategory);
    const itemSlot = hardwareSlots.find(slot => slot === itemCategory);
    if (lotSlot && itemSlot && lotSlot !== itemSlot) return null;
    const explicitSoftware = lotCategory === 'software' || itemCategory === 'software';
    const slot = itemSlot ?? lotSlot;
    if (slot) return explicitSoftware ? null : slot;
    return explicitSoftware || (Array.isArray(details.specs) && details.consuming) ? 'software' : null;
}

function marketRequirement(value: unknown) {
    if (!Array.isArray(value)) return null;
    const range = demandRange(value);
    if (!range || range.min === null || range.max === null) return null;
    if (value.length === 3 && (range.allocated === null || range.allocated > range.min)) return null;
    return range;
}

export function marketFit(value: unknown, snapshot: unknown, now: number) {
    const kind = marketFitKind(value);
    if (!kind) return null;
    const cache = record(snapshot), stamp = nonnegative(cache.loadoutUpdatedAt);
    const loadout = record(cache.loadoutData);
    if (!Object.keys(loadout).length || cache.loadoutError || stamp === null || stamp === 0 || !Number.isFinite(now) ||
        stamp > now + 1000 || now - stamp >= marketPreviewMaxAgeMs) return { state: 'needs-loadout', kind } as const;

    const item = record(record(value).details);
    const current = kind === 'software' ? null : record(record(loadout.equippedHardware)[kind]);
    const currentName = typeof current?.name === 'string' ? current.name.slice(0, 100) : '';
    const installed = kind === 'software' ? loadout.equippedSoftware : [current];
    if (typeof item.id === 'string' && item.id && Array.isArray(installed) && installed.some(entry => record(entry).id === item.id)) {
        return { state: 'installed', kind, observedAt: stamp } as const;
    }

    const resources = new Map(projectResources(loadout.resources).map(resource => [resource.key, resource]));
    const rows: MarketFitRow[] = [];
    if (kind === 'software') {
        const consuming = record(item.consuming);
        for (const [key, , unit, alias] of systemDefinitions) {
            if (!Object.hasOwn(consuming, key) && !Object.hasOwn(consuming, alias)) continue;
            const demand = marketRequirement(consuming[key]) ?? marketRequirement(consuming[alias]);
            const resource = resources.get(key);
            const available = resource?.capacity != null && resource.used != null ? resource.capacity - resource.used : null;
            rows.push({ key, unit, available, min: demand?.min ?? null, max: demand?.max ?? null });
        }
    } else {
        const stats = new Map(project(item, 'hardware').stats.map(stat => [stat.key, stat.value]));
        for (const [key, , unit] of systemDefinitions) {
            if (!key.startsWith(kind)) continue;
            const used = resources.get(key)?.used ?? null;
            rows.push({ key, unit, available: stats.get(key) ?? null, min: used, max: used });
        }
        if (kind === 'cpu' || kind === 'gpu') {
            const prop = kind === 'cpu' ? 'cpuConsuming' : 'gpuConsuming';
            const previous = project(current, 'hardware').stats.find(stat => stat.key === prop)?.value;
            const replacement = stats.get(prop), psu = resources.get('psuPower');
            const load = psu?.used != null && previous != null && replacement != null && psu.used + resourceTolerance >= previous
                ? Math.max(0, psu.used - previous) + replacement : null;
            rows.push({ key: 'psuPower', unit: 'kW', available: psu?.capacity ?? null, min: load, max: load });
        }
    }

    const belowMinimum = rows.some(row => row.available !== null && row.min !== null && row.available + resourceTolerance < row.min);
    const incomplete = !rows.length || rows.some(row => row.available === null || row.min === null || row.max === null);
    const belowPeak = rows.some(row => row.available !== null && row.max !== null && row.available + resourceTolerance < row.max);
    const state = belowMinimum ? 'short' : incomplete ? 'unknown' : belowPeak ? 'limited' : 'within';
    return { state, kind, currentName, rows, observedAt: stamp } as const;
}

const host = globalThis as typeof globalThis & { Cor3LoadoutDetails?: object };
host.Cor3LoadoutDetails = Object.freeze({ project, projectResources, imageUrl, marketFitKind, marketFit });
