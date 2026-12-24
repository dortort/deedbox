import { cpSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../lib.ts';

/** `corePath` and `langPath` are this folder. The browser fetches the one core it supports. */
export default async function tesseract(outDir: string): Promise<void> {
  const modules = join(root, 'app/node_modules');
  cpSync(join(modules, 'tesseract.js/dist/worker.min.js'), join(outDir, 'worker.min.js'));
  for (const variant of ['', '-simd', '-relaxedsimd']) {
    const core = `tesseract-core${variant}-lstm.wasm.js`;
    cpSync(join(modules, 'tesseract.js-core', core), join(outDir, core));
  }
  cpSync(
    join(modules, '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'),
    join(outDir, 'eng.traineddata.gz'),
  );
  cpSync(join(import.meta.dirname, 'tesseract-licences.txt'), join(outDir, 'LICENSES.txt'));
}
