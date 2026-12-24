import type {
  Content,
  ContentText,
  CustomTableLayout,
  TDocumentDefinitions,
} from 'pdfmake/interfaces';
import type { PdfBlock, PdfDoc, PdfRun } from './doc.ts';
import type { DrawnLine, DrawText } from './draw.ts';
import { t } from './strings.ts';

/** What the definition needs from the fonts and the browser. */
export interface Tools {
  /** Whether the fonts of the document can draw all of a text. */
  covers: (text: string) => boolean;
  draw: DrawText;
}

const PAGE = { width: 595.28, height: 841.89 };
const SIDE = 56;
const WIDTH = PAGE.width - 2 * SIDE;
const CELL = { x: 6, y: 4 };
const MARKER = 18;
const BODY = 11;
const SMALL = 9;
const HEADINGS = { 1: 20, 2: 15, 3: 12 } as const;
const TEXT = '#1a211d';
const MUTED = '#535f58';
const LINK = '#17594a';
const LINE = '#d8dfd9';
/** A paragraph up to this length stays with the heading above it. */
const SHORT = 700;

type Lines = (runs: readonly PdfRun[], o: LineOptions) => Promise<Content[]>;

interface LineOptions {
  size: number;
  width: number;
  bold?: true;
  color?: string;
}

const RULES: CustomTableLayout = {
  hLineWidth: (i) => (i === 0 ? 0 : 0.5),
  vLineWidth: () => 0,
  hLineColor: () => LINE,
  paddingLeft: () => CELL.x,
  paddingRight: () => CELL.x,
  paddingTop: () => CELL.y,
  paddingBottom: () => CELL.y,
};

function splitAtLineFeeds(runs: readonly PdfRun[]): PdfRun[][] {
  const lines: PdfRun[][] = [[]];
  for (const run of runs) {
    for (const [i, text] of run.text.split('\n').entries()) {
      if (i > 0) lines.push([]);
      if (text) lines.at(-1)?.push({ ...run, text });
    }
  }
  return lines;
}

function textOf(runs: readonly PdfRun[], { size, bold, color }: LineOptions): ContentText {
  return {
    text: runs.map(({ text, link, ...style }) => ({
      text,
      ...((style.bold || bold) && { bold: true }),
      ...(style.italic && { italics: true }),
      ...(link !== undefined && { link, color: LINK, decoration: 'underline' as const }),
    })),
    fontSize: size,
    ...(color !== undefined && { color }),
  };
}

function pictureOf(line: DrawnLine, link: string | undefined): Content {
  const { jpeg, width, height, align } = line;
  const image = jpeg as unknown as string;
  return { image, width, height, alignment: align, ...(link !== undefined && { link }) };
}

/**
 * Text as text where the fonts have every letter. Each line that has others, and which would come
 * out as empty boxes, is a picture that the browser has drawn.
 */
function writer({ covers, draw }: Tools): Lines {
  return async (runs, o) => {
    const written: Content[] = [];
    let plain: PdfRun[] = [];
    const flush = () => {
      if (plain.length > 0) written.push(textOf(plain, o));
      plain = [];
    };
    const lines = splitAtLineFeeds(runs.map((run) => ({ ...run, text: run.text.normalize() })));
    for (const [i, line] of lines.entries()) {
      if (covers(line.map(({ text }) => text).join(''))) {
        const isNext = plain.length > 0;
        plain.push(...(isNext ? [{ text: '\n' }] : []), ...line);
        // Text that is nothing but an empty line would have no height.
        if (line.length === 0 && !isNext && i < lines.length - 1) plain.push({ text: ' ' });
        continue;
      }
      flush();
      const links = new Set(line.flatMap(({ link }) => (link === undefined ? [] : [link])));
      const styled = line.map((run) => ({ ...run, ...(o.bold && { bold: true as const }) }));
      const [link] = links;
      const { size, width, color = TEXT } = o;
      for (const drawn of await draw(styled, { size, width, color })) {
        written.push(pictureOf(drawn, links.size === 1 ? link : undefined));
      }
    }
    flush();
    return written;
  };
}

