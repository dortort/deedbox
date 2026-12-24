import { COUNTRIES } from './countries.ts';
import type { FieldDef } from './index.ts';

type Validator = NonNullable<FieldDef['validator']>;

/** A value to check again: a date that can be read in two ways, or a wrong check digit. */
type Warning = 'ambiguous-date' | 'check-digit';

export interface Found {
  kind: 'date' | 'iban' | 'vin' | 'mrz' | 'swift' | 'sortcode';
  value: string;
  start: number;
  end: number;
  /** 'ambiguous-date' or 'check-digit'. */
  warning?: string;
}

interface Checked {
  ok: boolean;
  warning?: Warning;
  normal?: string;
}

const REFUSED: Checked = { ok: false };

const compact = (v: string) => v.replaceAll(/\s/g, '').toUpperCase();

const IBAN_LENGTHS = new Map(
  (
    'AD24 AE23 AL28 AT20 AZ28 BA20 BE16 BG22 BH22 BI27 BR29 BY28 CH21 CR22 CY28 CZ24 DE22 DJ27 ' +
    'DK18 DO28 EE20 EG29 ES24 FI18 FK18 FO18 FR27 GB22 GE22 GI23 GL18 GR27 GT28 HN28 HR21 HU28 ' +
    'IE22 IL23 IQ23 IS26 IT27 JO30 KW30 KZ20 LB28 LC32 LI21 LT20 LU20 LV21 LY25 MC27 MD24 ME22 ' +
    'MK19 MN20 MR27 MT31 MU30 NI28 NL18 NO15 OM23 PK24 PL28 PS29 PT25 QA29 RO24 RS22 RU33 SA24 ' +
    'SC31 SD18 SE24 SI19 SK24 SM27 SO23 ST25 SV28 TL23 TN24 TR26 UA29 VA22 VG24 XK20 YE30'
  )
    .split(' ')
    .map((entry) => [entry.slice(0, 2), Number(entry.slice(2))]),
);

function iban(v: string): Checked {
  const normal = compact(v);
  if (!/^[A-Z]{2}\d{2}[A-Z\d]{11,30}$/.test(normal)) return REFUSED;
  // A country that joined after this list was made is still held to the check digits.
  const length = IBAN_LENGTHS.get(normal.slice(0, 2)) ?? normal.length;
  let rest = 0;
  for (const char of normal.slice(4) + normal.slice(0, 4)) {
    const value = parseInt(char, 36);
    rest = (rest * (value > 9 ? 100 : 10) + value) % 97;
  }
  return length === normal.length && rest === 1 ? { ok: true, normal } : REFUSED;
}

const VIN_LETTERS = 'ABCDEFGH JKLMN P R STUVWXYZ';
const VIN_VALUES = '12345678 12345 7 9 23456789';
const VIN_WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

function vin(v: string): Checked {
  const normal = compact(v);
  // I, O and Q are left out of VINs because they look like digits.
  if (!/^[A-HJ-NPR-Z\d]{17}$/.test(normal)) return REFUSED;
  const sum = VIN_WEIGHTS.reduce((total, weight, i) => {
    const char = normal[i] ?? '';
    return total + weight * Number(VIN_VALUES[VIN_LETTERS.indexOf(char)] ?? char);
  }, 0);
  // Only North America prescribes the check digit.
  if ('0123456789X'[sum % 11] === normal[8]) return { ok: true, normal };
  return { ok: true, normal, warning: 'check-digit' };
}

function swift(v: string): Checked {
  const normal = compact(v);
  const [, country = ''] = /^[A-Z]{4}([A-Z]{2})[A-Z\d]{2}(?:[A-Z\d]{3})?$/.exec(normal) ?? [];
  return country === 'XK' || COUNTRIES.includes(country) ? { ok: true, normal } : REFUSED;
}

function sortcode(v: string): Checked {
  const [, ...pairs] = /^(\d\d)(\d\d)(\d\d)$/.exec(v.replaceAll(/[\s-]/g, '')) ?? [];
  return pairs.length > 0 ? { ok: true, normal: pairs.join('-') } : REFUSED;
}

const MRZ_LINE = 44;
/** What text recognition makes of one when the other was printed. */
const AS_DIGIT: Record<string, string> = {
  O: '0',
  Q: '0',
  D: '0',
  I: '1',
  L: '1',
  Z: '2',
  S: '5',
  G: '6',
  T: '7',
  B: '8',
};
const AS_LETTER: Record<string, string> = {
  '0': 'O',
  '1': 'I',
  '2': 'Z',
  '5': 'S',
  '6': 'G',
  '8': 'B',
};

const swap = (text: string, table: Record<string, string>) =>
  text.replaceAll(/[A-Z\d]/g, (char) => table[char] ?? char);

/** Recognition miscounts long rows of fillers, and everything else must be there. */
function fit(line: string): string {
  const [row = ''] = [...line.matchAll(/<{2,}/g)]
    .map(([fillers]) => fillers)
    .toSorted((a, b) => b.length - a.length);
  const length = row.length + MRZ_LINE - line.length;
  return row && length > 0 ? line.replace(row, '<'.repeat(length)) : line;
}

