import { globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { build } from 'vite';
import { buildExtension } from '../extension/build.ts';
import { buildSite } from '../site/build.ts';
import { FULL_BUILD, applyEnv } from './env.ts';
import { readText, root, sri, walk } from './lib.ts';
import { releaseNotes } from './release.ts';

type Asset = (outDir: string, cacheDir: string) => Promise<void>;

interface Chunk {
  file: string;
  isEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
  css?: string[];
}

/** What the app needs to start: the entry, what it loads at once, and their static imports. */
export function shellFiles(manifest: Readonly<Record<string, Chunk>>): string[] {
  const seen = new Set<string>();
  const files = new Set<string>();
  const add = (key: string) => {
    const chunk = manifest[key];
    if (!chunk || seen.has(key)) return;
    seen.add(key);
    for (const file of [chunk.file, ...(chunk.css ?? [])]) files.add(file);
    chunk.imports?.forEach(add);
  };
  for (const [key, chunk] of Object.entries(manifest)) {
    if (!chunk.isEntry) continue;
    add(key);
    chunk.dynamicImports?.forEach(add);
  }
  return [...files];
}

async function buildAssets(appDir: string): Promise<void> {
  const cacheDir = join(root, '.cache/assets');
  mkdirSync(cacheDir, { recursive: true });
  const scripts = globSync('scripts/assets/*.ts', { cwd: root })
    .filter((file) => !file.endsWith('.test.ts'))
    .toSorted();
  for (const file of scripts) {
    const module = (await import(join(root, file))) as { default: Asset };
    await module.default(join(appDir, 'vendor', basename(file, '.ts')), cacheDir);
  }
}

async function buildServiceWorker(appDir: string): Promise<void> {
  const manifestFile = join(appDir, '.vite/manifest.json');
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Record<string, Chunk>;
  rmSync(dirname(manifestFile), { recursive: true });
  const files = walk(appDir);
  const shell = new Set([
    'index.html',
    ...shellFiles(manifest),
    ...files.filter((file) => /^(icon.*|manifest)\.(svg|png|webmanifest)$/.test(file)),
    ...files.filter((file) => file.startsWith('assets/') && file.endsWith('.css')),
  ]);
  const list = (names: string[]) =>
    JSON.stringify(
      names.map((name) => [
        `/app/${name === 'index.html' ? '' : name}`,
        sri(readFileSync(join(appDir, name))),
      ]),
    );
  await build({
    configFile: false,
    root: join(root, 'app'),
    publicDir: false,
    logLevel: 'warn',
    define: {
      SHELL_FILES: list(files.filter((file) => shell.has(file))),
      FILES_ON_USE: list(files.filter((file) => !shell.has(file))),
    },
    build: {
      outDir: appDir,
      emptyOutDir: false,
      target: 'baseline-widely-available',
      rolldownOptions: {
        input: join(root, 'app/src/sw.ts'),
        output: { format: 'iife', entryFileNames: 'sw.js' },
      },
    },
  });
}

async function buildApp(outDir: string): Promise<void> {
  const appDir = join(outDir, 'app');
  await build({ root: join(root, 'app'), logLevel: 'warn', build: { outDir: appDir } });
  await buildAssets(appDir);
  await buildServiceWorker(appDir);
}

async function buildMeta(): Promise<void> {
  const meta = join(root, 'dist-meta');
  rmSync(meta, { recursive: true, force: true });
  mkdirSync(meta);
  const version = process.env['VITE_VERSION'] ?? '';
  await buildExtension(meta, version);
  if (!/^v\d+\.\d+\.\d+$/.test(version)) return;
  writeFileSync(join(meta, 'notes.md'), releaseNotes(readText(root, 'CHANGELOG.md'), version));
}

if (import.meta.main) {
  const full = process.argv.includes('--full');
  applyEnv(full ? FULL_BUILD : {});
  const outDir = join(root, full ? 'dist-full' : 'dist');
  rmSync(outDir, { recursive: true, force: true });
  await buildApp(outDir);
  if (!full) {
    await buildSite(outDir);
    await buildMeta();
  }
}
