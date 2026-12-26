import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildSync } from 'esbuild';
import { uiCatalog } from '../src/locales/index.ts';
import { localeRegistry } from '../src/locales/registry.ts';
import { checkedDirectory, root, runtimeRoot } from './release-paths.ts';

function writeGenerated(path: string, content: string | Uint8Array): void {
    const bytes = Buffer.from(content);
    try {
        if (readFileSync(path).equals(bytes)) return;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    writeFileSync(path, bytes);
}

function generateScript(name: string, minify: boolean): void {
    const path = join(runtimeRoot, 'extension', name + '.js');
    const result = buildSync({
        entryPoints: [join(runtimeRoot, 'src', name + '.ts')],
        outfile: path,
        bundle: true,
        platform: 'browser',
        format: 'iife',
        target: ['chrome128'],
        charset: name === 'ui-language' ? 'utf8' : 'ascii',
        write: false,
        ...(minify ? {
            minify: true,
            banner: { js: `// Generated from relay/src/${name}.ts. Do not edit this artifact directly.` },
            legalComments: 'inline',
            logLevel: 'silent',
        } : {}),
    });
    const output = result.outputFiles[0];
    if (!output) throw new Error(`Missing generated script: ${name}`);
    writeGenerated(path, output.contents);
}

export function compileLanguage(): void {
    checkedDirectory(root, ['relay', 'src']);
    checkedDirectory(root, ['relay', 'extension']);
    generateScript('page-lifetime', false);
    generateScript('background-page-recovery', false);
    generateScript('relay-motion', true);
    for (const locale of localeRegistry.locales) {
        if (!locale.extensionLocale) continue;
        const directory = checkedDirectory(root, ['relay', 'extension', '_locales', locale.extensionLocale], true);
        mkdirSync(directory, { recursive: true });
        const messages = { extension_description: { message: uiCatalog.format(locale.id, 'extension.description') } };
        writeGenerated(join(directory, 'messages.json'), JSON.stringify(messages, null, 2) + '\n');
    }
    for (const name of ['activity-history', 'desk-window', 'preference-transfer', 'workspace-tools', 'ui-language', 'game-ui-language-worker', 'loadout-details', 'loadout-plan-cache', 'expedition-goals', 'mercenary-value', 'loadout-presets', 'loadout-finder', 'stash-space', 'stash-rental', 'market-cleanup', 'job-resources', 'sai-markers', 'expedition-mailbox']) generateScript(name, true);
}

if (process.argv[1]?.endsWith('compile-language.ts')) compileLanguage();
