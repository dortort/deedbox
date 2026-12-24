import { createHash } from 'node:crypto';
import { git, readText, report, root } from './lib.ts';

// Hashed, so that the check does not itself put the names in the repository.
const BANNED: ReadonlySet<string> = new Set([
  '06a8d99fc6930dbf',
  'ce4ce65fb3f0e95e',
  '5003b3d32d395a99',
  '9018993ecfdeb46f',
  'f95b50ac30486750',
  'ff3dbd163436a7d7',
]);

export function hashName(name: string): string {
  return createHash('sha256')
    .update(name.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, ''))
    .digest('hex')
    .slice(0, 16);
}

/** Lines with a banned name, written as one word, two words or an identifier. */
export function findNames(text: string, banned: ReadonlySet<string> = BANNED): number[] {
  const words: { word: string; line: number }[] = [];
  text.split('\n').forEach((line, index) => {
    for (const [word] of line.matchAll(/\p{Lu}?\p{Ll}+|\p{Lu}+(?!\p{Ll})/gu)) {
      words.push({ word, line: index + 1 });
    }
  });
  const lines = words.flatMap(({ word, line }, index) => {
    const pair = word + (words[index + 1]?.word ?? '');
    return banned.has(hashName(word)) || banned.has(hashName(pair)) ? [line] : [];
  });
  return [...new Set(lines)];
}

if (import.meta.main) {
  const add = process.argv.indexOf('--hash');
  if (add !== -1) {
    console.log(hashName(process.argv.slice(add + 1).join(' ')));
  } else {
    const files = git(
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      'app',
      'site',
      'registry',
      'extension',
      'docs',
      '*.md',
    )
      .split('\n')
      .filter((file) => /\.(tsx?|css|html|json|md|svg|webmanifest)$/.test(file));
    report(
      'check-names',
      files.flatMap((file) =>
        findNames(readText(root, file)).map(
          (line) => `${file}:${line}: another product's feature name`,
        ),
      ),
      `${files.length} files`,
    );
  }
}
