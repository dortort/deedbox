import type { PDFPageProxy } from 'pdfjs-dist';

type TextContent = Awaited<ReturnType<PDFPageProxy['getTextContent']>>;

/** A piece of text and where it stands on the page as it is seen, turned so that it reads upright. */
export interface TextBox {
  text: string;
  /** Of the text item of pdf.js, which is also that of its element in the text layer. */
  item: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Quarter turns to the right that the text has on the page. */
  turns: number;
  isRightToLeft: boolean;
}

type Matrix = readonly number[];
type Line = TextBox[];

const apply = ([a = 1, b = 0, c = 0, d = 1]: Matrix, x: number, y: number) =>
  [a * x + c * y, b * x + d * y] as const;

const TURN_BACK: readonly Matrix[] = [
  [1, 0, 0, 1],
  [0, -1, 1, 0],
  [-1, 0, 0, -1],
  [0, 1, -1, 0],
];

/** `view` is the transform of the page's viewport, so the rotation of the page is part of it. */
export function boxesOf(content: Pick<TextContent, 'items'>, view: Matrix): TextBox[] {
  const boxes: TextBox[] = [];
  let item = -1;
  for (const found of content.items) {
    if (!('str' in found)) continue;
    item += 1;
    if (found.str.trim() === '') continue;
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = found.transform as number[];
    const along = Math.hypot(a, b) || 1;
    const across = Math.hypot(c, d) || 1;
    const [startX, startY] = apply(view, e, f);
    const [widthX, widthY] = apply(view, (a / along) * found.width, (b / along) * found.width);
    const [upX, upY] = apply(view, (c / across) * found.height, (d / across) * found.height);
    const [directionX, directionY] = apply(view, a, b);
    const turns = (Math.round(Math.atan2(directionY, directionX) / (Math.PI / 2)) + 4) % 4;
    const back = TURN_BACK[turns] ?? [];
    const x = startX + (view[4] ?? 0);
    const y = startY + (view[5] ?? 0);
    const corners = [
      apply(back, x, y),
      apply(back, x + widthX, y + widthY),
      apply(back, x + upX, y + upY),
      apply(back, x + widthX + upX, y + widthY + upY),
    ];
    const xs = corners.map(([left]) => left);
    const ys = corners.map(([, top]) => top);
    boxes.push({
      text: found.str,
      item,
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
      turns,
      isRightToLeft: found.dir === 'rtl',
    });
  }
  return boxes;
}

const middle = ({ top, bottom }: TextBox) => (top + bottom) / 2;
const height = ({ top, bottom }: TextBox) => bottom - top;

/** Lines of the page from the top, whatever order the file has them in: a form often holds all its labels first. */
function linesOf(boxes: readonly TextBox[]): Line[] {
  const lines: Line[] = [];
  for (const box of boxes.toSorted((a, b) => middle(a) - middle(b))) {
    const line = lines.at(-1);
    const [first] = line ?? [];
    const isSame =
      first && middle(box) - middle(first) < Math.min(height(box), height(first)) * 0.5;
    if (line && isSame) line.push(box);
    else lines.push([box]);
  }
  for (const line of lines) {
    const isRightToLeft = line.filter((box) => box.isRightToLeft).length * 2 > line.length;
    line.sort((a, b) => (isRightToLeft ? b.right - a.right : a.left - b.left));
  }
  return lines;
}

/** Shorter text beside a gap is a label and its value, or a table. Those are read across. */
const PROSE_CHARS = 25;
const PROSE_LINES = 3;

function isProse(lines: readonly Line[]): boolean {
  const own = lines.filter((line) => line.length > 0);
  const chars = own.flat().reduce((sum, { text }) => sum + text.trim().length, 0);
  return own.length >= PROSE_LINES && chars / own.length >= PROSE_CHARS;
}

interface Columns {
  from: number;
  to: number;
  left: Line[];
  right: Line[];
}

/**
 * How often one look for columns may compare a box with a strip. Dense pages of real documents need
 * a tenth of it. A page of points or of single letters would need billions, and has no columns.
 */
const MOST_CHECKS = 3_000_000;

interface Budget {
  checks: number;
}