function checkDigit(field: string): string {
  const sum = Array.from(field).reduce((total, char, i) => {
    const value = char === '<' ? 0 : parseInt(char, 36);
    return total + value * ([7, 3, 1][i % 3] ?? 0);
  }, 0);
  return String(sum % 10);
}

function mrz(v: string): Checked {
  const rows = v.toUpperCase().replaceAll('«', '<<').replaceAll('‹', '<').trim();
  const lines = rows.split(/[\r\n]+/).map((line) => line.replaceAll(/\s/g, ''));
  // Typed or pasted as one line.
  const [only = ''] = lines;
  if (lines.length === 1) lines.splice(0, 1, only.slice(0, MRZ_LINE), only.slice(MRZ_LINE));
  const [first = '', second = ''] = lines.map(fit);
  const names = swap(first, AS_LETTER);
  if (lines.length !== 2 || !/^P[A-Z<]{43}$/.test(names)) return REFUSED;
  if (!/^[A-Z\d<]{44}$/.test(second)) return REFUSED;

  const part = (from: number, to: number, table: Record<string, string> = {}) =>
    swap(second.slice(from, to), table);
  const number = part(0, 9) + part(9, 10, AS_DIGIT);
  const birth = part(13, 20, AS_DIGIT);
  const expiry = part(21, 28, AS_DIGIT);
  const personal = part(28, 42) + part(42, 43, AS_DIGIT);
  const last = part(43, 44, AS_DIGIT);
  const holds = (field: string) =>
    checkDigit(field.slice(0, -1)) === field.slice(-1) || /^<+$/.test(field);
  const all = number + birth + expiry + personal;
  if (![number, birth, expiry, personal].every(holds) || checkDigit(all) !== last) return REFUSED;
  const nationality = part(10, 13, AS_LETTER);
  const line = number + nationality + birth + part(20, 21) + expiry + personal + last;
  return { ok: true, normal: `${names}\n${line}` };
}

const CHECKS: Record<Validator, (v: string) => Checked> = { iban, vin, swift, sortcode, mrz };

export function validate(
  kind: Validator,
  v: string,
): { ok: boolean; warning?: string; normal?: string } {
  return CHECKS[kind](v);
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|' +
  'sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const YEAR = String.raw`((?:18|19|20|21)\d\d)`;
const DAY = String.raw`(\d{1,2})`;
const ALONE = String.raw`(?!\d|[/.-]\d)`;
const DATES = {
  yearFirst: new RegExp(String.raw`(?<![\d/.-])${YEAR}([/.-])(\d\d)\2(\d\d)${ALONE}`, 'g'),
  dayMonth: new RegExp(
    String.raw`(?<![\d/.-])${DAY}(?:st|nd|rd|th)?(?: of)?[ .-]{0,2}${MONTH}\b[ .,-]{0,2}${YEAR}(?!\d)`,
    'gi',
  ),
  monthDay: new RegExp(
    String.raw`\b${MONTH}\b[ .]{0,2}${DAY}(?:st|nd|rd|th)?,?[ ]{1,2}${YEAR}(?!\d)`,
    'gi',
  ),
  numeric: new RegExp(String.raw`(?<![\d/.-])${DAY}([/.-])${DAY}\2${YEAR}${ALONE}`, 'g'),
};

function isoDate(year: unknown, month: number, day: unknown): string | null {
  const time = Date.UTC(Number(year), month - 1, Number(day));
  const date = new Date(time);
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== Number(day)) return null;
  return date.toISOString().slice(0, 10);
}

const monthOf = (name = '') => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

function findDates(text: string): Found[] {
  const found: Found[] = [];
  const add = ({ 0: match, index }: RegExpExecArray, value: string | null, warning?: Warning) => {
    if (value === null) return;
    const place = { start: index, end: index + match.length };
    found.push({ kind: 'date', value, ...place, ...(warning && { warning }) });
  };
  for (const m of text.matchAll(DATES.yearFirst)) add(m, isoDate(m[1], Number(m[3]), m[4]));
  for (const m of text.matchAll(DATES.dayMonth)) add(m, isoDate(m[3], monthOf(m[2]), m[1]));
  for (const m of text.matchAll(DATES.monthDay)) add(m, isoDate(m[3], monthOf(m[1]), m[2]));

  const numeric = [...text.matchAll(DATES.numeric)];
  // One date that can only be read in one way shows how the others in the same text are meant.
  const monthFirst =
    numeric.some((m) => Number(m[3]) > 12) && !numeric.some((m) => Number(m[1]) > 12);
  for (const m of numeric) {
    const [first, second] = [Number(m[1]), Number(m[3])];
    // Dots are only used where the day comes first.
    const isOpen = m[2] !== '.' && first <= 12 && second <= 12 && first !== second;
    const [day, month] = second > 12 || (isOpen && monthFirst) ? [second, first] : [first, second];
    add(m, isoDate(m[4], month, day), isOpen ? 'ambiguous-date' : undefined);
  }
  return found;
}

