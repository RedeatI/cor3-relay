import { z } from 'zod';
import type { Result } from '../../kernel/result.js';
import { err, ok } from '../../kernel/result.js';

/**
 * Update check for the SaltA fork.
 *
 * The fork publishes the 2.0 build metadata in the root `package.json` on the
 * `v2` branch. The repository default branch may be `main`; both are queried so
 * a branch rename does not break the check. The GitHub Releases API is also
 * queried because it is the authoritative release source.
 */
const REMOTE_URLS = [
    'https://raw.githubusercontent.com/SaltApocalypse/cor3-helper/v2/package.json',
    'https://raw.githubusercontent.com/SaltApocalypse/cor3-helper/main/package.json',
    'https://cdn.jsdelivr.net/gh/SaltApocalypse/cor3-helper@latest/package.json',
    'https://cdn.jsdelivr.net/gh/SaltApocalypse/cor3-helper@v2/package.json',
    'https://cdn.jsdelivr.net/gh/SaltApocalypse/cor3-helper@main/package.json',
    'https://github.com/SaltApocalypse/cor3-helper/raw/v2/package.json',
    'https://github.com/SaltApocalypse/cor3-helper/raw/main/package.json',
] as const;
const RELEASE_API_URLS = [
    'https://api.github.com/repos/SaltApocalypse/cor3-helper/releases/latest',
] as const;
const DEFAULT_TIMEOUT_MS = 3_000;
const CHECK_BUDGET_MS = 12_000;
const RELEASES_PAGE = 'https://github.com/SaltApocalypse/cor3-helper/releases';

const remotePackageSchema = z.object({
    version: z.string().min(1),
    cor3Fork: z.object({
        label: z.string().min(1).optional(),
        releaseLabel: z.string().min(1).optional(),
        build: z.number().int().nonnegative().optional(),
    }).passthrough().optional(),
}).passthrough();

const remoteReleaseSchema = z.object({
    tag_name: z.string().min(1),
    html_url: z.string().optional(),
}).passthrough();

export interface UpdateCheckResult {
    readonly current: string;
    readonly latest: string;
    readonly updateAvailable: boolean;
    readonly releaseUrl: string;
    readonly checkedAt: number;
    readonly source: string;
}

interface ParsedVersion {
    readonly base: readonly number[];
    readonly suffix: string;
    readonly build: number | null;
}

function parseVersion(value: string): ParsedVersion {
    const cleaned = value.trim().replace(/^v/i, '');
    const match = cleaned.match(/^(\d+(?:\.\d+)*)(?:-(.+))?$/);
    const base = match?.[1]?.split('.').map((part) => Number(part) || 0) ?? [0];
    const suffix = match?.[2] ?? '';
    const buildMatch = suffix.match(/^(.*?)(\d+)$/);
    return {
        base,
        suffix: buildMatch?.[1] ?? suffix,
        build: buildMatch ? Number(buildMatch[2]) : null,
    };
}

/** Positive when `left` is newer than `right`. */
export function compareVersions(left: string, right: string): number {
    const a = parseVersion(left);
    const b = parseVersion(right);
    const length = Math.max(a.base.length, b.base.length);
    for (let index = 0; index < length; index += 1) {
        const diff = (a.base[index] ?? 0) - (b.base[index] ?? 0);
        if (diff !== 0) return diff;
    }
    if (a.suffix !== b.suffix) return a.suffix.localeCompare(b.suffix);
    if (a.build !== b.build) {
        if (a.build === null) return b.build === null ? 0 : -1;
        if (b.build === null) return 1;
        return a.build - b.build;
    }
    return 0;
}

export function versionNameFromPackage(pkg: {
    readonly version: string;
    readonly cor3Fork?: {
        readonly label?: string | undefined;
        readonly releaseLabel?: string | undefined;
        readonly build?: number | undefined;
    } | undefined;
}): string {
    // Release builds use `<version>-<releaseLabel>`; the local build counter is
    // intentionally ignored so release users are never offered a local build.
    const releaseLabel = pkg.cor3Fork?.releaseLabel;
    if (releaseLabel) return `${pkg.version}-${releaseLabel}`;
    const label = pkg.cor3Fork?.label;
    return label ? `${pkg.version}-${label}.${pkg.cor3Fork?.build ?? 1}` : pkg.version;
}

