import { describe, expect, it, vi } from 'vitest';
import type { BridgeClient } from '../bridge/bridge-client.js';
import { ChromeDevToolsPortal } from './chrome-devtools-portal.js';

describe('ChromeDevToolsPortal diagnostics', () => {
    it('scrubs legacy diagnostic fields and socket URLs before presenting or exporting the snapshot', async () => {
        const diagnostics = { token: 'synthetic-diag-secret', state: 'ready' };
        const logs = [{
            at: 10, level: 'warn', scope: 'fixture', message: 'Bearer synthetic-log-secret',
            data: { sessionId: 'synthetic-log-context' },
        }];
        const bridgeLogs = [{
            at: 10, id: 'fixture', source: 'content', target: 'background', type: 'fixture',
            ok: true, code: null, durationMs: 20, payload: '{"clientSecret":"synthetic-bridge-secret","reason":"fixture"}',
        }];
        const wsLogs = [{
            at: 10, direction: 'in', event: 'fixture', action: 'status',
            text: '{"apiKey":"synthetic-frame-secret","state":"sent"}',
            socketUrl: 'wss://fixture:synthetic-url-password@fixture.invalid/socket?ticket=synthetic-url-query#synthetic-url-fragment',
        }];
        const request = vi.fn()
            .mockResolvedValueOnce({ ok: true, value: { diagnostics, logs, bridgeLogs } })
            .mockResolvedValueOnce({ ok: true, value: wsLogs });
        const portal = new ChromeDevToolsPortal({ request } as unknown as BridgeClient);
        const snapshot = await portal.load();

        expect(JSON.stringify(snapshot)).not.toMatch(/synthetic-/);
        expect(snapshot.diagnostics).toMatchObject({ state: 'ready' });
        expect(snapshot.bridgeLogs[0]?.payload).toContain('"reason":"fixture"');
        expect(snapshot.wsLogs[0]?.text).toContain('"state":"sent"');
        expect(snapshot.wsLogs[0]?.socketUrl).toBe('wss://fixture.invalid/socket');
    });
});
