import { describe, expect, it, vi } from 'vitest';
import { BufferedLogger, CapturingLogger, redact, redactText } from './logger.js';

describe('redaction', () => {
    it('redacts bearer tokens and JWT strings', () => {
        const text = 'Authorization: Bearer abc.def.ghi and eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature';
        expect(redactText(text)).not.toContain('abc.def.ghi');
        expect(redactText(text)).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    });

    it('redacts sensitive object keys recursively', () => {
        const input = {
            headers: { Authorization: 'Bearer secret-token', cookie: 'session=abc' },
            nested: { token: 'value', safe: 'keep' },
            jwtToken: 'a.b.c',
            accessToken: 'access',
            refresh_token: 'refresh',
            sessionId: 'session',
            apiKey: 'api',
        };
        const output = redact(input);
        expect(output).toEqual({
            headers: { Authorization: '[REDACTED]', cookie: '[REDACTED]' },
            nested: { token: '[REDACTED]', safe: 'keep' },
            jwtToken: '[REDACTED]',
            accessToken: '[REDACTED]',
            refresh_token: '[REDACTED]',
            sessionId: '[REDACTED]',
            apiKey: '[REDACTED]',
        });
    });

    it('does not leak data through the logger', () => {
        const logger = new CapturingLogger({ now: () => 1 });
        logger.info('test', 'request failed', { authorization: 'Bearer secret', safe: 'value' });
        expect(JSON.stringify(logger.events)).not.toContain('secret');
        expect(JSON.stringify(logger.events)).toContain('value');
    });

    it('redacts credentials in URLs and structured header pairs', () => {
        expect(redactText('wss://runner:encoded%3Afixture@invalid.example:443/path'))
            .toBe('wss://[REDACTED]@invalid.example:443/path');
        expect(redactText('https://invalid.example:443/path')).toBe('https://invalid.example:443/path');
        expect(redact([['X-API-Key', 'fixture-key'], ['Authorization', 'isolation-only'], ['Accept', 'application/json']]))
            .toEqual([['X-API-Key', '[REDACTED]'], ['Authorization', '[REDACTED]'], ['Accept', 'application/json']]);
    });
    it('redacts HTTP credential headers, structured message fields and alternate spelling', () => {
        expect(redactText('Request failed\r\nCookie: sid=fixture-one; other=fixture-two\r\nStatus: 401'))
            .toBe('Request failed\r\nCookie: [REDACTED]\r\nStatus: 401');
        expect(redactText('Proxy-Authorization: Basic hidden\nRetry: yes')).toBe('Proxy-Authorization: [REDACTED]\nRetry: yes');
        expect(redactText('Report: {"bearerToken":"fixture\\"token","safe":"keep","session_id":"old"}'))
            .toBe('Report: {"bearerToken":"[REDACTED]","safe":"keep","session_id":"[REDACTED]"}');
        expect(redact({ bearerToken: 'a', session_id: 'b', clientSecret: 'c', safe: 3 })).toEqual({
            bearerToken: '[REDACTED]', session_id: '[REDACTED]', clientSecret: '[REDACTED]', safe: 3,
        });
    });

    it('scrubs restored logs and only delegates sanitized events to the downstream logger', () => {
        const sink = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
        const logger = new BufferedLogger(sink);
        logger.hydrate([{
            at: 1, level: 'debug', scope: 'storage', message: 'Set-Cookie: sid=old-credential',
            data: { bearerToken: 'stored-credential', detail: 'remaining context' },
        }]);
        const line = logger.events()[0];
        expect(line).toMatchObject({
            message: 'Set-Cookie: [REDACTED]',
            data: { bearerToken: '[REDACTED]', detail: 'remaining context' },
        });
        logger.warn('Authorization: Basic scope-credential', 'Cookie: session=live-credential', {
            session_id: 'nested-credential',
        });
        expect(sink.warn).toHaveBeenCalledWith('Authorization: [REDACTED]', 'Cookie: [REDACTED]', { session_id: '[REDACTED]' });
    });
});
