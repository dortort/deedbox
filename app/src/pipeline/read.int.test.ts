import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import tesseract from 'tesseract.js';
import { expect, it } from 'vitest';
import { drawnPdf, samplePdf, textAt } from '../preview/testing.ts';
import { textOfPage } from '../preview/text.ts';
import { createOcr } from './ocr.ts';
import { officeText } from './office.ts';
import { createReader } from './read.ts';

const require = createRequire(import.meta.url);
const language = dirname(
  require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'),
);

/** The real libraries. Only the drawing of a page needs a browser. */
const read = createReader<Uint8Array>({
  async openPdf(file) {
    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await getDocument({ data, verbosity: 0 }).promise;
    return {
      count: pdf.numPages,
      text: async (n) => textOfPage(await pdf.getPage(n)),
      picture: () => Promise.reject(new Error('no page here is a picture')),
      close: () => void pdf.loadingTask.destroy(),
    };
  },
  draw: async (file) => new Uint8Array(await file.arrayBuffer()),
  recognise: createOcr(async () => {
    const worker = await tesseract.createWorker('eng', 1, {
      langPath: language,
      cacheMethod: 'none',
    });
    return {
      recognise: async (picture) =>
        (await worker.recognize(Buffer.from(picture), { rotateAuto: true })).data.text,
      end: () => void worker.terminate(),
    };
  }),
  office: ({ file, kind, maxBytes }) => officeText(file, kind, maxBytes),
});
const { signal } = new AbortController();
const pdf = (bytes: Uint8Array<ArrayBuffer>) =>
  read(new Blob([bytes]), 'application/pdf', { signal });

it('reads the text of a PDF in the order of the page', async () => {
  const letter = { title: 'Policy schedule', lines: ['Fire and escape of wa-', 'ter (all rooms)'] };
  // All labels, then all values, as many forms have them.
  const form = [
    textAt(64, 700, 'Policy number'),
    textAt(64, 680, 'Yearly premium in pounds'),
    textAt(300, 700, 'HX-20481'),
    textAt(300, 680, '318.40'),
  ].join('\n');
  // Lies on its side in the file, and stands upright once the viewer has turned the page.
  const turned =
    'BT /F1 12 Tf 0 1 -1 0 100 64 Tm 20 TL (Lease of 14 Mill Lane, Ashford) Tj T* (from 1 May 2027) Tj ET';
  const { pages, truncated } = await pdf(samplePdf([letter]));
  expect(truncated).toBe(false);
  expect(pages).toEqual([
    { n: 1, from: 'text', text: 'Policy schedule\nFire and escape of water (all rooms)' },
  ]);
  const drawn = await pdf(drawnPdf([{ content: form }, { content: turned, rotate: 90 }]));
  expect(drawn.pages.map(({ text }) => text)).toEqual([
    'Policy number HX-20481\nYearly premium in pounds 318.40',
    'Lease of 14 Mill Lane, Ashford\nfrom 1 May 2027',
  ]);
});

it('reads the photo of a letter', { timeout: 60_000 }, async () => {
  const path = join(import.meta.dirname, '../../../e2e/fixtures/scans/letter.jpg');
  const found = await read(new Blob([readFileSync(path)]), 'image/jpeg', { signal });
  expect(found.truncated).toBe(false);
  expect(found.pages).toHaveLength(1);
  const [page] = found.pages;
  expect(page?.from).toBe('ocr');
  expect(page?.text).toContain('Harbour Mutual Insurance');
  expect(page?.text).toMatch(/Policy number\s+HM-7731902/);
  expect(page?.text).toMatch(/Period of cover\s+12 March 2027 to 11 March 2028/);
});
