import { lstatSync, realpathSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';

type BuildDirectory = 'dist' | 'dist-tools';

export function buildOutputDirectory(workspace: string, name: BuildDirectory): string {
    if (name !== 'dist' && name !== 'dist-tools') throw new Error('Unknown build output directory');
    const canonicalWorkspace = realpathSync(workspace);
    const target = join(canonicalWorkspace, name);
    const stat = lstatSync(target, { throwIfNoEntry: false });
    if (stat && (!stat.isDirectory() || stat.isSymbolicLink() || relative(target, realpathSync(target)))) {
        throw new Error(`Build output must be a regular workspace directory: ${target}`);
    }
    return target;
}

export function removeBuildOutput(workspace: string, name: BuildDirectory): void {
    const target = buildOutputDirectory(workspace, name);
    rmSync(target, { recursive: true, force: true });
}
