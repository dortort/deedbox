import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readText, root } from '../lib.ts';

interface Listed {
  name: string;
  versions: string[];
  paths: string[];
  license: string;
}

/** The licences of everything the app ships, as `notices.txt`. */
export default async function notices(outDir: string): Promise<void> {
  const json = execFileSync(
    'pnpm',
    ['--filter', '@deedbox/app', 'licenses', 'list', '--prod', '--json'],
    { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 },
  );
  const text = Object.values<Listed[]>(JSON.parse(json))
    .flat()
    .filter(({ name }) => !/^@(types|webgpu|napi-rs)\//.test(name))
    .toSorted((a, b) => (a.name < b.name ? -1 : 1))
    .map(({ name, versions, paths, license }) => {
      const texts = paths.slice(0, 1).flatMap((path) =>
        readdirSync(path)
          .filter((file) => /^(licen[cs]e|notice|copyright)/i.test(file))
          .toSorted()
          .map((file) => readText(path, file).trim()),
      );
      return [`${name} ${versions.join(', ')} (${license})`, ...texts].join('\n\n');
    })
    .join(`\n\n${'-'.repeat(80)}\n\n`);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'notices.txt'), `${text}\n`);
}
