import { renderPdf } from '../pdf/render.ts';
import type { PdfBlock } from '../pdf/render.ts';
import type { Quad } from './geometry.ts';
import type { PageOptions, PagePicture } from './photo.ts';
import type { Look } from './pixels.ts';
import { pictureOf } from './scanner.ts';

/** For one photo, and for the whole document. Larger files are not read or compared either. */
export const MOST_BYTES = 50 * 1024 * 1024;
/** What the pictures may take of it. The rest is for the PDF around them. */
const PICTURES = 0.95;
/** A sheet of A4 at 300 dots per inch. */
const PAGE_PIXELS = 8_700_000;

export interface SheetPhoto {
  photo: Blob;
  quad: Quad;
  /** Quarter turns to the right. */
  turns: number;
}

type Draw = (photo: Blob, page: PageOptions, signal?: AbortSignal) => Promise<PagePicture>;

/** Makes one PDF from photos of pages. With many pages, each gets less room. */
export async function assemble(
  o: {
    title: string;
    look: Look;
    pages: readonly SheetPhoto[];
    /** Called before each page, which counts from 1. */
    onPage?: (n: number) => void;
  },
  signal?: AbortSignal,
  draw: Draw = pictureOf,
): Promise<Blob> {
  const { title, look, pages, onPage } = o;
  const bytes = Math.floor((MOST_BYTES * PICTURES) / pages.length);
  const blocks: PdfBlock[] = [];
  for (const [i, { photo, quad, turns }] of pages.entries()) {
    onPage?.(i + 1);
    const page = { quad, turns, look, pixels: PAGE_PIXELS, bytes };
    blocks.push({ kind: 'image', fullPage: true, ...(await draw(photo, page, signal)) });
  }
  return renderPdf({ title, blocks }, signal);
}
