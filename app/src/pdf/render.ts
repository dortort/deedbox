import { coverageOf } from './coverage.ts';
import { definePdf } from './definition.ts';
import type { PdfDoc } from './doc.ts';
import { drawText } from './draw.ts';
import { loadFonts } from './fonts.ts';
import type { Fonts } from './fonts.ts';

export type { PdfBlock, PdfDoc, PdfRun } from './doc.ts';

/** Kept, because reading the tables of a font takes longer than a short document. */
let known: { fonts: Fonts; covers: (text: string) => boolean } | null = null;

function coverageOfAll(fonts: Fonts): (text: string) => boolean {
  if (known?.fonts === fonts) return known.covers;
  const styles = Object.values(fonts).map(coverageOf);
  const answers = new Map<number, boolean>();
  const has = (character: string) => {
    const code = character.codePointAt(0) ?? 0;
    const answer = answers.get(code) ?? styles.every((style) => style(code));
    answers.set(code, answer);
    return answer;
  };
  const covers = (text: string) => Array.from(text).every((c) => /[\t\r]/.test(c) || has(c));
  known = { fonts, covers };
  return covers;
}

/** Everything the app writes as a PDF. The library behind it comes with the first use. */
export async function renderPdf(doc: PdfDoc, signal?: AbortSignal): Promise<Blob> {
  const [{ default: pdfMake }, fonts] = await Promise.all([import('pdfmake'), loadFonts()]);
  signal?.throwIfAborted();
  // Nothing in a document is an address of something to load.
  pdfMake.setUrlAccessPolicy(() => false);
  pdfMake.setFonts({ Roboto: fonts });
  const tools = { covers: coverageOfAll(fonts), draw: drawText };
  const definition = await definePdf(doc, tools, signal);
  const bytes = await pdfMake.createPdf(definition).getBuffer();
  signal?.throwIfAborted();
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
}
