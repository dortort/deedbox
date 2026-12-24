import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pdfMake from 'pdfmake';
import type { DrawText } from '../src/pdf/draw.ts';
import type { Fonts } from '../src/pdf/fonts.ts';

const FOLDER = join(import.meta.dirname, '../node_modules/pdfmake/fonts/Roboto');

/** The smallest picture there is, 1 by 1 pixel. */
export const tinyJpeg = Uint8Array.from(
  atob(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJ' +
      'DRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=',
  ),
  (c) => c.charCodeAt(0),
);

const font = async (style: string) =>
  new Uint8Array(await readFile(join(FOLDER, `Roboto-${style}.ttf`)));

let fonts: Promise<Fonts> | undefined;

/** Node has no address to load them from: `vi.mock('.../pdf/fonts.ts', () => import('.../test/pdf.ts'))`. */
export function loadFonts(): Promise<Fonts> {
  // Or it warns that nobody has decided about it.
  pdfMake.setLocalAccessPolicy(() => false);
  fonts ??= (async () => ({
    normal: await font('Regular'),
    bold: await font('Medium'),
    italics: await font('Italic'),
    bolditalics: await font('MediumItalic'),
  }))();
  return fonts;
}

/** Nor has it a canvas: `vi.mock('.../pdf/draw.ts', () => import('.../test/pdf.ts'))`. */
export const drawText: DrawText = async (_, { size, width }) => [
  { jpeg: tinyJpeg, width: width / 2, height: size * 1.6, align: 'right' },
];

export interface ReadPage {
  width: number;
  height: number;
  text: string;
  images: number;
  links: string[];
}

/** What a reader finds in a PDF, by page. */
export async function readPdf(file: Blob): Promise<{ title: string; pages: ReadPage[] }> {
  const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await getDocument({ data: await file.arrayBuffer(), verbosity: 0 }).promise;
  const { info } = await pdf.getMetadata();
  const pages: ReadPage[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const { width, height } = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    const { fnArray } = await page.getOperatorList();
    const annotations = (await page.getAnnotations()) as { url?: string }[];
    pages.push({
      width: Math.round(width),
      height: Math.round(height),
      text: items
        .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
        .join(''),
      images: fnArray.filter((fn) => fn === OPS.paintImageXObject).length,
      links: annotations.flatMap(({ url }) => (url ? [url] : [])),
    });
  }
  await pdf.loadingTask.destroy();
  return { title: (info as { Title?: string }).Title ?? '', pages };
}