/** The longest run of lines with an empty strip down the page and running text on both sides. */
function findColumns(lines: readonly Line[], budget: Budget): Columns | null {
  const boxes = lines.flat();
  const heights = boxes.map(height).toSorted((a, b) => a - b);
  const strip = (heights[Math.floor(heights.length / 2)] ?? 0) * 0.8;
  let best: Columns | null = null;
  for (const x of new Set(boxes.map(({ left }) => Math.floor(left)))) {
    const isClear = (line: Line) => {
      budget.checks -= line.length;
      return line.every(({ left, right }) => right <= x - strip || left >= x);
    };
    for (let from = 0; from < lines.length; from++) {
      let to = from;
      while (lines[to] && isClear(lines[to] ?? [])) to += 1;
      if (to - from > (best ? best.to - best.from : 0)) {
        const run = lines.slice(from, to);
        const left = run.map((line) => line.filter((box) => box.left < x));
        const right = run.map((line) => line.filter((box) => box.left >= x));
        if (isProse(left) && isProse(right)) best = { from, to, left, right };
      }
      from = to;
    }
    if (budget.checks < 0) return null;
  }
  return best;
}

function inColumns(lines: readonly Line[], budget: Budget): Line[] {
  const columns = findColumns(lines, budget);
  if (!columns) return lines.filter((line) => line.length > 0);
  const { from, to, left, right } = columns;
  return [lines.slice(0, from), left, right, lines.slice(to)].flatMap((part) =>
    inColumns(part, budget),
  );
}

/** Lines in the order a person reads them. Text that stands sideways comes after the rest. */
export function readingOrder(boxes: readonly TextBox[]): Line[] {
  const byTurn = [0, 1, 2, 3].map((turns) => boxes.filter((box) => box.turns === turns));
  const chars = (group: TextBox[]) => group.reduce((sum, { text }) => sum + text.length, 0);
  const budget = { checks: MOST_CHECKS };
  return byTurn
    .toSorted((a, b) => chars(b) - chars(a))
    .flatMap((group) => inColumns(linesOf(group), budget));
}

function textOfLine(line: Line): string {
  let text = '';
  let previous: TextBox | undefined;
  for (const box of line) {
    if (previous) {
      const gap = Math.max(box.left - previous.right, previous.left - box.right);
      if (gap > height(box) * 0.15) text += ' ';
    }
    text += box.text;
    previous = box;
  }
  return text.replaceAll(/\s+/g, ' ').trim();
}

const HYPHEN_AT_END = /(?<=\p{L})[-\u00AD\u2010]$/u;

/** One text of many lines, with words made whole again that a line break had cut. */
export function joinLines(lines: readonly string[]): string {
  const joined: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line === '') continue;
    const last = joined.at(-1) ?? '';
    if (HYPHEN_AT_END.test(last.slice(-3)) && /^\p{Ll}/u.test(line)) {
      joined[joined.length - 1] = last.slice(0, -1) + line;
    } else {
      joined.push(line);
    }
  }
  return joined.join('\n').replaceAll('\u00AD', '');
}

const textBoxes = async (page: PDFPageProxy) =>
  boxesOf(await page.getTextContent(), page.getViewport({ scale: 1 }).transform);

/** The words that a page of a PDF holds as text. */
export async function textOfPage(page: PDFPageProxy): Promise<string> {
  return joinLines(readingOrder(await textBoxes(page)).map(textOfLine));
}

/** Part of the text of one item. */
export interface QuotePart {
  item: number;
  from: number;
  to: number;
}

interface Letter {
  folded: string;
  item: number;
  from: number;
  to: number;
}

/** Only letters and digits count: white space and hyphens differ between a page and its text. */
function lettersOf(text: string, item = 0): Letter[] {
  const letters: Letter[] = [];
  let from = 0;
  for (const letter of text) {
    const to = from + letter.length;
    const folded = letter.normalize('NFKC').toLowerCase();
    if (/[\p{L}\p{M}\p{N}]/u.test(folded)) {
      for (const unit of folded) letters.push({ folded: unit, item, from, to });
    }
    from = to;
  }
  return letters;
}

const spell = (letters: Letter[]) => letters.map(({ folded }) => folded).join('');

/** Where a quote from the text of a page stands among the items of that page. */
export function findQuote(boxes: readonly TextBox[], quote: string): QuotePart[] {
  const wanted = spell(lettersOf(quote));
  if (wanted === '') return [];
  const letters = readingOrder(boxes)
    .flat()
    .flatMap(({ text, item }) => lettersOf(text, item));
  // Letters outside the basic plane take two units, so an index into the string is not one into the list.
  const units = letters.flatMap((letter) =>
    Array.from({ length: letter.folded.length }, () => letter),
  );
  const start = spell(letters).indexOf(wanted);
  if (start < 0) return [];
  const parts: QuotePart[] = [];
  for (const { item, from, to } of units.slice(start, start + wanted.length)) {
    const last = parts.at(-1);
    if (last?.item === item) last.to = to;
    else parts.push({ item, from, to });
  }
  return parts;
}
