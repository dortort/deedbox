import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { globSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const root = join(import.meta.dirname, '..');

export function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).trimEnd();
}

/** Prints the problems and sets the exit code. */
export function report(check: string, problems: readonly string[], passed: string): void {
  if (problems.length === 0) {
    console.log(`${check}: ${passed}`);
    return;
  }
  for (const problem of problems) console.error(`${check}: ${problem}`);
  process.exitCode = 1;
}

/** Subresource integrity value, also used as a CSP hash source. */
export function sri(content: string | Uint8Array): string {
  return `sha256-${createHash('sha256').update(content).digest('base64')}`;
}

/** Every file below `dir`, dotfiles included, as sorted paths relative to it. */
export function walk(dir: string): string[] {
  return globSync(['**/*', '**/.*', '**/.*/**/*'], { cwd: dir })
    .filter((path) => statSync(join(dir, path)).isFile())
    .filter((path, index, all) => all.indexOf(path) === index)
    .toSorted();
}

export function readText(...path: string[]): string {
  return readFileSync(join(...path), 'utf8');
}
