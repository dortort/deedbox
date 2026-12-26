import { cpSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../lib.ts';

/** Roboto 3.016 is under the SIL Open Font License 1.1. Older versions were under another one. */
export default async function fonts(outDir: string): Promise<void> {
  const from = join(root, 'app/node_modules/pdfmake/fonts/Roboto');
  for (const style of ['Regular', 'Medium', 'Italic', 'MediumItalic']) {
    cpSync(join(from, `Roboto-${style}.ttf`), join(outDir, `Roboto-${style}.ttf`));
  }
  cpSync(join(import.meta.dirname, 'roboto-ofl.txt'), join(outDir, 'OFL.txt'));
}
