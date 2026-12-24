import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { report, root, sri, walk } from './lib.ts';

function buildOnce(): Map<string, string> {
  execFileSync(process.execPath, [join(root, 'scripts/build.ts')], { cwd: root, stdio: 'inherit' });
  const dist = join(root, 'dist');
  return new Map(walk(dist).map((file) => [file, sri(readFileSync(join(dist, file)))]));
}

export function differences(a: Map<string, string>, b: Map<string, string>): string[] {
  return [...new Set([...a.keys(), ...b.keys()])]
    .filter((file) => a.get(file) !== b.get(file))
    .toSorted();
}

if (import.meta.main) {
  const first = buildOnce();
  report(
    'check-repro',
    differences(first, buildOnce()).map((file) => `two builds differ in ${file}`),
    `two builds gave the same ${first.size} files`,
  );
}
