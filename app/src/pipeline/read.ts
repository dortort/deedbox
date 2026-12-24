import { DocumentError } from '../preview/problem.ts';
import { previewKind } from '../preview/kind.ts';
import { joinLines } from '../preview/text.ts';
import { officeKind } from './office.ts';
import type { OfficeRequest, OfficeText } from './office.ts';
import type { Recognise } from './ocr.ts';
import { browserTools } from './readBrowser.ts';
import type { DocText, ReadDocument } from './types.ts';

const MAX_BYTES = 50 * 1024 ** 2;
export const MAX_PAGES = 200;
export const MAX_OCR_PAGES = 20;
/** For what has no pages, or pages of any length: about as much as fits on `MAX_PAGES`. */
export const MAX_CHARS = 1_000_000;

/** A page with less text than this is a picture, perhaps with a stamp or a page number on it. */
const MIN_TEXT_CHARS = 32;

export interface PdfPages<Picture> {
  count: number;
  text(n: number): Promise<string>;
  picture(n: number, signal: AbortSignal): Promise<Picture>;
  close(): void;
}

/** What reading needs from the browser. All but `recognise` reject with a `DocumentError`. */
export interface ReadTools<Picture> {
  openPdf(file: Blob): Promise<PdfPages<Picture>>;
  /** Null if the browser cannot show this kind of picture. */
  draw(file: Blob, type: string): Promise<Picture | null>;
  recognise: Recognise<Picture>;
  office(o: OfficeRequest & { signal: AbortSignal }): Promise<OfficeText>;
}

type Page = DocText['pages'][number];
type Options = Parameters<ReadDocument>[2];

const NOTHING: DocText = { pages: [], truncated: false };

/** A font without a table of letters gives characters that mean nothing, so those do not count. */
const countChars = (text: string) => text.match(/[^\s\p{C}\uFFFD]/gu)?.length ?? 0;

async function recognised<Picture>(
  tools: ReadTools<Picture>,
  picture: Picture,
  signal: AbortSignal,
): Promise<string> {
  return joinLines((await tools.recognise(picture, signal)).split('\n'));
}

async function readPdf<Picture>(
  tools: ReadTools<Picture>,
  file: Blob,
  o: Options,
): Promise<DocText> {
  const { signal } = o;
  const pdf = await tools.openPdf(file);
  try {
    const total = Math.min(pdf.count, MAX_PAGES);
    const pages: Page[] = [];
    let pictures = 0;
    for (let n = 1; n <= total; n++) {
      signal.throwIfAborted();
      let page: Page = { n, text: await pdf.text(n), from: 'text' };
      const isPicture = countChars(page.text) < MIN_TEXT_CHARS;
      if (isPicture) pictures += 1;
      if (isPicture && pictures <= MAX_OCR_PAGES) {
        const text = await recognised(tools, await pdf.picture(n, signal), signal);
        if (countChars(text) > countChars(page.text)) page = { n, text, from: 'ocr' };
      }
      pages.push(page);
      o.onProgress?.(n, total);
    }
    return { pages, truncated: pdf.count > total || pictures > MAX_OCR_PAGES };
  } finally {
    pdf.close();
  }
}

async function readImage<Picture>(
  tools: ReadTools<Picture>,
  file: Blob,
  type: string,
  o: Options,
): Promise<DocText> {
  const picture = await tools.draw(file, type);
  if (picture === null) return NOTHING;
  const text = await recognised(tools, picture, o.signal);
  o.onProgress?.(1, 1);
  return { pages: [{ n: 1, text, from: 'ocr' }], truncated: false };
}

function decoded(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    // As a stream, because the limit may have cut the last letter.
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true });
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

async function readText(file: Blob, o: Options): Promise<DocText> {
  const text = decoded(new Uint8Array(await file.slice(0, MAX_CHARS).arrayBuffer()));
  o.onProgress?.(1, 1);
  const page: Page = { n: 1, text: text.replaceAll('\r\n', '\n').trim(), from: 'text' };
  return { pages: [page], truncated: file.size > MAX_CHARS };
}

async function readOffice<Picture>(
  tools: ReadTools<Picture>,
  request: OfficeRequest,
  o: Options,
): Promise<DocText> {
  const found = await tools.office({ ...request, signal: o.signal });
  o.onProgress?.(1, 1);
  const pages: Page[] = [];
  let left = MAX_CHARS;
  for (const [i, text] of found.pages.slice(0, MAX_PAGES).entries()) {
    pages.push({ n: i + 1, text: text.slice(0, left), from: 'text' });
    left -= text.length;
    if (left <= 0) break;
  }
  const truncated = found.isCut || pages.length < found.pages.length || left < 0;
  return { pages, truncated };
}

export function createReader<Picture>(tools: ReadTools<Picture>): ReadDocument {
  async function read(file: Blob, type: string, o: Options): Promise<DocText> {
    const office = officeKind(type);
    // Some browsers draw more kinds than others, such as the photos of an iPhone.
    const isImage = type.startsWith('image/') && type !== 'image/svg+xml';
    const kind = isImage ? 'image' : previewKind(type);
    if (!office && !kind) return NOTHING;
    if (file.size > MAX_BYTES) return { pages: [], truncated: true };
    if (office) {
      const limits = { maxBytes: MAX_BYTES, maxPages: MAX_PAGES, maxChars: MAX_CHARS };
      return readOffice(tools, { file, kind: office, ...limits }, o);
    }
    if (kind === 'pdf') return readPdf(tools, file, o);
    if (kind === 'image') return readImage(tools, file, type, o);
    return readText(file, o);
  }

  return async (file, mime, o) => {
    o.signal.throwIfAborted();
    try {
      return await read(file, mime.split(';')[0]?.trim().toLowerCase() ?? '', o);
    } catch (error) {
      o.signal.throwIfAborted();
      throw error instanceof DocumentError ? error : new DocumentError('broken', error);
    }
  };
}

/**
 * The words of a document, read on this device. Nothing for a kind of file that holds none that
 * Deedbox can read. Rejects with a `DocumentError`, or with the reason of `signal`.
 */
export const readDocument: ReadDocument = createReader(browserTools);
