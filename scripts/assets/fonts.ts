import { cpSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../lib.ts';

/** The font of every PDF the app makes, with the licence that has to go with it. */
export default async function fonts(outDir: string): Promise<void> {
  const from = join(root, 'app/node_modules/pdfmake/fonts/Roboto');
  for (const style of ['Regular', 'Medium', 'Italic', 'MediumItalic']) {
    cpSync(join(from, `Roboto-${style}.ttf`), join(outDir, `Roboto-${style}.ttf`));
  }
  cpSync(join(import.meta.dirname, 'roboto-licence.txt'), join(outDir, 'licence.txt'));
}
