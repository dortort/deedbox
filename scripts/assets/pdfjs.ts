import { cpSync } from 'node:fs';
import { basename, join } from 'node:path';
import { root } from '../lib.ts';

/** The worker, and the data files pdf.js fetches by name. The PDF scripting sandbox stays out. */
export default async function pdfjs(outDir: string): Promise<void> {
  const from = join(root, 'app/node_modules/pdfjs-dist');
  cpSync(join(from, 'build/pdf.worker.min.mjs'), join(outDir, 'pdf.worker.min.mjs'));
  cpSync(join(from, 'LICENSE'), join(outDir, 'LICENSE'));
  for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
    cpSync(join(from, folder), join(outDir, folder), {
      recursive: true,
      filter: (path) => !/quickjs/i.test(basename(path)),
    });
  }
}
