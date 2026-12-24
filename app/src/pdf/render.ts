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

/** Between 0 and 1. */
type Progress = (fraction: number) => void;

/** A test in Node has no workers. */
async function typesetter() {
  if (import.meta.env.SSR) return (await import('./typeset.ts')).typeset;
  return (await import('./typesetInWorker.ts')).typesetInWorker;
}

/** Everything the app writes as a PDF. The library behind it comes with the first use. */
export async function renderPdf(
  doc: PdfDoc,
  signal?: AbortSignal,
  onProgress: Progress = () => {},
): Promise<Blob> {
  const [typeset, fonts] = await Promise.all([typesetter(), loadFonts()]);
  signal?.throwIfAborted();
  const tools = { covers: coverageOfAll(fonts), draw: drawText };
  const plan = await definePdf(doc, tools, signal);
  const pdf = await typeset({ plan, fonts }, onProgress, signal);
  signal?.throwIfAborted();
  return new Blob([pdf], { type: 'application/pdf' });
}
