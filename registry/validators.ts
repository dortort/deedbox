import type { FieldDef } from './index.ts';

type Validator = NonNullable<FieldDef['validator']>;

export interface Found {
  kind: 'date' | 'iban' | 'vin' | 'mrz' | 'swift' | 'sortcode';
  value: string;
  start: number;
  end: number;
  warning?: string;
}

const compact = (v: string) => v.replaceAll(/\s/g, '').toUpperCase();

/** What each number looks like when it is written without spaces. */
const SHAPES: Record<Validator, { clean: (v: string) => string; shape: RegExp }> = {
  iban: { clean: compact, shape: /^[A-Z]{2}\d{2}[A-Z\d]{11,30}$/ },
  // I, O and Q are left out of VINs because they look like digits.
  vin: { clean: compact, shape: /^[A-HJ-NPR-Z\d]{17}$/ },
  swift: { clean: compact, shape: /^[A-Z]{6}[A-Z\d]{2}(?:[A-Z\d]{3})?$/ },
  sortcode: {
    clean: (v) => v.replaceAll(/[\s-]/g, '').replace(/^(\d\d)(\d\d)(\d\d)$/, '$1-$2-$3'),
    shape: /^\d\d-\d\d-\d\d$/,
  },
  mrz: {
    clean: (v) => compact(v).replace(/^(.{44})(.{44})$/, '$1\n$2'),
    shape: /^P[A-Z<][A-Z<]{42}\n[A-Z\d<]{44}$/,
  },
};

/** In a running text, where only the spelling itself can tell what a number is. */
const IN_TEXT: { kind: Found['kind']; pattern: RegExp }[] = [
  { kind: 'date', pattern: /\b\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b/g },
  { kind: 'iban', pattern: /\b[A-Z]{2}\d{2}(?: ?[A-Z\d]{4}){2,7}(?: ?[A-Z\d]{1,3})?\b/g },
  { kind: 'vin', pattern: /\b(?=[A-Z]*\d)(?=\d*[A-Z])[A-HJ-NPR-Z\d]{17}\b/g },
  { kind: 'mrz', pattern: /\bP[A-Z<][A-Z<]{42}\s+[A-Z\d<]{44}/g },
];

export function findAll(text: string): Found[] {
  const found = IN_TEXT.flatMap(({ kind, pattern }) =>
    [...text.matchAll(pattern)].flatMap(({ 0: match, index }): Found[] => {
      const checked = kind === 'date' ? { ok: true, normal: match } : validate(kind, match);
      if (!checked.ok) return [];
      const value = checked.normal ?? match;
      return [{ kind, value, start: index, end: index + match.length }];
    }),
  );
  return found.toSorted((a, b) => a.start - b.start);
}

export function validate(
  kind: Validator,
  v: string,
): { ok: boolean; warning?: string; normal?: string } {
  const { clean, shape } = SHAPES[kind];
  const normal = clean(v);
  return shape.test(normal) ? { ok: true, normal } : { ok: false };
}

export const ACCEPTED_TYPES: { mime: string; ext: string[] }[] = [
  { mime: 'application/pdf', ext: ['pdf'] },
  { mime: 'image/jpeg', ext: ['jpg', 'jpeg'] },
  { mime: 'image/png', ext: ['png'] },
  { mime: 'image/webp', ext: ['webp'] },
  { mime: 'image/gif', ext: ['gif'] },
  { mime: 'image/heic', ext: ['heic'] },
  { mime: 'image/heif', ext: ['heif'] },
  { mime: 'image/tiff', ext: ['tif', 'tiff'] },
  { mime: 'text/plain', ext: ['txt'] },
  { mime: 'text/markdown', ext: ['md'] },
  { mime: 'text/csv', ext: ['csv'] },
  { mime: 'text/calendar', ext: ['ics'] },
  { mime: 'text/vcard', ext: ['vcf'] },
  { mime: 'message/rfc822', ext: ['eml'] },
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
];

export const MAX_FILE_BYTES: number = 5 * 1024 ** 3;
