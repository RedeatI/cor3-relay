import { describe, expect, it } from 'vitest';
import { formatRemaining } from './format.js';

describe('formatRemaining', () => {
    it('formats valid millisecond timestamps and keeps the existing string path', () => {
        expect(formatRemaining(3_661_000, 0)).toBe('1h 1m 1s');
        expect(formatRemaining('1970-01-01T01:01:01.000Z', 0)).toBe('1h 1m 1s');
        expect(formatRemaining(0, 500)).toBe('0h 0m 0s');
    });

    it('handles out-of-range numeric timestamps without throwing or showing NaN', () => {
        expect(formatRemaining(9e15, 0)).toBe('--');
        expect(formatRemaining(10, Number.NaN)).toBe('--');
        expect(formatRemaining('Awaiting update', 0)).toBe('Awaiting update');
    });
});
