// Seven Shanghai calendar days. Only fixed counters cross the worker/UI boundary.
export {};

const DAY = 86_400_000;
const OFFSET = 8 * 3_600_000;
const MAX_COUNT = 999_999;
const counters = [
    'done', 'failed', 'skipped', 'cooldown', 'power', 'unconfirmed',
    'submitted', 'feedback', 'repositioned', 'navigation', 'noReply', 'puzzleErrors',
    'iceComplete', 'iceErrors', 'heartbeat', 'watchdog',
] as const;
type Counter = (typeof counters)[number];
type Counts = Partial<Record<Counter, number>>;
type Summary = { day: number; lastAt: number; counts: Counts };
type ObjectRow = Readonly<Record<string, unknown>>;
const row = (v: unknown): v is ObjectRow => !!v && typeof v === 'object' && !Array.isArray(v);
const midnight = (at: number) => Math.floor((at + OFFSET) / DAY) * DAY - OFFSET;
const terminal: Readonly<Record<string, Counter>> = {
    TERMINAL_GUESS_SUBMITTED: 'submitted',
    TERMINAL_FEEDBACK_RECEIVED: 'feedback',
    TERMINAL_MATCHED: 'feedback',
    TERMINAL_NAVIGATION_RECOVERED: 'repositioned',
    TERMINAL_NAVIGATION_UNCONFIRMED: 'navigation',
    TERMINAL_RESPONSE_UNCONFIRMED: 'noReply',
    TERMINAL_FIELDS_CHANGED: 'puzzleErrors',
    TERMINAL_FIELDS_UNSUPPORTED: 'puzzleErrors',
    TERMINAL_FEEDBACK_INCONSISTENT: 'puzzleErrors',
    TERMINAL_FAILED: 'puzzleErrors',
};
function event(key: string, value: unknown): Counter | 'initialize' | null {
    if (!row(value)) return null;
    if (key === 'decryptSolverStatus' && typeof value.code === 'string' && Object.hasOwn(terminal, value.code)) {
        return terminal[value.code] ?? null;
    }
    if (key === 'iceWallSolverStatus') {
        if (value.code === 'ICE_COMPLETE') return 'iceComplete';
        if (value.code === 'ICE_ERROR') return 'iceErrors';
    }
    if (key === 'automationRunLogs' && Array.isArray(value.entries)) {
        const code: unknown = (value.entries.at(-1) as ObjectRow | undefined)?.code;
        if (code === 'market.heartbeat.gap') return 'heartbeat';
        if (code === 'jobs.watchdog.stop') return 'watchdog';
        if (code === 'page.ready') return 'initialize';
    }
    return null;
}
function add(days: Summary[], at: number, key: Counter, now: number): void {
    if (!Number.isSafeInteger(at) || at > now || at < midnight(now) - 6 * DAY) return;
    const day = midnight(at);
    let current = days.find(d => d.day === day);
    if (!current) {
        current = { day, lastAt: at, counts: {} };
        days.push(current);
    }
    current.lastAt = Math.max(current.lastAt, at);
    current.counts[key] = Math.min(MAX_COUNT, (current.counts[key] ?? 0) + 1);
}
function clean(value: unknown, now = Date.now()): Summary[] {
    if (!Array.isArray(value)) return [];
    const days: Summary[] = [];
    for (const item of value.slice(-7)) {
        if (!row(item) || !row(item.counts) || typeof item.lastAt !== 'number' ||
            !Number.isSafeInteger(item.lastAt) || item.lastAt > now || item.lastAt < midnight(now) - 6 * DAY ||
            item.day !== midnight(item.lastAt) || days.some(d => d.day === item.day)) continue;
        const counts: Counts = {};
        for (const name of counters) {
            const n = item.counts[name];
            if (typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= MAX_COUNT) counts[name] = n;
        }
        if (Object.keys(counts).length) days.push({ day: item.day, lastAt: item.lastAt, counts });
    }
    return days.sort((a, b) => b.day - a.day);
}
function jobs(days: Summary[], entries: unknown, now: number, admitted?: Set<string>, unknown?: Set<string>): void {
    if (!Array.isArray(entries)) return;
    const seen = new Set<string>();
    for (const item of entries.slice(-1000)) {
        if (!row(item) || typeof item.jobId !== 'string' || !item.jobId || seen.has(item.jobId)) continue;
        if (admitted && !admitted.has(item.jobId)) continue;
        seen.add(item.jobId);
        // Existing saved results can fill gaps before the first upgrade. Never re-date them.
        const at = admitted ? now : Number(item.completedAt);
        if (unknown?.has(item.jobId)) {
            add(days, at, 'unconfirmed', now);
            continue;
        }
        if (item.status === 'done' || item.status === 'failed' || item.status === 'skipped') {
            add(days, at, item.status, now);
            if (item.status === 'skipped' && (item.lockExpiresAt || item.maintenanceEndsAt)) add(days, at, 'cooldown', now);
            if (typeof item.error === 'string' && /^(?:JOB_POWER_INSUFFICIENT|DECRYPT_POWER_INSUFFICIENT)|Not enough hack power/i.test(item.error)) {
                add(days, at, 'power', now);
            }
        }
    }
}
function update(history: unknown, initial: unknown, change: {
    kind?: Counter | 'initialize'; tracker?: unknown; admitted?: Set<string>; unknown?: Set<string>;
}, now = Date.now()): Summary[] {
    const days = clean(history, now);
    if (history === undefined) jobs(days, initial, now);
    if (change.kind && change.kind !== 'initialize' && counters.includes(change.kind)) add(days, now, change.kind, now);
    if (change.admitted) jobs(days, change.tracker, now, change.admitted, change.unknown);
    return days.sort((a, b) => b.day - a.day);
}
Object.assign(globalThis, { Cor3ActivityHistory: Object.freeze({ event, clean, update }) });
