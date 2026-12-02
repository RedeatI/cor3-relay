export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEvent {
    readonly at: number;
    readonly level: LogLevel;
    readonly scope: string;
    readonly message: string;
    readonly data?: unknown;
}

export interface Logger {
    debug(scope: string, message: string, data?: unknown): void;
    info(scope: string, message: string, data?: unknown): void;
    warn(scope: string, message: string, data?: unknown): void;
    error(scope: string, message: string, data?: unknown): void;
}

const SENSITIVE_FIELD = /authorization|proxy-authorization|cookie|set-cookie|token|access[_-]?token|refresh[_-]?token|id[_-]?token|jwt[_-]?token|jwt|session(?:[_-]?id)?|password|secret|client[_-]?secret|api[_-]?key|bearer(?:[_-]?token)?|sid|x-(?:api-key|csrf-token|xsrf-token)/i;
const SENSITIVE_KEY = new RegExp('^(?:' + SENSITIVE_FIELD.source + ')$', 'i');
const JSON_CREDENTIAL = new RegExp('("(?:' + SENSITIVE_FIELD.source + ')"[ \\t]*:[ \\t]*)"(?:[^"\\\\]|\\\\.)*"', 'gi');
const CREDENTIAL_HEADER = /((?:^|[^\w"-])(?:(?:proxy-)?authorization|set-cookie|cookie|x-(?:api-key|csrf-token|xsrf-token))[ \t]*:)[ \t]*[^\r\n]*/gim;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;

const URL_USERINFO = /\b((?:https?|wss?):\/\/)[^\s/?#@:]+:[^\s/?#@]*@/gi;

export function redactText(input: string): string {
    return input
        .replace(URL_USERINFO, '$1[REDACTED]@')
        .replace(JSON_CREDENTIAL, '$1"[REDACTED]"')
        .replace(CREDENTIAL_HEADER, '$1 [REDACTED]')
        .replace(BEARER, 'Bearer [REDACTED]')
        .replace(JWT, '[REDACTED_JWT]');
}

export function redact(input: unknown): unknown {
    const seen = new WeakSet<object>();

    function visit(value: unknown, key?: string): unknown {
        if (key && SENSITIVE_KEY.test(key)) return '[REDACTED]';
        if (typeof value === 'string') return redactText(value);
        if (value === null || typeof value !== 'object') return value;
        if (seen.has(value)) return '[Circular]';
        seen.add(value);
        if (Array.isArray(value)) {
            if (value.length === 2 && typeof value[0] === 'string' && SENSITIVE_KEY.test(value[0])) {
                return [value[0], '[REDACTED]'];
            }
            return value.map((entry) => visit(entry));
        }
        if (value instanceof Error) {
            return { name: redactText(value.name), message: redactText(value.message), stack: value.stack ? redactText(value.stack) : undefined };
        }
        return Object.fromEntries(Object.entries(value)
            .map(([childKey, childValue]) => [childKey, visit(childValue, childKey)]));
    }

    return visit(input);
}

function safeLogEvent(at: number, level: LogLevel, scope: string, message: string, data: unknown): LogEvent {
    return {
        at,
        level,
        scope: redactText(scope),
        message: redactText(message),
        ...(data !== undefined ? { data: redact(data) } : {}),
    };
}

export class ConsoleLogger implements Logger {
    constructor(private readonly clock: { now(): number } = { now: () => Date.now() }) {}

    debug(scope: string, message: string, data?: unknown): void {
        this.write('debug', scope, message, data);
    }

    info(scope: string, message: string, data?: unknown): void {
        this.write('info', scope, message, data);
    }

    warn(scope: string, message: string, data?: unknown): void {
        this.write('warn', scope, message, data);
    }

    error(scope: string, message: string, data?: unknown): void {
        this.write('error', scope, message, data);
    }

    private write(level: LogLevel, scope: string, message: string, data?: unknown): void {
        const event = safeLogEvent(this.clock.now(), level, scope, message, data);
        const method = level === 'debug' ? 'debug' : level === 'info' ? 'info' : level === 'warn' ? 'warn' : 'error';
        console[method]('[cor3-helper 2.0]', event);
    }
}

export class CapturingLogger implements Logger {
    readonly events: LogEvent[] = [];

    constructor(private readonly clock: { now(): number } = { now: () => Date.now() }) {}

    debug(scope: string, message: string, data?: unknown): void { this.capture('debug', scope, message, data); }
    info(scope: string, message: string, data?: unknown): void { this.capture('info', scope, message, data); }
    warn(scope: string, message: string, data?: unknown): void { this.capture('warn', scope, message, data); }
    error(scope: string, message: string, data?: unknown): void { this.capture('error', scope, message, data); }

    private capture(level: LogLevel, scope: string, message: string, data?: unknown): void {
        const event = safeLogEvent(this.clock.now(), level, scope, message, data);
        this.events.push(event);
    }
}

export class BufferedLogger implements Logger {
    private readonly buffer: LogEvent[] = [];

    constructor(
        private readonly inner: Logger,
        private readonly maxEntries = 500,
        private readonly onChange?: (events: readonly LogEvent[]) => void,
    ) {}

    debug(scope: string, message: string, data?: unknown): void { this.capture('debug', scope, message, data); }
    info(scope: string, message: string, data?: unknown): void { this.capture('info', scope, message, data); }
    warn(scope: string, message: string, data?: unknown): void { this.capture('warn', scope, message, data); }
    error(scope: string, message: string, data?: unknown): void { this.capture('error', scope, message, data); }

    events(): readonly LogEvent[] {
        return this.buffer;
    }

    clear(): void {
        this.buffer.splice(0, this.buffer.length);
        this.onChange?.(this.buffer);
    }

    prune(keep: (event: LogEvent) => boolean): void {
        const next = this.buffer.filter(keep);
        if (next.length === this.buffer.length) return;
        this.buffer.splice(0, this.buffer.length, ...next);
        this.onChange?.(this.buffer);
    }

    hydrate(events: readonly LogEvent[]): void {
        if (events.length === 0) return;
        const restored = events.map(({ at, level, scope, message, data }) => safeLogEvent(at, level, scope, message, data));
        const merged = [...restored, ...this.buffer]
            .sort((left, right) => left.at - right.at)
            .slice(-this.maxEntries);
        this.buffer.splice(0, this.buffer.length, ...merged);
        this.onChange?.(this.buffer);
    }

    private capture(level: LogLevel, scope: string, message: string, data?: unknown): void {
        const event = safeLogEvent(Date.now(), level, scope, message, data);
        this.buffer.push(event);
        if (this.buffer.length > this.maxEntries) this.buffer.splice(0, this.buffer.length - this.maxEntries);
        this.onChange?.(this.buffer);
        this.inner[level](event.scope, event.message, event.data);
    }
}
