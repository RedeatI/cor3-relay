import { describe, expect, it } from 'vitest';
import { parseLogImport } from './log-import.js';

describe('offline log import', () => {
    it('retains valid rows and strips historical credential values before display', () => {
        const snapshot = parseLogImport(JSON.stringify({
            diagnostics: { sessionId: 'fake-session', state: 'waiting' },
            logs: [null, { at: 42, level: 'info', scope: 'job', message: 'ready' }],
            bridgeLogs: [7],
            wsLogs: [{ at: 42, direction: 'in', event: 'notice', action: 'status', text: '{"token":"fake-token"}' }],
        }));
        expect(snapshot.logs.map(row => row.message)).toEqual(['ready']);
        expect(snapshot.bridgeLogs).toEqual([]);
        expect(snapshot.diagnostics).toEqual({ sessionId: '[REDACTED]', state: 'waiting' });
        expect(snapshot.wsLogs[0]?.text).toContain('[REDACTED]');
        expect(JSON.stringify(snapshot)).not.toMatch(/fake-(session|token)/);
    });

    it('rejects invalid log container shapes and bounds valid history at the newest rows', () => {
        expect(() => parseLogImport('{"logs":{}}')).toThrow();
        const snapshot = parseLogImport(JSON.stringify({
            logs: Array.from({ length: 2001 }, (_, at) => ({ at, level: 'info', scope: 'fixture', message: 'ready' })),
        }));
        expect(snapshot.logs).toHaveLength(2000);
        expect(snapshot.logs[0]?.at).toBe(1);
    });
});
