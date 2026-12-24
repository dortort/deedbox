import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentError } from '../preview/problem.ts';
import { MAX_CHARS, MAX_OCR_PAGES, MAX_PAGES, createReader } from './read.ts';
import type { ReadTools } from './read.ts';

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));

const LONG = 'Policy number HX-20481 of Sam Rivers, Ashford';
const PDF = 'application/pdf';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** A browser in which the picture of a page is its number. */
function setup(texts: string[] = [], o: Partial<ReadTools<number>> = {}) {
  const close = vi.fn();
  const recognise = vi.fn(async (picture: number) => `read from\npicture ${picture}`);
  const tools: ReadTools<number> = {
    openPdf: async () => ({
      count: texts.length,
      text: async (n) => texts[n - 1] ?? '',
      picture: async (n) => n,
      close,
    }),
    draw: async () => 7,
    recognise,
    office: async () => ({ pages: ['one', 'two'], isCut: false }),
    ...o,
  };
  const read = createReader(tools);
  const { signal } = new AbortController();
  return {
    close,
    recognise,
    read: (mime: string, content: BlobPart = '', onProgress = vi.fn()) =>
      read(new Blob([content]), mime, { signal, onProgress }),
    reader: read,
  };
}

describe('a PDF', () => {
  it('has only those pages recognised that hold less than 32 characters', async () => {
    const spaced = 'Page   2   '.repeat(3);
    const { read, close, recognise } = setup([LONG, spaced, 'a'.repeat(32), '']);
    const onProgress = vi.fn();
    expect(await read(PDF, '', onProgress)).toEqual({
      pages: [
        { n: 1, text: LONG, from: 'text' },
        { n: 2, text: 'read from\npicture 2', from: 'ocr' },
        { n: 3, text: 'a'.repeat(32), from: 'text' },
        { n: 4, text: 'read from\npicture 4', from: 'ocr' },
      ],
      truncated: false,
    });
    expect(recognise).toHaveBeenCalledTimes(2);
    expect(onProgress.mock.calls).toEqual([1, 2, 3, 4].map((n) => [n, 4]));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('is recognised where its font gives no letters', async () => {
    const { read } = setup(['\uE001\uFFFD\u0003'.repeat(40)]);
    expect((await read(PDF)).pages[0]?.from).toBe('ocr');
  });

  it('keeps its own short text when its picture says no more', async () => {
    const { read } = setup(['Schedule of cover'], { recognise: async () => 'Sched' });
    expect((await read(PDF)).pages).toEqual([{ n: 1, text: 'Schedule of cover', from: 'text' }]);
  });

  it('is read up to the limits, and says so', async () => {
    const long = setup(Array.from({ length: MAX_PAGES + 1 }, () => LONG));
    const read = await long.read(PDF);
    expect(read.pages).toHaveLength(MAX_PAGES);
    expect(read.truncated).toBe(true);

    const exact = setup(Array.from({ length: MAX_OCR_PAGES }, () => ''));
    expect((await exact.read(PDF)).truncated).toBe(false);

    const scans = setup([...Array.from({ length: MAX_OCR_PAGES }, () => ''), LONG, 'stamp']);
    const { pages, truncated } = await scans.read(PDF);
    expect(scans.recognise).toHaveBeenCalledTimes(MAX_OCR_PAGES);
    expect(pages.slice(-2)).toEqual([
      { n: 21, text: LONG, from: 'text' },
      { n: 22, text: 'stamp', from: 'text' },
    ]);
    expect(truncated).toBe(true);
  });

  it('stops before the next page when nobody wants it any more', async () => {
    const abort = new AbortController();
    const asked: number[] = [];
    const { reader, close } = setup([], {
      openPdf: async () => ({
        count: 3,
        text: async (n) => {
          asked.push(n);
          if (n === 2) abort.abort('enough');
          return LONG;
        },
        picture: async (n) => n,
        close: () => close(),
      }),
    });
    const read = reader(new Blob(), PDF, { signal: abort.signal });
    await expect(read).rejects.toBe('enough');
    expect(asked).toEqual([1, 2]);
    expect(close).toHaveBeenCalledTimes(1);
    await expect(reader(new Blob(), PDF, { signal: abort.signal })).rejects.toBe('enough');
  });

  it('tells why it cannot be read', async () => {
    const failing = (error: Error) => {
      const openPdf = vi.fn<ReadTools<number>['openPdf']>().mockRejectedValue(error);
      return setup([], { openPdf });
    };
    const locked = failing(new DocumentError('password'));
    await expect(locked.read(PDF)).rejects.toMatchObject({ problem: 'password' });
    const odd = failing(new TypeError('no such object'));
    await expect(odd.read(PDF)).rejects.toMatchObject({ problem: 'broken' });
  });
});

it('a picture is recognised, unless this browser cannot show it', async () => {
  const { read } = setup();
  expect(await read('image/jpeg')).toEqual({
    pages: [{ n: 1, text: 'read from\npicture 7', from: 'ocr' }],
    truncated: false,
  });
  const nothing = { pages: [], truncated: false };
  expect(await setup([], { draw: async () => null }).read('image/heic')).toEqual(nothing);
  expect(await read('image/svg+xml')).toEqual(nothing);
});

describe('plain text', () => {
  const text = async (content: BlobPart) =>
    (await setup().read('text/csv; charset=x', content)).pages;

  it('is one page, in the encodings that office programs write', async () => {
    const page = [{ n: 1, text: 'Café\nÉté', from: 'text' }];
    expect(await text('\uFEFFCafé\r\nÉté\r\n')).toEqual(page);
    const utf16 = Uint16Array.from('\uFEFFCafé\nÉté', (letter) => letter.charCodeAt(0));
    expect(await text(utf16)).toEqual(page);
    const swapped = new Uint8Array(utf16.buffer.slice(0));
    new Uint16Array(swapped.buffer).forEach((unit, i, all) => {
      all[i] = ((unit & 0xff) << 8) | (unit >> 8);
    });
    expect(await text(swapped)).toEqual(page);
    expect(await text(Uint8Array.from('Café\nÉté', (c) => c.charCodeAt(0)))).toEqual(page);
  });

  it('is cut at the limit, even within a letter', async () => {
    const { pages, truncated } = await setup().read('text/plain', `x${'é'.repeat(MAX_CHARS)}`);
    expect(truncated).toBe(true);
    expect(pages[0]?.text).toBe(`x${'é'.repeat(MAX_CHARS / 2 - 1)}`);
  });
});

describe('an office file', () => {
  const read = (pages: string[], isCut = false) =>
    setup([], { office: async () => ({ pages, isCut }) }).read(DOCX);

  it('has a page for each of its parts', async () => {
    expect(await read(['one', 'two'])).toEqual({
      pages: [
        { n: 1, text: 'one', from: 'text' },
        { n: 2, text: 'two', from: 'text' },
      ],
      truncated: false,
    });
  });

  it('is read up to the limits, and says so', async () => {
    expect((await read(['one'], true)).truncated).toBe(true);
    const many = await read(Array.from({ length: MAX_PAGES + 1 }, () => 'x'));
    expect([many.pages.length, many.truncated]).toEqual([MAX_PAGES, true]);
    const half = 'x'.repeat(MAX_CHARS / 2);
    expect((await read([half, half])).truncated).toBe(false);
    const long = await read([half, `${half}y`, 'z']);
    expect(long.pages.map(({ text }) => text.length)).toEqual([MAX_CHARS / 2, MAX_CHARS / 2]);
    expect(long.truncated).toBe(true);
  });
});

it('leaves a file of more than 50 MB alone and says so, and one of another kind without a word', async () => {
  const { reader } = setup([LONG]);
  const huge = { size: 50 * 1024 ** 2 + 1 } as Blob;
  const { signal } = new AbortController();
  expect(await reader(huge, PDF, { signal })).toEqual({ pages: [], truncated: true });
  expect(await reader(huge, 'video/mp4', { signal })).toEqual({ pages: [], truncated: false });
});
