// The file format deliberately omits accounts, solver permissions, caches and run-time state.
export {};
type Row = Record<string, unknown>;
type Check = (v: unknown) => boolean;
const row = (v: unknown): v is Row => v !== null && typeof v === 'object' && !Array.isArray(v);
const bool: Check = v => typeof v === 'boolean';
const integer = (a: number, b: number): Check => v => typeof v === 'number' && Number.isSafeInteger(v) && v >= a && v <= b;
const one = (...allowed: string[]): Check => v => typeof v === 'string' && allowed.includes(v);
const list = (values: string[]): Check => v => Array.isArray(v) && v.length <= values.length && v.every(one(...values)) && new Set(v).size === v.length;
const flags = (words: string): Record<string, Check> => Object.fromEntries(words.split(' ').map(k => [k, bool]));
const common = {
    ...flags('enabled autoClaim autoDecide decideWhenManual decisionWeightsEnabled'),
    lootWeight: integer(-99,99), riskWeight: integer(-99,99),
};
const goals = ['default','fast','low-risk','economy','sprint'];
const merc = {
    ...common,
    ...flags('hasInsurance autoInsurance autoChooseUsolFirst autoChooseMerc ignoreEliteMerc getRidOfVeterans applyMercCostLimiter pauseBelowCredits smartBudgetEnabled'),
    checkIntervalMinutes: integer(5,1440), maxMercCost: integer(0,999999), minCredits: integer(0,999999999), goal: one(...goals,'market-highest','value'),
};
const drone = {
    ...common,
    ...flags('paused autoChooseLocation fullChargeOnly repairEnabled repairOnLowBattery pauseOnRepairFail'),
    lowBatteryThreshold: integer(1,99), repairDurabilityThreshold: integer(1,99), repairTarget: integer(2,100), goal: one(...goals),
};
const limits = {enabled: bool, unitCredits: integer(1,Number.MAX_SAFE_INTEGER), stackCredits: integer(1,Number.MAX_SAFE_INTEGER)};
const group = { autoSendMerc: merc, autoDrone: drone, expeditionRewardSalePriceLimits: limits };
const panels = ['market','expedition','inventory','loadout'];
const jobs = ['File Decryption','IP Injection','Data Download','Log Deletion','Log Download','Decrypt & Extract','File Elimination','Data Upload','IP Cleanup'];
const flat: Record<string, Check> = {
    ...flags('pageAutoReloadEnabled autoRunMarketJobsEnabled autoUpdateMarkets autoDailyHackEnabled autoCleanupFailedJobsEnabled autoSellForExpeditionRewards autoStashRenewEnabled autoJobServerRecoveryEnabled autoClaimOtherMailEnabled autoCleanupExpiredJobsEnabled highlightValuablesEnabled'),
    autoFinishAllJobTypes: list(jobs),
    expeditionRewardSaleTiers: list(['COMMON','RARE','SUPERRARE','EPIC']),
    relayPanelOrder: v => list(panels)(v) && Array.isArray(v) && v.length === panels.length,
    expeditionRewardKeepRules: v => Array.isArray(v) && v.length <= 20 && v.every(r => row(r) && Object.keys(r).length === 2 &&
        typeof r.name === 'string' && r.name.trim() && r.name.length <= 80 && !/[\p{Cc}\p{Cf}]/u.test(r.name) && integer(1,999999)(r.quantity)) &&
        new Set(v.map(r => r.name.trim().toLowerCase())).size === v.length,
};
const format = 'cor3-relay-preferences-v1';
const keys = Object.freeze([...Object.keys(flat), ...Object.keys(group)]);
function invalid(): never { throw Error('INVALID_PREFERENCES'); }
function pick(input: Row, schema: Record<string,Check>, strict: boolean): Row {
    const out: Row = {};
    for (const [key, value] of Object.entries(input)) {
        if (!Object.hasOwn(schema, key)) { if (strict) invalid(); continue; }
        if (!schema[key]?.(value)) { if (strict) invalid(); continue; }
        out[key] = value;
    }
    return out;
}
function select(input: unknown, strict: boolean): Row {
    if (!row(input)) invalid();
    if (strict && Object.keys(input).some(k => !keys.includes(k))) invalid();
    const out = pick(input, flat, false);
    if (strict && Object.keys(input).some(k => Object.hasOwn(flat,k) && !Object.hasOwn(out,k))) invalid();
    for (const [name, schema] of Object.entries(group)) {
        if (!Object.hasOwn(input,name)) continue;
        const raw = input[name];
        if (!row(raw)) { if (strict) invalid(); continue; }
        const record = pick(raw,schema,strict);
        if (name === 'expeditionRewardSalePriceLimits' && Object.keys(record).length !== 3) { if (strict) invalid(); continue; }
        if (Object.keys(record).length > 0) out[name] = record;
    }
    if (strict && !Object.keys(out).length) invalid();
    return out;
}
function merge(source: unknown, saved: Row) {
    const patch = select(source, true);
    for (const key of ['autoSendMerc','autoDrone']) {
        const current = saved[key], delta = patch[key];
        if (!row(delta)) continue;
        const next = { ...(row(current) ? current : {}), ...delta };
        if (key === 'autoDrone' && Number(next.repairTarget ?? 100) <= Number(next.repairDurabilityThreshold ?? 60)) invalid();
        if (key === 'autoSendMerc' && ((next.applyMercCostLimiter && !integer(1,999999)(next.maxMercCost)) ||
            (next.pauseBelowCredits && !integer(0,999999999)(next.minCredits)))) invalid();
        patch[key] = next;
    }
    return patch;
}
// Translate equivalent Salta fields only. A missing field always preserves the local value.
function compat(input: Row) {
    const out: Row = {};
    function map(target: Row, fields: Record<string,string>) {
        for (const [key, to] of Object.entries(fields)) if (Object.hasOwn(input,key) && input[key] !== null) target[to] = input[key];
    }
    map(out, {mailAutoClaimEnabled:'autoClaimOtherMailEnabled',saiFileHighlightEnabled:'highlightValuablesEnabled',dailyHackEnabled:'autoDailyHackEnabled',autoJobServerRecoveryEnabled:'autoJobServerRecoveryEnabled',
        autoStashRenewEnabled:'autoStashRenewEnabled',autoDismissFailedJobsEnabled:'autoCleanupFailedJobsEnabled',autoCompleteJobTypes:'autoFinishAllJobTypes'});
    const m: Row = {}, d: Row = {};
    map(m,{ autoExpeditionEnabled:'enabled',mercDecisionAutoEnabled:'decideWhenManual',mercInsuranceEnabled:'hasInsurance',
        mercAutoPayEnabled:'autoClaim',mercAutoSelectEnabled:'autoChooseMerc',mercMaxPriceEnabled:'applyMercCostLimiter',
        mercMaxPrice:'maxMercCost',mercMinCreditsEnabled:'pauseBelowCredits',mercMinCredits:'minCredits',autoExpeditionIntervalMinutes:'checkIntervalMinutes'});
    map(d,{ droneRepairEnabled:'repairEnabled',droneRepairThreshold:'repairDurabilityThreshold',droneRepairTarget:'repairTarget',
        droneDecisionAutoEnabled:'decideWhenManual' });
    if (typeof input.autoDroneEnabled === 'boolean') d.enabled = input.autoDroneEnabled && input.droneAutoSendEnabled !== false;
    for (const [prefix, target] of [['drone',d],['merc',m]] as const) {
        const policy = input[prefix+'DecisionPolicy'], mode = input[prefix+'DecisionMode'];
        if (policy !== undefined && !one('off','risk','loot','veterans')(policy)) invalid();
        if (mode !== undefined && !one('simple','score')(mode)) invalid();
        if (policy !== undefined) target.autoDecide = policy !== 'off' || mode === 'score';
        if (mode === 'score') {
            target.decisionWeightsEnabled = true;
            map(target,{[prefix+'DecisionScoreLoot']:'lootWeight',[prefix+'DecisionScoreRisk']:'riskWeight'});
        } else if (policy === 'risk' || policy === 'loot') {
            target.decisionWeightsEnabled = true;
            target.lootWeight = policy === 'risk' ? 0 : 1;
            target.riskWeight = policy === 'risk' ? -1 : 0;
        } else if (prefix === 'merc' && policy === 'veterans') {
            target.getRidOfVeterans = true;
            target.decisionWeightsEnabled = false;
        }
    }
    if (Object.keys(m).length) out.autoSendMerc = m;
    if (Object.keys(d).length) out.autoDrone = d;
    return out;
}
function parse(text: string) {
    if (text.length > 131072) invalid();
    const body: unknown = JSON.parse(text);
    if (!row(body) || !row(body.settings) || !Number.isSafeInteger(body.exportedAt) || Number(body.exportedAt) < 0 ||
        typeof body.version !== 'string' || Object.keys(body).some(k => !['format','settings','version','exportedAt'].includes(k))) invalid();
    if (body.format === 'cor3-helper-v2-settings') return select(compat(body.settings),true);
    if (body.format !== format) invalid();
    return select(body.settings,true);
}
function serialize(input: unknown, version: string) {
    const settings = select(input,false);
    if (!Object.keys(settings).length) invalid();
    return {format,version,exportedAt:Date.now(),settings};
}
function changes(next: Row, saved: Row) {
    merge(next,saved);
    const before = select(saved,false);
    const diff: Row = {};
    for (const [key,value] of Object.entries(next)) {
        if (row(value)) {
            const prior = before[key];
            const delta = Object.entries(value).filter(([k,v]) => !row(prior) || prior[k] !== v);
            if (delta.length) diff[key] = key === 'expeditionRewardSalePriceLimits' ? value : Object.fromEntries(delta);
        } else if (JSON.stringify(value) !== JSON.stringify(before[key])) diff[key] = value;
    }
    return diff;
}
Object.assign(globalThis, { Cor3PreferenceTransfer: Object.freeze({keys,serialize,parse,merge,changes}) });

