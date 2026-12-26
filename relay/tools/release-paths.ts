import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const runtimeRoot = join(root, 'relay');
const release = JSON.parse(readFileSync(join(runtimeRoot, 'package.json'), 'utf8')) as {
    version: string;
    displayVersion?: string;
    browserVersion?: string;
};
export const releaseDisplayVersion = release.displayVersion ?? release.version;
const browserVersion = release.browserVersion ?? release.version.split('-', 1)[0]!;
export const outputRoot = join(root, 'build', 'relay');
export const platforms = ['Chromium', 'Firefox'] as const;

export function files(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const path = join(directory, entry.name);
        if (entry.isSymbolicLink()) throw new Error(`Symlinks are not release inputs: ${path}`);
        return entry.isDirectory() ? files(path) : [path];
    }).sort();
}

export function publicManifest() {
    const manifest = JSON.parse(readFileSync(join(runtimeRoot, 'extension', 'manifest.json'), 'utf8'));
    const numericParts = browserVersion.split('.').map(Number);
    if (!/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){0,3}$/.test(browserVersion) ||
        numericParts.some(part => part > 65_535) || numericParts.every(part => part === 0) ||
        !releaseDisplayVersion.trim() || manifest.key || manifest.name !== 'COR3 Relay' ||
        manifest.version !== browserVersion || manifest.version_name !== releaseDisplayVersion) {
        throw new Error('Invalid public source manifest');
    }
    return manifest;
}

// Resolve every existing segment before an output tree is replaced.
export function checkedDirectory(workspace: string, segments: readonly string[], allowMissing = false): string {
    let directory = realpathSync(workspace);
    for (const segment of segments) {
        if (!segment || segment === '.' || segment === '..' || /[\\/:]/.test(segment)) {
            throw new Error(`Invalid repository directory segment: ${segment}`);
        }
        const next = join(directory, segment);
        const stat = lstatSync(next, { throwIfNoEntry: false });
        if (!stat) {
            if (!allowMissing) throw new Error(`Missing repository directory: ${next}`);
        } else if (!stat.isDirectory() || stat.isSymbolicLink() || relative(next, realpathSync(next))) {
            throw new Error(`Repository directory must be a regular directory: ${next}`);
        }
        directory = next;
    }
    return directory;
}

// Derive both entry points from the same ordered imports. An unrecognised
// worker must fail the build rather than dropping a dependency on Firefox.
export function backgroundScripts(): string[] {
    const source = readFileSync(join(runtimeRoot, 'extension', 'center-worker.js'), 'utf8').trim();
    const call = /^importScripts\(([^()]*)\);?$/.exec(source);
    if (!call?.[1]) throw new Error('Expected a single ordered importScripts call');
    const scripts = call[1].split(',').map(arg => {
        const path = /^\s*'([a-z0-9-]+\.js)'\s*$/.exec(arg)?.[1];
        if (!path) throw new Error('Unsupported background dependency');
        return path;
    });
    if (new Set(scripts).size !== scripts.length) throw new Error('Duplicate background script');
    return scripts;
}

export function platformManifest(platform: (typeof platforms)[number]) {
    const manifest = publicManifest();
    if (platform === 'Chromium') return manifest;
    const panel = manifest.side_panel.default_path;
    delete manifest.side_panel;
    delete manifest.version_name;
    manifest.version = release.version;
    manifest.permissions = manifest.permissions.filter((p: string) => p !== 'sidePanel');
    manifest.sidebar_action = {
        default_panel: panel, default_title: manifest.name, default_icon: manifest.icons, open_at_install: false,
    };
    manifest.background = { scripts: backgroundScripts() };
    manifest.browser_specific_settings = {
        gecko: {
            id: 'cor3-relay@redeati.github.io',
            strict_min_version: '140.0',
            data_collection_permissions: { required: ['authenticationInfo', 'websiteActivity', 'websiteContent'] },
        },
    };
    return manifest;
}