/** Shares the width out by how much there is to read, so that short columns stay narrow. */
export function columnWidths(texts: string[][], count: number): number[] {
  const weights = Array.from({ length: count }, (_, i) => {
    const longest = Math.max(...texts.map((row) => row[i]?.length ?? 0));
    return Math.min(Math.max(longest, 8), 40);
  });
  const all = weights.reduce((sum, weight) => sum + weight, 0);
  const free = WIDTH - count * 2 * CELL.x;
  return weights.map((weight) => (free * weight) / all);
}

const joined = (runs: PdfRun[]) => runs.map(({ text }) => text).join('');
const asRuns = (text: string): PdfRun[] => (text ? [{ text }] : []);

/** Only a text can be what the contents lead to, so a picture gets an invisible one above it. */
function named(content: Content[], id: string): Content[] {
  const [first, ...rest] = content as ContentText[];
  if (first && 'text' in first) return [{ ...first, id }, ...rest];
  return [{ text: ' ', fontSize: 0.1, id }, ...content];
}

type Table = Extract<PdfBlock, { kind: 'table' }>;

async function tableOf({ header, rows }: Table, lines: Lines): Promise<Content> {
  const count = Math.max(header.length, ...rows.map((row) => row.length));
  const hasHeader = header.length > 0;
  const all = [...(hasHeader ? [header.map(asRuns)] : []), ...rows];
  if (count === 0 || all.length === 0) return [];
  const widths = columnWidths(
    all.map((row) => row.map(joined)),
    count,
  );
  const body: Content[][] = [];
  for (const [i, row] of all.entries()) {
    const isHeader = hasHeader && i === 0;
    const cells: Content[] = [];
    for (const [column, width] of widths.entries()) {
      const o = { size: SMALL + 1, width, ...(isHeader && { bold: true as const, color: MUTED }) };
      cells.push({ stack: await lines(row[column] ?? [], o) });
    }
    body.push(cells);
  }
  return {
    table: { widths, body, headerRows: hasHeader ? 1 : 0, dontBreakRows: true },
    layout: RULES,
    margin: [0, 2, 0, 12],
  };
}

type Heading = Extract<PdfBlock, { kind: 'heading' }>;
const idOf = (heading: number) => `heading-${heading}`;

async function contentsOf(headings: Heading[], lines: Lines): Promise<Content> {
  const pageWidth = 40;
  const body: Content[][] = [];
  for (const [i, { level, text }] of headings.entries()) {
    const indent = (level - 1) * 14;
    const o = { size: BODY, width: WIDTH - pageWidth - indent };
    const entry = await lines(asRuns(text), o);
    body.push([
      {
        stack: entry.map((line) => ({ ...(line as ContentText), linkToDestination: idOf(i) })),
        margin: [indent, 2, 0, 2],
      },
      { pageReference: idOf(i), fontSize: BODY, alignment: 'right', margin: [0, 2, 0, 2] },
    ]);
  }
  if (body.length === 0) return [];
  return {
    table: { widths: [WIDTH - pageWidth, pageWidth], body, dontBreakRows: true },
    layout: { defaultBorder: false, paddingLeft: () => 0, paddingRight: () => 0 },
    margin: [0, 0, 0, 12],
  };
}

type Flowing = Exclude<PdfBlock, { kind: 'image' | 'pageBreak' }>;

async function flowingOf(
  block: Flowing,
  { lines, headings }: { lines: Lines; headings: Heading[] },
): Promise<Content> {
  switch (block.kind) {
    case 'heading': {
      const { level, text } = block;
      const o = { size: HEADINGS[level], width: WIDTH, bold: true as const };
      const content = named(await lines(asRuns(text), o), idOf(headings.indexOf(block)));
      return { stack: content, margin: [0, level === 1 ? 6 : 10, 0, level === 3 ? 4 : 8] };
    }
    case 'contents':
      return contentsOf(headings, lines);
    case 'paragraph':
      return {
        stack: await lines(block.runs, { size: BODY, width: WIDTH }),
        margin: [0, 0, 0, 9],
      };
    case 'list': {
      const items: Content[] = [];
      for (const item of block.items) {
        const stack = await lines(item, { size: BODY, width: WIDTH - MARKER });
        items.push({ stack, margin: [0, 0, 0, 3] });
      }
      const margin: [number, number, number, number] = [0, 0, 0, 7];
      if (!block.ordered) return { ul: items, margin };
      return { ol: items, margin, ...(block.start !== undefined && { start: block.start }) };
    }
    case 'table':
      return tableOf(block, lines);
    case 'qr': {
      const caption = await lines(asRuns(block.caption), {
        size: SMALL,
        width: WIDTH,
        color: MUTED,
      });
      return {
        stack: [{ qr: block.value, fit: 120, margin: [0, 0, 0, 4] }, ...caption],
        unbreakable: true,
        margin: [0, 0, 0, 12],
      };
    }
  }
}

