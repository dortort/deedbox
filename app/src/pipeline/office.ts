import { DocumentError } from '../preview/problem.ts';
import type { DocumentProblem } from '../preview/problem.ts';
import { openZip } from './officeZip.ts';

export type OfficeKind = 'document' | 'workbook' | 'slides' | 'openDocument';

const OPEN_XML = 'application/vnd.openxmlformats-officedocument.';
const KINDS: ReadonlyMap<string, OfficeKind> = new Map([
  [`${OPEN_XML}wordprocessingml.document`, 'document'],
  [`${OPEN_XML}spreadsheetml.sheet`, 'workbook'],
  [`${OPEN_XML}presentationml.presentation`, 'slides'],
  ['application/vnd.oasis.opendocument.text', 'openDocument'],
]);

export const officeKind = (mime: string): OfficeKind | null => KINDS.get(mime) ?? null;

/** A slide or a sheet is a page. A document has only one, because its file does not say where pages end. */
export interface OfficeText {
  pages: string[];
  isCut: boolean;
}

/** Reading stops at whichever it reaches first. */
export interface OfficeLimits {
  /** Of everything that is unpacked. */
  maxBytes: number;
  maxPages: number;
  maxChars: number;
}

/** What `office.worker.ts` is asked, and what it answers. */
export interface OfficeRequest extends OfficeLimits {
  file: Blob;
  kind: OfficeKind;
}

/** A class does not survive the way out of a worker, so an error leaves as its problem. */
export type OfficeAnswer = { text: OfficeText } | { problem: DocumentProblem };

interface Tag {
  name: string;
  /** The name without its prefix, which some programs add and others leave out. */
  local: string;
  attributes: string;
  kind: 'open' | 'close' | 'empty';
}

