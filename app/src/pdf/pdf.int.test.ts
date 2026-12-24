import { expect, it, vi } from 'vitest';
import { readPdf, tinyJpeg } from '../../test/pdf.ts';
import type { PdfBlock } from './doc.ts';
import { renderPdf } from './render.ts';

vi.mock('./fonts.ts', () => import('../../test/pdf.ts'));
vi.mock('./draw.ts', () => import('../../test/pdf.ts'));

const read = async (blocks: PdfBlock[], footer?: string) =>
  readPdf(await renderPdf({ title: 'A title', blocks, ...(footer !== undefined && { footer }) }));
const paragraph = (text: string): PdfBlock => ({ kind: 'paragraph', runs: [{ text }] });
const jpeg = new Blob([tinyJpeg], { type: 'image/jpeg' });
const image = (width: number, height: number): PdfBlock => ({
  kind: 'image',
  jpeg,
  width,
  height,
  fullPage: true,
});

it('a heading and its paragraph', async () => {
  const { title, pages } = await read(
    [
      { kind: 'heading', level: 1, text: 'Dear Lola' },
      {
        kind: 'paragraph',
        runs: [
          { text: 'You were ' },
          { text: 'always', bold: true, italic: true },
          { text: ' brave.\nLook ' },
          { text: 'here', link: 'https://example.com/a' },
          { text: '.' },
        ],
      },
    ],
    'Letter to Lola',
  );
  expect(title).toBe('A title');
  expect(pages).toHaveLength(1);
  expect(pages[0]).toMatchObject({ width: 595, height: 842, images: 0 });
  expect(pages[0]?.text).toMatch(/Dear Lola\s*You were always brave\.\s*Look here\./);
  expect(pages[0]?.text).toContain('Letter to Lola');
  expect(pages[0]?.text).toContain('Page 1 of 1');
  expect(pages[0]?.links).toContain('https://example.com/a');
});

it('Greek, Cyrillic and accents as text', async () => {
  const { pages } = await read([paragraph('Zażółć Ёжик Αθήνα Đặng £5 “so” – …')]);
  expect(pages[0]?.text).toContain('Zażółć Ёжик Αθήνα Đặng £5 “so” – …');
});

it('the contents, with the page of each heading', async () => {
  const { pages } = await read([
    { kind: 'heading', level: 1, text: 'Contents page' },
    { kind: 'contents' },
    { kind: 'pageBreak' },
    { kind: 'heading', level: 1, text: 'People' },
    { kind: 'heading', level: 2, text: 'Sam Rivers' },
    paragraph('Born in 1980'),
    { kind: 'pageBreak' },
    { kind: 'heading', level: 1, text: 'משפחה' },
  ]);
  expect(pages).toHaveLength(3);
  expect(pages[0]?.text.replaceAll(/\s+/g, ' ')).toContain('People 2 Sam Rivers 2 3');
  // The title above them is not one of them.
  expect(pages[0]?.text.match(/Contents page/g)).toHaveLength(1);
  // The heading that has to be drawn stands here and on its own page.
  expect(pages.map(({ images }) => images)).toEqual([1, 0, 1]);
});

it('contents of a document without headings', async () => {
  const { pages } = await read([{ kind: 'contents' }, paragraph('Only this')]);
  expect(pages[0]?.text).toContain('Only this');
});

it('lists', async () => {
  const items = [[{ text: 'First' }], [{ text: 'Second' }]];
  const { pages } = await read([
    { kind: 'list', ordered: false, items },
    { kind: 'list', ordered: true, start: 4, items },
  ]);
  expect(pages[0]?.text.replaceAll(/\s+/g, ' ')).toMatch(/First Second (4\. First|First).*5\./);
});

it('a table that repeats its header and pads short rows', async () => {
  const rows = Array.from({ length: 80 }, (_, i) => [[{ text: `Policy ${i + 1}` }]]);
  const { pages } = await read([{ kind: 'table', header: ['Name', 'Number'], rows }]);
  expect(pages.length).toBeGreaterThan(1);
  for (const { text } of pages) expect(text).toMatch(/Name\s*Number/);
  expect(pages.at(-1)?.text).toContain('Policy 80');
  const plain = await read([
    { kind: 'table', header: [], rows: [[[{ text: 'Colour' }], [{ text: 'Green' }]]] },
    { kind: 'table', header: [], rows: [] },
  ]);
  expect(plain.pages[0]?.text).toMatch(/Colour\s*Green/);
});

it('a QR code with its caption', async () => {
  const { pages } = await read([
    { kind: 'qr', value: 'https://drive.google.com/drive/folders/abc', caption: 'Open the folder' },
  ]);
  expect(pages[0]?.text).toContain('Open the folder');
});

it('images on pages of their own size, between text', async () => {
  const { pages } = await read(
    [
      paragraph('Before'),
      { kind: 'pageBreak' },
      image(1000, 1414),
      image(1600, 800),
      image(500, 500),
      paragraph('After'),
    ],
    'Scan',
  );
  expect(pages.map(({ width, height }) => [width, height])).toEqual([
    [595, 842],
    [595, 842],
    [842, 421],
    [595, 595],
    [595, 842],
  ]);
  expect(pages.map(({ images }) => images)).toEqual([0, 1, 1, 1, 0]);
  expect(pages.map(({ text }) => text.trim() !== '')).toEqual([true, false, false, false, true]);
  expect(pages[4]?.text).toMatch(/After.*Page 5 of 5/s);
});

it('a page break, and none in front of the first page', async () => {
  const { pages } = await read([
    { kind: 'pageBreak' },
    paragraph('One'),
    { kind: 'pageBreak' },
    { kind: 'heading', level: 2, text: 'Two' },
    { kind: 'pageBreak' },
  ]);
  expect(pages.map(({ text }) => /One|Two/.exec(text)?.[0])).toEqual(['One', 'Two']);
});

it('a heading does not stay behind when its paragraph moves on', async () => {
  for (let count = 26; count < 34; count++) {
    const { pages } = await read([
      ...Array.from({ length: count }, (_, i) => paragraph(`Line ${i}`)),
      { kind: 'heading', level: 2, text: 'Health' },
      paragraph('Allergic to penicillin. '.repeat(8)),
    ]);
    const at = (word: string) => pages.findIndex(({ text }) => text.includes(word));
    expect(at('Health')).toBe(at('Allergic'));
  }
});

it('a document with nothing in it is still one', async () => {
  expect((await read([])).pages).toHaveLength(1);
});

it('stops when it is told to', async () => {
  const abort = new AbortController();
  abort.abort();
  const making = renderPdf({ title: '', blocks: [] }, abort.signal);
  await expect(making).rejects.toThrow(/abort/i);
});
