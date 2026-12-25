import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { readText, root, walk } from '../scripts/lib.ts';
import { ICON_SIZES, manifest } from './manifest.ts';

const source = import.meta.dirname;
const modules = join(root, 'app/node_modules');
/** One date for every build, so that the archive depends on nothing but its content. */
const DATE = new Date(2000, 0, 1);

interface ZipEntry {
  name: string;
  input: Uint8Array;
  lastModified: Date;
}

/** Writes the extension into `<dir>/extension`, for "Load unpacked", and as `deedbox-extension.zip`. */
export async function buildExtension(dir: string, version: string): Promise<void> {
  const out = join(dir, 'extension');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'icons'), { recursive: true });
  await build({
    configFile: false,
    root: source,
    base: './',
    publicDir: false,
    logLevel: 'warn',
    oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
    // The app has the packages. The popup shares its buttons, colours and messages.
    resolve: { alias: { preact: join(modules, 'preact') } },
    build: {
      outDir: out,
      emptyOutDir: false,
      target: 'chrome123',
      modulePreload: false,
      rolldownOptions: {
        input: [join(source, 'popup.html'), join(source, 'background.ts')],
        output: { entryFileNames: '[name].js', chunkFileNames: '[name].js' },
      },
    },
  });
  const key = readText(source, 'key.pub');
  writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest(key, version), null, 2)}\n`);
  for (const size of ICON_SIZES) {
    cpSync(join(source, `icons/${size}.png`), join(out, `icons/${size}.png`));
  }
  cpSync(join(root, 'LICENSE'), join(out, 'LICENSE'));
  const notices = ['preact', '@preact/signals'].map(
    (name) => `${name}\n\n${readText(modules, name, 'LICENSE').trim()}\n`,
  );
  writeFileSync(join(out, 'NOTICES'), notices.join('\n'));

  const { downloadZip } = (await import(join(modules, 'client-zip/index.js'))) as {
    downloadZip: (entries: ZipEntry[]) => Response;
  };
  const entries = walk(out).map((name) => ({
    name,
    input: readFileSync(join(out, name)),
    lastModified: DATE,
  }));
  const zip = await downloadZip(entries).arrayBuffer();
  writeFileSync(join(dir, 'deedbox-extension.zip'), new Uint8Array(zip));
}
