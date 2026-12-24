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

/** What the app ships besides npm code. `check:dist` compares this with the folders in the build. */
const ASSETS = `The folders beside this one hold files that are not program code of the packages below. Each folder
has the full licence texts of its files.

fonts: Roboto 3.016. SIL Open Font License 1.1.
pdfjs: the worker of pdf.js. Apache License 2.0.
pdfjs/cmaps: character maps by Adobe. BSD 3-Clause.
pdfjs/iccs: a colour profile. CC0 1.0.
pdfjs/standard_fonts: Foxit fonts from PDFium, BSD 3-Clause, and Liberation Sans 1.07.4, GNU General
  Public License 2 with the exceptions of the Liberation licence. The source of Liberation Sans:
  https://github.com/liberationfonts/liberation-1.7-fonts/tree/dbeb786b4ede1eaec2ec5cb8d3b75d21641e2a35
pdfjs/wasm: OpenJPEG, BSD 2-Clause; the JBIG2 decoder of PDFium, BSD 3-Clause; qcms, MIT.
potion: potion-base-8M, a language model by Minish Lab. MIT.
tesseract: Tesseract, tesseract.js and English language data. Apache License 2.0. The other libraries
  inside have licences of their own. This software is based in part on the work of the Independent
  JPEG Group.
webllm: WebLLM and the compiled operations of its model. Apache License 2.0.`;

/** The licences of everything the app ships, as `notices.txt`. */
export default async function notices(outDir: string): Promise<void> {
  const json = execFileSync(
    'pnpm',
    ['--filter', '@deedbox/app', 'licenses', 'list', '--prod', '--json'],
    { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 },
  );
  const packages = Object.values<Listed[]>(JSON.parse(json))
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
    });
  const text = [ASSETS, ...packages].join(`\n\n${'-'.repeat(80)}\n\n`);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'notices.txt'), `${text}\n`);
}
