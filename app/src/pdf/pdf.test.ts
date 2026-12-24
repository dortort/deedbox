import type { ContentText } from 'pdfmake/interfaces';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadFonts } from '../../test/pdf.ts';
import { coverageOf } from './coverage.ts';
import type { Coverage } from './coverage.ts';
import { columnWidths, definePdf } from './definition.ts';
import type { PdfBlock, PdfRun } from './doc.ts';
import type { DrawText } from './draw.ts';
import { isRightToLeft, wrapRuns } from './wrap.ts';

let covers: Coverage;
beforeAll(async () => {
  covers = coverageOf((await loadFonts()).normal);
});
const has = (text: string) => Array.from(text).map((c) => covers(c.codePointAt(0) ?? 0));

describe('the letters of the font', () => {
  it('has Latin, Greek and Cyrillic', () => {
    expect(has('Aé ñŁőĐ“–€Ωж')).not.toContain(false);
  });
  it('has no Hebrew, Arabic, Chinese or emoji', () => {
    expect(has('שلا漢🌻')).not.toContain(true);
  });
});

describe('the definition', () => {
  const draw = vi.fn<DrawText>(async () => [
    { jpeg: new Uint8Array(), width: 90, height: 18, align: 'right' },
    { jpeg: new Uint8Array(), width: 40, height: 18, align: 'right' },
  ]);
  const define = async (blocks: PdfBlock[]) => {
    draw.mockClear();
    const tools = { covers: (text: string) => !has(text).includes(false), draw };
    const { definition } = await definePdf({ title: 'T', blocks }, tools);
    return definition.content as { section: { stack: { stack: ContentText[] }[] }[] }[];
  };
  const linesOf = async (runs: PdfRun[]) =>
    (await define([{ kind: 'paragraph', runs }]))[0]?.section[0]?.stack[0]?.stack ?? [];

  it('keeps the style and the links of text', async () => {
    const [text] = await linesOf([
      { text: 'a', bold: true },
      { text: 'b', italic: true, link: 'https://example.com/' },
    ]);
    expect(text?.text).toMatchObject([
      { text: 'a', bold: true },
      { text: 'b', italics: true, link: 'https://example.com/' },
    ]);
    expect(draw).not.toHaveBeenCalled();
  });

  it('has a line with letters outside the font drawn, and only that line', async () => {
    const found = await linesOf([
      { text: 'Dear Noa,\n' },
      { text: 'שלום', bold: true, link: 'https://example.com/' },
      { text: '\nWith love' },
    ]);
    expect(draw).toHaveBeenCalledTimes(1);
    expect(draw.mock.calls[0]?.[0]).toMatchObject([{ text: 'שלום', bold: true }]);
    expect(found).toMatchObject([
      { text: [{ text: 'Dear Noa,' }] },
      { width: 90, alignment: 'right', link: 'https://example.com/' },
      { width: 40, alignment: 'right', link: 'https://example.com/' },
      { text: [{ text: 'With love' }] },
    ]);
  });

  it('has Arabic drawn wherever it stands', async () => {
    const run = [{ text: 'مرحبا' }];
    await define([
      { kind: 'heading', level: 1, text: 'مرحبا' },
      { kind: 'list', ordered: false, items: [run] },
      { kind: 'table', header: ['مرحبا'], rows: [[run]] },
      { kind: 'qr', value: 'x', caption: 'مرحبا' },
    ]);
    expect(draw).toHaveBeenCalledTimes(5);
    const widths = draw.mock.calls.map(([, { width }]) => Math.round(width));
    expect(widths).toEqual([483, 465, 471, 471, 483]);
  });

  it('writes composed letters, which the font has', async () => {
    const [text] = await linesOf([{ text: 'cafe\u0301' }]);
    expect(text?.text).toMatchObject([{ text: 'caf\u00e9' }]);
  });

  it('gives longer columns more room, within limits', () => {
    const [a = 0, b = 0] = columnWidths([['Sam', 'x'.repeat(300)]], 2);
    expect(b / a).toBeCloseTo(5);
    expect(a + b).toBeCloseTo(595.28 - 112 - 24);
  });
});

describe('lines for the canvas', () => {
  const wrap = (runs: PdfRun[], width: number) =>
    wrapRuns(runs, width, (_, text) => text.length).map((line) =>
      line.map(({ text }) => text).join('|'),
    );
  it('break between words and keep punctuation with them', () => {
    expect(wrap([{ text: 'one two, three' }], 8)).toEqual(['one two,', 'three']);
  });
  it('break a word that is longer than a line', () => {
    expect(wrap([{ text: 'to abcdefgh' }], 4)).toEqual(['to', 'abcd', 'efgh']);
  });
  it('break Chinese, which has no spaces', () => {
    expect(wrap([{ text: '我们是家人' }], 3).every((line) => line.length <= 3)).toBe(true);
  });
  it('keep the runs apart that look different', () => {
    expect(wrap([{ text: 'a ' }, { text: 'b', bold: true }, { text: ' c' }], 9)).toEqual([
      'a |b| c',
    ]);
  });
  it('run from the right when the first letter does', () => {
    expect(['1. שלום Sam', 'مرحبا', 'Sam שלום', '…'].map(isRightToLeft)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});