export interface UpdateCheckerOptions {
    readonly urls?: readonly string[];
    readonly apiUrls?: readonly string[];
    readonly now?: () => number;
    readonly fetchImpl?: typeof fetch;
    readonly releaseUrl?: string;
    /** Per-source timeout. 0 disables both the per-source and overall timeout. */
    readonly timeoutMs?: number;
}

type UpdateResult = Result<UpdateCheckResult, { readonly code: string; readonly message: string }>;

function httpsLink(input: string | undefined): string | null {
    if (!input) return null;
    try {
        const url = new URL(input);
        return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
    } catch {
        return null;
    }
}

export class UpdateChecker {
    private readonly urls: readonly string[];
    private readonly apiUrls: readonly string[];
    private readonly now: () => number;
    private readonly fetchImpl: typeof fetch;
    private readonly releaseUrl: string;
    private readonly timeoutMs: number;
    private readonly inFlight = new Map<string, Promise<UpdateResult>>();

    constructor(options: UpdateCheckerOptions = {}) {
        this.urls = options.urls ?? REMOTE_URLS;
        // A caller that injects custom package URLs (mostly tests) must opt in
        // to API URLs explicitly; production uses the defaults.
        this.apiUrls = options.apiUrls ?? (options.urls ? [] : RELEASE_API_URLS);
        this.now = options.now ?? (() => Date.now());
        this.fetchImpl = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
        this.releaseUrl = httpsLink(options.releaseUrl) ?? RELEASES_PAGE;
        this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    }

    check(current: string): Promise<UpdateResult> {
        const existing = this.inFlight.get(current);
        if (existing) return existing;
        const pending = this.checkSources(current).finally(() => this.inFlight.delete(current));
        this.inFlight.set(current, pending);
        return pending;
    }

    private async checkSources(current: string): Promise<UpdateResult> {
        const errors: string[] = [];
        const deadline = performance.now() + CHECK_BUDGET_MS;
        const sources = [
            ...this.apiUrls.map(url => ({ url, release: true })),
            ...this.urls.map(url => ({ url, release: false })),
        ];
        for (const { url, release } of sources) {
            const timeout = this.timeoutMs > 0
                ? Math.min(this.timeoutMs, Math.ceil(deadline - performance.now()))
                : 0;
            if (this.timeoutMs > 0 && timeout <= 0) break;
            try {
                const metadata = await this.fetchMetadata(url, timeout, release);
                let latest: string;
                let releaseUrl = this.releaseUrl;
                if (release) {
                    const parsed = remoteReleaseSchema.safeParse(metadata);
                    if (!parsed.success) throw new Error('invalid release metadata');
                    latest = parsed.data.tag_name.trim().replace(/^v/i, '');
                    if (!latest) throw new Error('empty release tag');
                    releaseUrl = httpsLink(parsed.data.html_url) ?? releaseUrl;
                } else {
                    const parsed = remotePackageSchema.safeParse(metadata);
                    if (!parsed.success) throw new Error('invalid package metadata');
                    latest = versionNameFromPackage(parsed.data);
                }
                return ok({
                    current,
                    latest,
                    updateAvailable: compareVersions(latest, current) > 0,
                    releaseUrl,
                    checkedAt: this.now(),
                    source: url,
                });
            } catch (error) {
                errors.push(`${url}: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
        return err({
            code: 'UPDATE_CHECK_FAILED',
            message: errors[0] ?? 'Could not reach the update server',
        });
    }

    private async fetchMetadata(url: string, timeout: number, release: boolean): Promise<unknown> {
        const controller = timeout > 0 ? new AbortController() : null;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const response = async (): Promise<unknown> => {
            const result = await this.fetchImpl(url, {
                cache: 'no-store',
                ...(release ? { headers: { Accept: 'application/vnd.github+json' } } : {}),
                ...(controller ? { signal: controller.signal } : {}),
            });
            if (!result.ok) throw new Error(`HTTP ${result.status}`);
            return result.json();
        };
        if (!controller) return response();
        try {
            return await Promise.race([
                response(),
                new Promise<never>((_, reject) => {
                    timer = setTimeout(() => {
                        reject(new Error('update request timed out'));
                        controller.abort();
                    }, timeout);
                }),
            ]);
        } finally {
            if (timer !== undefined) clearTimeout(timer);
        }
    }
}
