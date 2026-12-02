export function formatRemaining(timestamp: string | number, now: number): string {
    const target = new Date(timestamp).getTime();
    if (!Number.isFinite(target) || !Number.isFinite(now)) return typeof timestamp === 'string' ? timestamp : '--';
    const remaining = Math.max(0, target - now);
    const hours = Math.floor(remaining / 3_600_000);
    const minutes = Math.floor((remaining % 3_600_000) / 60_000);
    const seconds = Math.floor((remaining % 60_000) / 1000);
    return `${hours}h ${minutes}m ${seconds}s`;
}
