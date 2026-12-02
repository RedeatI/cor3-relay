import { z } from 'zod';
import { redact, redactText } from '../../infrastructure/logging/logger.js';

export const MAX_IMPORT_BYTES = 8 * 1024 * 1024;
const DISPLAY_LIMIT = 2000;
const text = z.string().transform((value) => redactText(value).slice(0, 8192));
const timestamp = z.number().int().nonnegative().max(8.64e15);
const log = z.object({ at: timestamp, level: text, scope: text, message: text });
const bridge = z.object({
    at: timestamp, ok: z.boolean(), type: text, source: text, target: text,
    durationMs: z.number().nonnegative(), code: text.nullable(),
});
const socket = z.object({ at: timestamp, direction: z.enum(['in', 'out']), event: text, action: text, text });
const bundle = z.object({
    exportedAt: text.optional(),
    diagnostics: z.unknown().optional(),
    logs: z.array(z.unknown()).optional(),
    bridgeLogs: z.array(z.unknown()).optional(),
    wsLogs: z.array(z.unknown()).optional(),
});

function validRows<T>(input: readonly unknown[] | undefined, schema: z.ZodType<T>): T[] {
    const rows: T[] = [];
    for (const inputRow of input?.slice(-DISPLAY_LIMIT) ?? []) {
        const row = schema.safeParse(inputRow);
        if (row.success) rows.push(row.data);
    }
    return rows;
}

export function parseLogImport(json: string) {
    const parsed = bundle.parse(JSON.parse(json) as unknown);
    return {
        exportedAt: parsed.exportedAt,
        diagnostics: redact(parsed.diagnostics),
        logs: validRows(parsed.logs, log),
        bridgeLogs: validRows(parsed.bridgeLogs, bridge),
        wsLogs: validRows(parsed.wsLogs, socket),
    };
}