/** No part of a tag may hold a `<`, or each `<` of a damaged file would be read to its end. */
const PIECE = /<[!?][^<>]*>|<(\/?)([\w:.-]+)((?:"[^"<]*"|'[^'<]*'|[^<>"'])*)>|([^<]+)/g;
const NAMED: Record<string, string> = { amp: '&', apos: "'", gt: '>', lt: '<', quot: '"' };

function decoded(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (!name.startsWith('#')) return NAMED[name] ?? whole;
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

function walk(xml: string, onTag: (tag: Tag) => void, onText: (text: string) => void): void {
  for (const [, slash, name, attributes = '', text] of xml.matchAll(PIECE)) {
    if (text !== undefined) onText(decoded(text));
    else if (name) {
      const kind = slash ? 'close' : attributes.endsWith('/') ? 'empty' : 'open';
      onTag({ name, local: name.slice(name.indexOf(':') + 1), attributes, kind });
    }
  }
}

function attribute(attributes: string, name: string): string | undefined {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  return found ? decoded(found[1] ?? found[2] ?? '') : undefined;
}

/** The elements of a format that hold text or part it. */
interface Marks {
  text: RegExp;
  paragraph: RegExp;
  lineBreak: RegExp;
  space: RegExp;
  row: RegExp;
  cell: RegExp;
  /** Text that nobody sees, such as a second copy for old programs. */
  hidden: RegExp;
}

const OPEN_XML_MARKS: Marks = {
  text: /^[wa]:t$/,
  paragraph: /^[wa]:p$/,
  lineBreak: /^(w:br|w:cr|a:br)$/,
  space: /^w:tab$/,
  row: /^[wa]:tr$/,
  cell: /^[wa]:tc$/,
  hidden: /^mc:Fallback$/,
};

const OPEN_DOCUMENT_MARKS: Marks = {
  text: /^text:[ph]$/,
  paragraph: /^text:[ph]$/,
  lineBreak: /^text:line-break$/,
  space: /^text:(s|tab)$/,
  row: /^table:table-row$/,
  cell: /^table:table-cell$/,
  hidden: /^text:tracked-changes$/,
};

const tidy = (text: string) =>
  text
    .split('\n')
    .map((line) =>
      line.replaceAll(/[ \t]+/g, (space) => (space.includes('\t') ? '\t' : ' ')).trim(),
    )
    .filter((line) => line !== '')
    .join('\n');

/** A row of a table is one line, so that a label stays beside its value. */
function flowingText(xml: string, marks: Marks): string {
  let text = '';
  const depth = { text: 0, cell: 0, hidden: 0 };
  const count = (name: string, step: number) => {
    for (const key of ['text', 'cell', 'hidden'] as const) {
      if (marks[key].test(name)) depth[key] += step;
    }
  };
  walk(
    xml,
    ({ name, kind }) => {
      if (kind === 'open') count(name, 1);
      if (kind === 'close') count(name, -1);
      if (depth.hidden > 0) return;
      if (marks.lineBreak.test(name) || marks.space.test(name)) {
        if (kind !== 'close') text += depth.cell > 0 || marks.space.test(name) ? ' ' : '\n';
      } else if (kind === 'close') {
        if (marks.cell.test(name)) text += '\t';
        else if (marks.row.test(name)) text += '\n';
        else if (marks.paragraph.test(name)) text += depth.cell > 0 ? ' ' : '\n';
      }
    },
    (found) => {
      if (depth.text > 0 && depth.hidden === 0) text += found;
    },
  );
  return tidy(text);
}

type Read = (name: string) => Promise<string>;

/** Takes pages until there are enough of them, or enough text. */
interface Pages {
  readonly texts: string[];
  /** The characters that still fit. */
  readonly left: number;
  isFull(): boolean;
  add(text: string): void;
}

function pagesUpTo({ maxChars, maxPages }: OfficeLimits): Pages {
  const texts: string[] = [];
  let left = maxChars;
  return {
    texts,
    get left() {
      return left;
    },
    isFull: () => left <= 0 || texts.length >= maxPages,
    add(text) {
      texts.push(text);
      left -= text.length;
    },
  };
}

const numberOf = (name: string) => Number(/(\d*)\.xml$/.exec(name)?.[1] ?? 0);

/** The files `prefix1.xml`, `prefix2.xml` and so on, in the order of their numbers. */
function numbered(names: readonly string[], prefix: string): string[] {
  return names
    .filter((name) => name.startsWith(prefix) && /^\d*\.xml$/.test(name.slice(prefix.length)))
    .toSorted((a, b) => numberOf(a) - numberOf(b));
}

async function documentText(names: readonly string[], read: Read): Promise<string> {
  const parts = [
    ...numbered(names, 'word/header'),
    ...numbered(names, 'word/document'),
    ...numbered(names, 'word/footnotes'),
    ...numbered(names, 'word/footer'),
  ];
  const texts: string[] = [];
  for (const part of parts) texts.push(flowingText(await read(part), OPEN_XML_MARKS));
  // The first page and the others often have a header each that says the same.
  return [...new Set(texts)].filter(Boolean).join('\n');
}

/** Adds pages, and says whether some are left out. */
async function slidePages(names: readonly string[], read: Read, pages: Pages): Promise<boolean> {
  for (const name of numbered(names, 'ppt/slides/slide')) {
    if (pages.isFull()) return true;
    pages.add(flowingText(await read(name), OPEN_XML_MARKS));
  }
  return false;
}

const DAY_MS = 86_400_000;
const OLD_MAC_DAYS = 1462;

interface Workbook {
  strings: string[];
  /** For each cell style, whether it shows a number as a date. */
  dates: boolean[];
  /** Days between the first day of the workbook's calendar and the usual one. */
  shift: number;
}

function sharedStrings(xml: string): string[] {
  const strings: string[] = [];
  let inText = false;
  let hidden = 0;
  walk(
    xml,
    ({ local, kind }) => {
      if (local === 'si' && kind !== 'close') strings.push('');
      if (local === 't') inText = kind === 'open';
      // How a word is pronounced, which repeats it.
      if (local === 'rPh') hidden += kind === 'open' ? 1 : -1;
    },
    (text) => {
      if (inText && hidden === 0) strings[strings.length - 1] += text;
    },
  );
  return strings;
}

function dateStyles(xml: string): boolean[] {
  const dates = new Set(['14', '15', '16', '17', '22']);
  const styles: boolean[] = [];
  let inCells = false;
  walk(
    xml,
    ({ local, attributes, kind }) => {
      const id = attribute(attributes, 'numFmtId') ?? '';
      if (local === 'numFmt') {
        const code = attribute(attributes, 'formatCode') ?? '';
        if (/[dy]/i.test(code.replaceAll(/"[^"]*"|\[[^[\]]*\]|\\./g, ''))) dates.add(id);
      }
      if (local === 'cellXfs') inCells = kind === 'open';
      if (local === 'xf' && inCells && kind !== 'close') styles.push(dates.has(id));
    },
    () => {},
  );
  return styles;
}

function shownValue(raw: string, type: string, style: string, workbook: Workbook): string {
  if (type === 's') return workbook.strings[Number(raw)] ?? '';
  if (type === 'b') return raw === '1' ? 'TRUE' : 'FALSE';
  if (type !== 'n' || raw === '' || !workbook.dates[Number(style)]) return raw;
  const time = Date.UTC(1899, 11, 30) + (Number(raw) + workbook.shift) * DAY_MS;
  return Number.isFinite(time) && Math.abs(time) < 8.64e15
    ? new Date(time).toISOString().slice(0, 10)
    : raw;
}

/** Many cells can show one shared text, so a small sheet can be endless. It ends at `maxChars`. */
function sheetText(xml: string, workbook: Workbook, maxChars: number): string {
  const lines: string[][] = [];
  let left = maxChars;
  let cell = { type: 'n', style: '0', raw: '' };
  let inValue = false;
  walk(
    xml,
    ({ local, attributes, kind }) => {
      if (local === 'row' && kind === 'open') lines.push([]);
      if (local === 'v' || local === 't') inValue = kind === 'open';
      if (local !== 'c') return;
      if (kind === 'open') {
        const type = attribute(attributes, 't') ?? 'n';
        cell = { type, style: attribute(attributes, 's') ?? '0', raw: '' };
      } else if (kind === 'close' && left > 0) {
        const value = shownValue(cell.raw, cell.type, cell.style, workbook);
        lines.at(-1)?.push(value);
        left -= value.length + 1;
      }
    },
    (text) => {
      if (inValue) cell.raw += text;
    },
  );
  return tidy(lines.map((line) => line.join('\t')).join('\n'));
}

async function sheetPages(names: readonly string[], read: Read, pages: Pages): Promise<boolean> {
  const usesOldMacDates = /\bdate1904="(1|true)"/.test(await read('xl/workbook.xml'));
  const workbook: Workbook = {
    strings: sharedStrings(await read('xl/sharedStrings.xml')),
    dates: dateStyles(await read('xl/styles.xml')),
    shift: usesOldMacDates ? OLD_MAC_DAYS : 0,
  };
  for (const name of numbered(names, 'xl/worksheets/sheet')) {
    if (pages.isFull()) return true;
    pages.add(sheetText(await read(name), workbook, pages.left));
  }
  return pages.left <= 0;
}

const MAIN_PART: Record<OfficeKind, RegExp> = {
  document: /^word\/document\d*\.xml$/,
  workbook: /^xl\/workbook\.xml$/,
  slides: /^ppt\/presentation\.xml$/,
  openDocument: /^content\.xml$/,
};

/** A file with a password is not a ZIP but an older container, which names what is in it in UTF-16. */
async function refuseLocked(file: Blob): Promise<void> {
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (head[0] !== 0xd0 || head[1] !== 0xcf) return;
  const names = new TextDecoder('utf-16le').decode(await file.arrayBuffer());
  throw new DocumentError(names.includes('EncryptedPackage') ? 'password' : 'broken');
}

async function readPages(
  kind: OfficeKind,
  names: readonly string[],
  read: Read,
  pages: Pages,
): Promise<boolean> {
  switch (kind) {
    case 'document':
      pages.add(await documentText(names, read));
      return false;
    case 'workbook':
      return sheetPages(names, read, pages);
    case 'slides':
      return slidePages(names, read, pages);
    case 'openDocument':
      if ((await read('META-INF/manifest.xml')).includes('encryption-data')) {
        throw new DocumentError('password');
      }
      pages.add(flowingText(await read('content.xml'), OPEN_DOCUMENT_MARKS));
      return false;
  }
}

/** The words of an office file. The last page may be longer than what `maxChars` leaves for it. */
export async function officeText(
  file: Blob,
  kind: OfficeKind,
  limits: OfficeLimits,
): Promise<OfficeText> {
  try {
    await refuseLocked(file);
    const zip = await openZip(file, limits.maxBytes);
    if (!zip.names.some((name) => MAIN_PART[kind].test(name))) throw new DocumentError('broken');
    let isCut = false;
    const read = async (name: string) => {
      const found = await zip.text(name);
      isCut ||= found?.isCut ?? false;
      return found?.text ?? '';
    };
    const pages = pagesUpTo(limits);
    const isLeftOut = await readPages(kind, zip.names, read, pages);
    return { pages: pages.texts, isCut: isCut || isLeftOut };
  } catch (error) {
    throw error instanceof DocumentError ? error : new DocumentError('broken');
  }
}