/** In a running text, where only the spelling itself or a word before it tells what a number is. */
const IN_TEXT: { kind: Validator; pattern: RegExp }[] = [
  { kind: 'mrz', pattern: /^[^\S\n]*(P[A-Z\d<«‹ ]{25,60})\r?\n\s*([A-Z\d<«‹ ]{30,60})$/gim },
  { kind: 'vin', pattern: /(?<![A-Z\d])(?=[A-Z]*\d)(?=\d*[A-Z])[A-HJ-NPR-Z\d]{17}(?![A-Z\d])/g },
  {
    kind: 'swift',
    pattern: /(?<=\b(?:SWIFT|BIC)\b[^\n]{0,12}[ :])[A-Z]{6}[A-Z\d]{2}(?:[A-Z\d]{3})?(?![A-Z\d])/g,
  },
  { kind: 'sortcode', pattern: /(?<=\bsort ?code\b[ :.]{0,3})\d\d([ -]?)\d\d\1\d\d(?!\d)/gi },
];

/** The country says how long the number is, so that the word after it is not taken for a part. */
function findIbans(text: string): Found[] {
  return [...text.matchAll(/(?<![A-Z\d])[A-Z]{2}\d{2}(?=[ \u00a0]?[A-Z\d])/g)].flatMap(
    ({ 0: head, index }): Found[] => {
      const length = IBAN_LENGTHS.get(head.slice(0, 2));
      if (!length) return [];
      const spelt = new RegExp(`(?:[ \\u00a0]?[A-Z\\d]){${length}}(?![A-Z\\d])`, 'y');
      spelt.lastIndex = index;
      const [match = ''] = spelt.exec(text) ?? [];
      const { normal } = iban(match);
      return normal ? [{ kind: 'iban', value: normal, start: index, end: spelt.lastIndex }] : [];
    },
  );
}

export function findAll(text: string): Found[] {
  const shaped = IN_TEXT.flatMap(({ kind, pattern }) =>
    [...text.matchAll(pattern)].flatMap(({ 0: match, index }): Found[] => {
      const { ok, normal: value = match, warning } = validate(kind, match);
      if (!ok) return [];
      const start = index + match.search(/\S/);
      return [
        { kind, value, start, end: index + match.trimEnd().length, ...(warning && { warning }) },
      ];
    }),
  );
  const found = [...findIbans(text), ...shaped, ...findDates(text)];
  return found.toSorted((a, b) => a.start - b.start);
}

export const ACCEPTED_TYPES: { mime: string; ext: string[] }[] = [
  { mime: 'application/pdf', ext: ['pdf'] },
  { mime: 'image/jpeg', ext: ['jpg', 'jpeg'] },
  { mime: 'image/png', ext: ['png'] },
  { mime: 'image/webp', ext: ['webp'] },
  { mime: 'image/gif', ext: ['gif'] },
  { mime: 'image/heic', ext: ['heic'] },
  { mime: 'image/heif', ext: ['heif'] },
  { mime: 'image/avif', ext: ['avif'] },
  { mime: 'image/bmp', ext: ['bmp'] },
  { mime: 'image/tiff', ext: ['tif', 'tiff'] },
  { mime: 'text/plain', ext: ['txt'] },
  { mime: 'text/markdown', ext: ['md'] },
  { mime: 'text/csv', ext: ['csv'] },
  { mime: 'text/tab-separated-values', ext: ['tsv'] },
  { mime: 'application/json', ext: ['json'] },
  { mime: 'text/calendar', ext: ['ics'] },
  { mime: 'text/vcard', ext: ['vcf'] },
  { mime: 'message/rfc822', ext: ['eml'] },
  { mime: 'application/vnd.ms-outlook', ext: ['msg'] },
  { mime: 'application/rtf', ext: ['rtf'] },
  { mime: 'application/msword', ext: ['doc'] },
  {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ext: ['docx'],
  },
  { mime: 'application/vnd.ms-excel', ext: ['xls'] },
  { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: ['xlsx'] },
  { mime: 'application/vnd.ms-powerpoint', ext: ['ppt'] },
  {
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ext: ['pptx'],
  },
  { mime: 'application/vnd.oasis.opendocument.text', ext: ['odt'] },
  { mime: 'application/vnd.oasis.opendocument.spreadsheet', ext: ['ods'] },
  { mime: 'application/vnd.oasis.opendocument.presentation', ext: ['odp'] },
  { mime: 'application/vnd.apple.pages', ext: ['pages'] },
  { mime: 'application/vnd.apple.numbers', ext: ['numbers'] },
  { mime: 'application/vnd.apple.keynote', ext: ['key'] },
];

export const MAX_FILE_BYTES: number = 5 * 1024 ** 3;
