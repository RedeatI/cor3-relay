import { readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { z } from 'zod';
import { uiCatalog } from '../src/locales/index.ts';
import { localeRegistry } from '../src/locales/registry.ts';
import { checkedDirectory, files, publicManifest, root, runtimeRoot } from './release-paths.ts';

export function checkRuntime({ syntax = false } = {}): number {
    const extension = checkedDirectory(root, ['relay', 'extension']);
    const inventory = z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/)).parse(
        JSON.parse(readFileSync(join(runtimeRoot, 'runtime-integrity.json'), 'utf8')),
    );
    const actual = files(extension);
    const assets = new Set(Object.keys(inventory));
    if (actual.length !== Object.keys(inventory).length) throw new Error('Runtime inventory count changed');
    for (const path of actual) {
        const name = relative(extension, path).replaceAll('\\', '/');
        if (createHash('sha256').update(readFileSync(path)).digest('hex') !== inventory[name]) {
            throw new Error(`Runtime integrity mismatch: ${name}`);
        }
        if (syntax && path.endsWith('.js')) {
            const result = spawnSync(process.execPath, ['--check', path], { encoding: 'utf8' });
            if (result.status !== 0) throw new Error(`Syntax: ${name}\n${result.stderr}`);
        }
    }

    for (const path of files(runtimeRoot)) {
        const name = relative(runtimeRoot, path).replaceAll('\\', '/');
        if (/\.(pem|pfx|p12|key|log|zip)$/i.test(name) || /(^|\/)\.env(?:\.|$)/.test(name)) {
            throw new Error(`Unexpected release input: ${name}`);
        }
        if (!/\.(js|mjs|ts|json|html|css|md)$/.test(path)) continue;
        const text = readFileSync(path, 'utf8');
        for (const match of text.matchAll(/FREEL_[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}/g)) {
            if (!/^FREEL_FF[0-9A-F]{6}-[0-9A-F]{4}$/.test(match[0])) {
                throw new Error(`Non-synthetic account identifier: ${name}`);
            }
        }
        const forbidden = [
            /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/,
            /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
            /[A-Z]:[\\/](?:Users[\\/][^\\/\s]+[\\/]|_codex[\\/]|qqdate[\\/])/i,
        ];
        if (forbidden.some(pattern => pattern.test(text))) throw new Error(`Private release data: ${name}`);
    }

    const gameOrigins = new Set(['https://cor3.gg/*', 'https://os.cor3.gg/*', 'https://svc-corie.cor3.gg/*']);
    const hostPermissions = new Set([...gameOrigins, 'https://raw.githubusercontent.com/*']);
    const browserPermissions = new Set(['storage', 'scripting', 'activeTab', 'tabs', 'alarms', 'sidePanel']);

    for (const path of actual.filter(path => /\.(html|js)$/.test(path) && !path.endsWith('ui-language.js'))) {
        const text = readFileSync(path, 'utf8');
        if (/\bdata-i18n-(?:title-)?(?:en|zh)\s*=/.test(text)) {
            throw new Error(`Legacy locale attributes: ${relative(extension, path)}`);
        }
        for (const [, key] of text.matchAll(/\bdata-i18n(?:-(?:title|aria-label|aria-description|placeholder|alt))?-key\s*=\s*["']([A-Za-z][\w.-]*)["']/g)) {
            if (!key || !uiCatalog.has(key)) throw new Error(`Unknown locale key: ${relative(extension, path)} → ${key}`);
        }
        if (!path.endsWith('.html')) continue;
        for (const [, asset] of text.matchAll(/<(?:script\b[^>]*\bsrc|link\b[^>]*\bhref)\s*=\s*["']([^"']+)["']/gi)) {
            const local = asset?.replace(/^\.\//, '');
            if (!local || !assets.has(local)) throw new Error(`Unpackaged page resource: ${relative(extension, path)} → ${asset}`);
        }
    }

    const manifest = publicManifest();
    const defaultLocale = localeRegistry.get(localeRegistry.defaultId).extensionLocale;
    if (!defaultLocale || manifest.default_locale !== defaultLocale || manifest.description !== '__MSG_extension_description__') {
        throw new Error('Unexpected native localization settings');
    }
    if (manifest.host_permissions.some((pattern: string) => !hostPermissions.has(pattern)) ||
        (manifest.optional_host_permissions ?? []).some((pattern: string) => !hostPermissions.has(pattern))) {
        throw new Error('Unexpected host permission');
    }
    if ([...(manifest.permissions ?? []), ...(manifest.optional_permissions ?? [])]
        .some((permission: string) => !browserPermissions.has(permission))) {
        throw new Error('Unexpected browser permission');
    }
    const workerPath: string = manifest.background.service_worker;
    if (!assets.has(workerPath)) throw new Error(`Unpackaged worker: ${workerPath}`);
    const worker = readFileSync(join(extension, workerPath), 'utf8');
    const imports = Array.from(worker.matchAll(/\bimportScripts\s*\(([^)]*)\)/g)).flatMap(([, args]) =>
        (args ?? '').split(',').map(arg => /^\s*['"]([^'"]+)['"]\s*$/.exec(arg)?.[1]),
    );
    const workerEntries = new Set([workerPath, ...imports]);
    if (manifest.side_panel.default_path !== 'popup.html?mode=sidepanel') {
        throw new Error('Unexpected side panel entrypoint');
    }
    const declared = [
        ...workerEntries,
        manifest.devtools_page,
        manifest.action.default_popup,
        manifest.action.default_icon,
        manifest.side_panel.default_path.split('?', 1)[0],
        ...Object.values(manifest.icons),
    ];
    for (const entry of manifest.content_scripts) {
        if (entry.matches.some((pattern: string) => !gameOrigins.has(pattern) &&
            pattern !== 'https://svc-corie.cor3.gg/games/simple-hack*')) {
            throw new Error('Unexpected content script origin');
        }
        declared.push(...entry.js, ...(entry.css ?? []));
    }
    for (const entry of manifest.web_accessible_resources) {
        if (!entry.matches?.length || entry.matches.some((pattern: string) => !gameOrigins.has(pattern)) ||
            entry.extension_ids?.length) {
            throw new Error('Unrestricted web resource');
        }
        if (entry.resources.some((asset: string) => workerEntries.has(asset) || pathIsPrivate(asset))) {
            throw new Error('Private extension page exposed');
        }
        declared.push(...entry.resources);
    }
    for (const asset of declared) {
        if (typeof asset !== 'string' || !assets.has(asset)) {
            throw new Error(`Unpackaged manifest resource → ${String(asset)}`);
        }
    }
    const nativeAssets = new Set([...assets].filter(name => name.startsWith('_locales/')));
    for (const locale of localeRegistry.locales) {
        if (!locale.extensionLocale) continue;
        const name = `_locales/${locale.extensionLocale}/messages.json`;
        if (!nativeAssets.delete(name)) throw new Error(`Unpackaged native locale: ${name}`);
        const native = JSON.parse(readFileSync(join(extension, name), 'utf8'));
        const expected = uiCatalog.format(locale.id, 'extension.description');
        if (expected.length > 132) throw new Error(`Native description is too long: ${name}`);
        if (native.extension_description?.message !== expected) {
            throw new Error(`Native description out of sync: ${name}`);
        }
    }
    if (nativeAssets.size) throw new Error(`Unexpected native locale files: ${[...nativeAssets].join(', ')}`);
    return actual.length;
}

function pathIsPrivate(asset: string): boolean {
    return asset.endsWith('.html') || asset.startsWith('devtools-') || asset.startsWith('center-');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const count = checkRuntime({ syntax: true });
    console.log(`Relay audit passed: ${count} runtime files; syntax, integrity, synthetic IDs, origins and entrypoints checked.`);
}
