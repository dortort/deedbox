import { posix } from 'node:path';
import { git, readText, report, root } from './lib.ts';

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)(['"])([^'"\n]+)\1/g;
const TEST = /\.test\.tsx?$|^app\/test\//;

export function importsOf(source: string): string[] {
  return [...source.matchAll(IMPORT)].map((match) => match[2] ?? '');
}

/** The repository path an import points at, or the bare specifier of a package. */
function resolve(file: string, specifier: string): string {
  if (specifier.startsWith('.')) return posix.join(posix.dirname(file), specifier);
  if (specifier.startsWith('/src/')) return `app${specifier}`;
  return specifier.replace(/^@deedbox\//, '');
}

function featureOf(path: string): string | undefined {
  return /^app\/src\/features\/([^/]+)/.exec(path)?.[1];
}

export function checkFile(file: string, source: string): string[] {
  const from = featureOf(file);
  const problems: string[] = [];
  for (const specifier of importsOf(source)) {
    const target = resolve(file, specifier);
    const to = featureOf(target);
    if (to && from && to !== from) problems.push(`feature "${from}" imports feature "${to}"`);
    if (to && !from) problems.push(`shared code imports feature "${to}"`);
    if (!TEST.test(file) && /^(fake-google|app\/test)(\/|$)/.test(target)) {
      problems.push(`shipped code imports test code "${specifier}"`);
    }
  }
  return problems.map((problem) => `${file}: ${problem}`);
}

if (import.meta.main) {
  const files = git(
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    'app',
    'site',
    'registry',
    'extension',
  )
    .split('\n')
    .filter((file) => /\.tsx?$/.test(file));
  report(
    'check-imports',
    files.flatMap((file) => checkFile(file, readText(root, file))),
    `${files.length} files`,
  );
}
