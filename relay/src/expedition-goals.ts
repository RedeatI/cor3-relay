type Goal = 'default' | 'fast' | 'low-risk' | 'economy';
type Metrics = { readonly duration?: unknown; readonly risk?: unknown; readonly cost?: unknown };

const metricByGoal = { fast: 'duration', 'low-risk': 'risk', economy: 'cost' } as const;

function normalize(value: unknown): Goal {
    return value === 'fast' || value === 'low-risk' || value === 'economy' ? value : 'default';
}

function amount(value: unknown): number | null {
    if (typeof value === 'string' && value.trim() !== '') value = Number(value);
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function select<T>(
    goal: unknown,
    candidates: readonly T[],
    readMetrics: (candidate: T) => Metrics,
    compareTies?: (left: T, right: T) => number,
): T | null {
    const normalized = normalize(goal);
    if (normalized === 'default') return null;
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
