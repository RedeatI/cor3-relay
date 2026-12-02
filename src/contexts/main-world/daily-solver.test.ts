import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyzeLogLine, cancelDailyHack, solveDailyHack } from './daily-solver.js';

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it('does not let an overlapping request reset cancellation of the current Daily session', async () => {
    vi.useFakeTimers();
    const visible = { getClientRects: () => [null] };
    vi.stubGlobal('getComputedStyle', () => ({ display: 'block', visibility: 'visible' }));
    vi.stubGlobal('document', {
        querySelector: () => null,
        querySelectorAll: (selector: string) => selector.includes('.log-entry') && selector.includes('.code-input') ? [visible] : [],
    });
    const first = solveDailyHack(1_000);
    cancelDailyHack();
    const second = solveDailyHack(1_000);
    await vi.advanceTimersByTimeAsync(1_000);

    await expect(first).resolves.toMatchObject({ solved: false, message: 'aborted' });
    await expect(second).resolves.toMatchObject({ solved: false, message: 'another Daily session is already active' });
});

describe('daily log analysis', () => {
    it('accepts a valid log line', () => {
        expect(analyzeLogLine('[12:34:56] AUTH /sector=12 /status=OK')).toEqual([]);
    });

    it('detects malformed time, type, sector and status', () => {
        expect(analyzeLogLine('[99:99:99] NOPE /sector=0 /status=BAD').sort()).toEqual([
            'SECTOR_BAD',
            'STATUS_BAD',
            'TIME',
            'TYPE',
        ]);
    });

    it('detects missing parameters', () => {
        expect(analyzeLogLine('[01:02:03] PING').sort()).toEqual(['MISSING_SECTOR', 'MISSING_STATUS']);
    });
});
