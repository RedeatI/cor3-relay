import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { compileLanguage } from './compile-language.ts';
import { checkRuntime } from './check.ts';
import { checkedDirectory, files, platforms, publicManifest, releaseDisplayVersion, root, runtimeRoot } from './release-paths.ts';

export function buildPlatforms(): void {
    checkedDirectory(root, ['build', 'relay'], true);
    compileLanguage();
    checkRuntime();
    const manifest = publicManifest();
    const popup = readFileSync(join(runtimeRoot, 'extension', 'popup.html'), 'utf8');
    const label = 'COR3 Relay · Chrome ' + releaseDisplayVersion + '</p>';
    if (!popup.includes(label)) throw new Error('Toolbar version differs from Relay package version');
    const outputRoot = checkedDirectory(root, ['build', 'relay'], true);
    console.log(`Building into ${outputRoot}`);
    rmSync(outputRoot, { recursive: true, force: true });
    for (const platform of platforms) {
        const target = join(outputRoot, platform);
        mkdirSync(target, { recursive: true });
        cpSync(join(runtimeRoot, 'extension'), join(target, 'extension'), { recursive: true });
        cpSync(join(runtimeRoot, 'tests'), join(target, 'tests'), { recursive: true });
        writeFileSync(join(target, 'extension', 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
        const popupPath = join(target, 'extension', 'popup.html');
        writeFileSync(popupPath, popup.replace(label, 'COR3 Relay · ' + platform + ' ' + releaseDisplayVersion + '</p>'));
        const extension = join(target, 'extension');
        const hashes = Object.fromEntries(files(extension).map(path => [
            relative(extension, path).split(sep).join('/'),
            createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]));
        writeFileSync(join(target, 'SHA256.json'), JSON.stringify(hashes, null, 2) + '\n');
        console.log(`${platform}: ${Object.keys(hashes).length} extension files`);
    }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) buildPlatforms();
