type Goal = 'default' | 'fast' | 'low-risk' | 'economy' | 'sprint';
type Metrics = { readonly duration?: unknown; readonly risk?: unknown; readonly cost?: unknown; readonly cycle?: unknown };

const metricByGoal = { fast: 'duration', 'low-risk': 'risk', economy: 'cost' } as const;

function normalize(value: unknown): Goal {
    return value === 'fast' || value === 'low-risk' || value === 'economy' || value === 'sprint' ? value : 'default';
}

function amount(value: unknown): number | null {
    if (typeof value === 'string' && value.trim() !== '') value = Number(value);
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function positive(value: unknown): number | null {
    const parsed = amount(value);
    return parsed !== null && parsed > 0 ? parsed : null;
}

function selectSprint<T>(
    candidates: readonly T[],
    readMetrics: (candidate: T) => Metrics,
    compareTies?: (left: T, right: T) => number,
): T | null {
    const ranked = candidates.flatMap(candidate => {
        const metrics = readMetrics(candidate);
        const cost = amount(metrics.cost);
        if (cost === null) return [];
        return [{ candidate, cost, risk: amount(metrics.risk), duration: positive(metrics.duration), cycle: positive(metrics.cycle) }];
    });
    if (!ranked.length) return null;
    const lowestRisk = ranked.reduce((lowest, row) => Math.min(lowest, row.risk ?? Infinity), Infinity);
    const eligible = lowestRisk === Infinity ? ranked : ranked.filter(row => row.risk === lowestRisk);
    const compareCycles = lowestRisk !== Infinity && eligible.every(row => row.cycle !== null);
    const compareDurations = eligible.every(row => row.duration !== null);
    return eligible.reduce((best, row) => {
        const order = (compareCycles ? row.cycle! - best.cycle! : 0)
            || row.cost - best.cost
            || (compareDurations ? row.duration! - best.duration! : 0)
            || (compareTies?.(row.candidate, best.candidate) ?? 0);
        return order < 0 ? row : best;
    }).candidate;
}

function select<T>(
    goal: unknown,
    candidates: readonly T[],
    readMetrics: (candidate: T) => Metrics,
    compareTies?: (left: T, right: T) => number,
): T | null {
    const normalized = normalize(goal);
    if (normalized === 'default') return null;
    if (normalized === 'sprint') return selectSprint(candidates, readMetrics, compareTies);
    const metric = metricByGoal[normalized];
    const secondaryMetric = normalized === 'fast' ? 'risk' : normalized === 'low-risk' ? 'duration' : null;
    let comparable = 0;
    let bestValue = Infinity;
    let tied: { candidate: T; secondary: number | null }[] = [];
    for (const candidate of candidates) {
        const metrics = readMetrics(candidate);
        const value = amount(metrics[metric]);
        if (value === null || (metric === 'duration' && value === 0)) continue;
        comparable++;
        if (value > bestValue) continue;
        if (value < bestValue) {
            bestValue = value;
            tied = [];
        }
        const secondary = secondaryMetric ? amount(metrics[secondaryMetric]) : null;
        tied.push({ candidate, secondary: secondaryMetric === 'duration' && secondary === 0 ? null : secondary });
    }
    if (comparable < 2) return null;
    // Retain the normal order when any tied choice lacks a comparable second metric.
    const bestSecondary = tied.every(entry => entry.secondary !== null)
        ? tied.reduce((lowest, entry) => Math.min(lowest, entry.secondary!), Infinity)
        : null;
    const preferred = bestSecondary === null ? tied : tied.filter(entry => entry.secondary === bestSecondary);
    return preferred.reduce((best, entry) => compareTies && compareTies(entry.candidate, best.candidate) < 0 ? entry : best).candidate;
}

Object.assign(globalThis, { Cor3ExpeditionGoals: Object.freeze({ normalize, amount, select }) });