// Merge duplicate definitions without exporting owned-item IDs, locations, quantities or signed URLs.
const field = (v: unknown, n: number) => typeof v === 'string' && v.trim() ? v.trim().slice(0,n) : null;
function picture(raw: unknown) {
    if (typeof raw !== 'string') return null;
    try {
        const url = new URL(raw);
        if (url.protocol !== 'https:' || url.username || url.password) return null;
        return url.origin + url.pathname;
    } catch { return null; }
}
function definitions(stash: unknown) {
    if (!row(stash) || !Array.isArray(stash.items)) invalid();
    const extra = row(stash.sortingTable) && Array.isArray(stash.sortingTable.items) ? stash.sortingTable.items : [];
    const index = new Map<string,Row>();
    const price = (value: unknown) => integer(0,Number.MAX_SAFE_INTEGER)(value) ? value : null;
    for (const v of [...stash.items,...extra]) {
        if (!row(v)) continue;
        const itemConfigId = field(v.itemConfigId,128), name = field(v.name,128) || field(v.shortName,128), tier = field(v.tier,40);
        if (!itemConfigId && !name) continue;
        const key = JSON.stringify(itemConfigId ? [itemConfigId] : [name,tier,v.canCraft === true]);
        const prior = index.get(key) || {};
        index.set(key, { itemConfigId, name: prior.name ?? name, tier: prior.tier ?? tier, imageUrl: prior.imageUrl ?? picture(v.imageUrl),
            sellPrice: prior.sellPrice ?? price(v.sellPrice), baseValue: prior.baseValue ?? price(v.baseValue),
            description: prior.description ?? field(v.description,2048) });
    }
    return [...index.values()].sort((a,b) => String(a.name ?? '').localeCompare(String(b.name ?? '')) ||
        String(a.itemConfigId ?? '').localeCompare(String(b.itemConfigId ?? '')));
}
Object.assign(globalThis, { Cor3OwnedDefinitions: definitions });