/** Follows the heading or headings above it onto the next page. */
function staysWithHeading(block: Flowing): boolean {
  if (block.kind === 'paragraph') return joined(block.runs).length <= SHORT;
  return block.kind === 'qr';
}

type ImageBlock = Extract<PdfBlock, { kind: 'image' }>;

async function imagePage({ jpeg, width, height }: ImageBlock): Promise<Content> {
  const [across, down] = width > height ? [PAGE.height, PAGE.width] : [PAGE.width, PAGE.height];
  const scale = Math.min(across / width, down / height);
  const size = { width: width * scale, height: height * scale };
  const image = new Uint8Array(await jpeg.arrayBuffer()) as unknown as string;
  return {
    section: [{ image, ...size }],
    pageSize: size,
    pageMargins: 0,
    // Null keeps the one of the document away.
    footer: null as unknown as Content,
  };
}

export async function definePdf(
  doc: PdfDoc,
  tools: Tools,
  signal?: AbortSignal,
): Promise<TDocumentDefinitions> {
  const lines = writer(tools);
  const headings = doc.blocks.filter((block) => block.kind === 'heading');
  const sections: Content[] = [];
  let page: Content[] = [];
  let startsPage = false;
  let kept: Content[] = [];
  const put = (content: Content[], isTogether = false) => {
    if (content.length === 0) return;
    const breaks = startsPage && page.length > 0;
    startsPage = false;
    page.push({
      stack: content,
      ...(isTogether && { unbreakable: true }),
      ...(breaks && { pageBreak: 'before' as const }),
    });
  };
  const release = () => {
    put(kept, kept.length > 1);
    kept = [];
  };
  const endSection = () => {
    release();
    startsPage = false;
    if (page.length > 0) sections.push({ section: page });
    page = [];
  };

  for (const block of doc.blocks) {
    signal?.throwIfAborted();
    if (block.kind === 'image') {
      endSection();
      sections.push(await imagePage(block));
      continue;
    }
    if (block.kind === 'pageBreak') {
      release();
      startsPage = true;
      continue;
    }
    const content = await flowingOf(block, { lines, headings });
    if (block.kind === 'heading') kept.push(content);
    else if (staysWithHeading(block)) {
      kept.push(content);
      release();
    } else {
      release();
      put([content]);
    }
  }
  endSection();

  const footerText = await lines(asRuns(doc.footer ?? ''), {
    size: SMALL,
    width: WIDTH - 100,
    color: MUTED,
  });
  return {
    pageSize: PAGE,
    pageMargins: [SIDE, SIDE, SIDE, SIDE + 8],
    info: { title: doc.title, creator: 'Deedbox', producer: 'Deedbox' },
    displayTitle: true,
    defaultStyle: { font: 'Roboto', fontSize: BODY, lineHeight: 1.25, color: TEXT },
    content: sections.length > 0 ? sections : [{ section: [{ text: ' ' }] }],
    footer: (current, total) => ({
      columns: [
        // A copy, because pdfmake writes the place of a node into it.
        { width: '*', stack: footerText.map((line) => structuredClone(line)) },
        {
          width: 100,
          text: t('pageOf', { page: current, total }),
          fontSize: SMALL,
          color: MUTED,
          alignment: 'right',
        },
      ],
      margin: [SIDE, 20, SIDE, 0],
    }),
  };
}
