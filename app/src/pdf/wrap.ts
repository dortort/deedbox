import type { PdfRun } from './doc.ts';

export type Measure = (run: PdfRun, text: string) => number;

const words = new Intl.Segmenter(undefined, { granularity: 'word' });
const characters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const split = (by: Intl.Segmenter, text: string) =>
  Array.from(by.segment(text), ({ segment }) => segment);

const isSpace = (text: string) => /^\s+$/u.test(text);
const CLOSING = /^[\p{Pe}\p{Pf}\p{Po}]+$/u;

/** Where a line may end. Punctuation stays with the word before it. */
function pieces(text: string): string[] {
  return split(words, text).reduce<string[]>((found, piece) => {
    const last = found.at(-1);
    if (last !== undefined && CLOSING.test(piece) && !isSpace(last)) {
      return [...found.slice(0, -1), last + piece];
    }
    return [...found, piece];
  }, []);
}

/** Breaks text into lines as a browser would, for text that is drawn line by line. */
export function wrapRuns(runs: readonly PdfRun[], width: number, measure: Measure): PdfRun[][] {
  const lines: PdfRun[][] = [];
  let line: PdfRun[] = [];
  let used = 0;
  const end = () => {
    lines.push(trimmed(line));
    line = [];
    used = 0;
  };
  const add = (run: PdfRun, text: string, size: number) => {
    const last = line.at(-1);
    if (last && sameStyle(last, run)) line[line.length - 1] = { ...last, text: last.text + text };
    else line.push({ ...run, text });
    used += size;
  };
  for (const run of runs) {
    for (const piece of pieces(run.text)) {
      const size = measure(run, piece);
      if (isSpace(piece)) {
        // One that no longer fits hangs over the edge, where nobody sees it.
        if (line.length > 0) add(run, piece, size);
        continue;
      }
      if (used + size > width && line.length > 0) end();
      if (size <= width) {
        add(run, piece, size);
        continue;
      }
      for (const character of split(characters, piece)) {
        const own = measure(run, character);
        if (used + own > width && line.length > 0) end();
        add(run, character, own);
      }
    }
  }
  if (line.length > 0) end();
  return lines;
}

function sameStyle(a: PdfRun, b: PdfRun): boolean {
  return a.bold === b.bold && a.italic === b.italic && a.link === b.link;
}

function trimmed(line: PdfRun[]): PdfRun[] {
  const last = line.at(-1);
  if (!last) return line;
  return [...line.slice(0, -1), { ...last, text: last.text.trimEnd() }];
}

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Nko}\p{Script=Syriac}\p{Script=Thaana}]/u;

/** By the first letter that has a direction, as in a browser with `dir="auto"`. */
export function isRightToLeft(text: string): boolean {
  return RTL.test(/\p{L}/u.exec(text)?.[0] ?? '');
}
