import { COUNTRIES } from '@deedbox/registry/countries.ts';
import type { Address } from '@deedbox/registry/fields.ts';
import { normalised } from './card.ts';
import type { Card } from './card.ts';

interface Property {
  name: string;
  params: Map<string, string[]>;
  /** With its escapes still in. */
  value: string;
}

export interface ParsedCards {
  cards: Card[];
  /** Entries without a name, a company, a number or an address to know them by. */
  unreadable: number;
}

const BOUNDARY = /^\s*(BEGIN|END)\s*:\s*VCARD\s*$/i;
const QUOTED_PRINTABLE = /^[^:]*QUOTED-PRINTABLE[^:]*:/i;
/** The whole range of a byte, so that a damaged file still gives what can be read. */
const LEGACY = 'windows-1252';

/** Old phones and address books write the code page of their language without naming it. */
function textOf(bytes: Uint8Array<ArrayBuffer>): string {
  const [first, second] = bytes;
  if (first === 0xff && second === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (first === 0xfe && second === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder(LEGACY).decode(bytes);
  }
}

/** Puts lines together that were folded, or that quoted-printable text goes on in. */
function* unfold(text: string): Iterable<string> {
  let current = '';
  for (const line of text.split(/\r\n|\r|\n/)) {
    const isBoundary = BOUNDARY.test(line);
    if (!isBoundary && current.endsWith('=') && QUOTED_PRINTABLE.test(current)) {
      current = current.slice(0, -1) + line;
    } else if (!isBoundary && current && /^[ \t]/.test(line)) {
      current += line.slice(1);
    } else {
      if (current.trim()) yield current;
      current = line;
    }
  }
  if (current.trim()) yield current;
}

/** Splits at a separator that is not between quotes. */
function splitOutsideQuotes(text: string, separator: string): string[] {
  const parts = [''];
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    if (char === separator && !quoted) parts.push('');
    else parts.push(`${parts.pop()}${char}`);
  }
  return parts;
}

function propertyOf(line: string): Property | null {
  const [, head, value] = /^((?:"[^"]*"|[^":])*):([\s\S]*)$/.exec(line) ?? [];
  if (head === undefined || value === undefined) return null;
  const [first = '', ...rest] = splitOutsideQuotes(head, ';');
  const params = new Map<string, string[]>();
  for (const param of rest) {
    const [, key = param, given] = /^([^=]*)=([\s\S]*)$/.exec(param) ?? [];
    // Version 2.1 writes a value alone, as in TEL;HOME.
    const isAlone = given === undefined;
    const encoding = /^(QUOTED-PRINTABLE|BASE64|8BIT|7BIT)$/i;
    const name = isAlone ? (encoding.test(key.trim()) ? 'ENCODING' : 'TYPE') : key;
    const values = splitOutsideQuotes(isAlone ? key : given, ',').map((v) =>
      v.replaceAll('"', '').trim().toLowerCase(),
    );
    const id = name.trim().toUpperCase();
    params.set(id, [...(params.get(id) ?? []), ...values.flatMap((v) => v.split(','))]);
  }
  // A group before the name, as in item1.TEL, only ties properties together.
  const name = first
    .slice(first.lastIndexOf('.') + 1)
    .trim()
    .toUpperCase();
  return { name, params, value: decoded(value, params) };
}

function decoded(value: string, params: Property['params']): string {
  if (!params.get('ENCODING')?.includes('quoted-printable')) return value;
  return charactersOf(value, params).replaceAll(/\r\n?/g, '\n');
}

function charactersOf(value: string, params: Property['params']): string {
  const bytes: number[] = [];
  for (const [part, hex] of value.matchAll(/=([\dA-F]{2})|[^=]+|=/gi)) {
    if (hex) bytes.push(Number.parseInt(hex, 16));
    else for (const byte of new TextEncoder().encode(part)) bytes.push(byte);
  }
  const raw = new Uint8Array(bytes);
  const [charset] = params.get('CHARSET') ?? [];
  if (charset && charset !== 'utf-8') {
    try {
      return new TextDecoder(charset).decode(raw);
    } catch {
      // A character set the browser does not know. The bytes themselves may still tell.
    }
  }
  return textOf(raw);
}

/** Splits at a separator that has no backslash before it, and leaves the escapes in. */
function split(text: string, separator: ',' | ';'): string[] {
  const parts = [''];
  for (const [piece] of text.matchAll(/\\[\s\S]|[\s\S]/gu)) {
    if (piece === separator) parts.push('');
    else parts.push(`${parts.pop()}${piece}`);
  }
  return parts;
}

function unescape(text: string): string {
  return text.replace(/\\([\s\S])/g, (_, char: string) => (/n/i.test(char) ? '\n' : char)).trim();
}

const componentsOf = (value: string) => split(value, ';').map(unescape);

/** What a person prefers comes first, and a fax last. Version 4.0 counts from 1 to 100. */
function rankOf({ params }: Property): number {
  const [rank] = params.get('PREF') ?? [];
  const types = params.get('TYPE') ?? [];
  if (rank !== undefined) return Number(rank) || 1;
  if (types.includes('pref')) return 1;
  return types.includes('fax') ? 102 : 101;
}

let countries: Map<string, string> | undefined;

/** The code of a country that is written as a code or by its English name. */
function countryCode(text: string): string | undefined {
  if (!countries) {
    const names = new Intl.DisplayNames('en', { type: 'region' });
    countries = new Map(COUNTRIES.map((code) => [(names.of(code) ?? code).toLowerCase(), code]));
    const others = { usa: 'US', 'u.s.a.': 'US', 'united states of america': 'US', uk: 'GB' };
    for (const [name, code] of Object.entries(others)) countries.set(name, code);
  }
  const code = text.toUpperCase();
  return COUNTRIES.includes(code) ? code : countries.get(text.toLowerCase());
}

function addressOf(value: string): Address | null {
  const [box = '', extra = '', street = '', city = '', region = '', postcode = '', land = ''] =
    componentsOf(value);
  const country = countryCode(land);
  // A country nobody can match stays readable as the last line.
  const lines = [box, extra, ...street.split('\n'), country === undefined ? land : ''];
  const parts = { lines, city, region, postcode, country: country ?? '' };
  return normalised('address', parts) as Address | null;
}

function birthOf(properties: readonly Property[]): Pick<Card, 'birthDate' | 'birthday'> {
  let birthday = '';
  for (const { name, value, params } of properties) {
    if (name !== 'BDAY') continue;
    const [, year = '--', month, day] =
      /^(\d{4}|--)-?(\d{2})-?(\d{2})(?:T|$)/.exec(value.trim()) ?? [];
    // Apple writes a year that stands for none, and names it beside the date.
    const isYearless = year === '--' || params.get('X-APPLE-OMIT-YEAR')?.includes(year);
    // Checked against a leap year, so that a 29 February counts.
    const date = `${isYearless ? '2000' : year}-${month}-${day}`;
    if (normalised('date', date) === null) continue;
    if (!isYearless) return { birthDate: date, birthday: '' };
    birthday ||= `${month}-${day}`;
  }
  return { birthDate: '', birthday };
}

/** Structured names go family, given, additional, prefix, suffix. */
function spokenName(value: string): string {
  const [family, given, additional, prefix, suffix] = componentsOf(value);
  return [prefix, given, additional, family, suffix].filter(Boolean).join(' ');
}

const unique = (values: (string | null)[]) => [...new Set(values.filter((v) => v !== null))];

function cardFrom(properties: readonly Property[]): Card | null {
  const all = (name: string) =>
    properties
      .filter((property) => property.name === name)
      .toSorted((a, b) => rankOf(a) - rankOf(b))
      .map(({ value }) => value)
      .filter((value) => value.trim());
  const first = (name: string) => unescape(all(name)[0] ?? '');

  const phones = unique(
    all('TEL').map((value) => unescape(value).replace(/^tel:/i, '').replace(/;.*$/s, '') || null),
  );
  const emails = unique(
    all('EMAIL').map((value) => {
      const address = unescape(value).replace(/^mailto:/i, '');
      return normalised('email', address) as string | null;
    }),
  );
  const [organisation = ''] = componentsOf(all('ORG')[0] ?? '');
  const own = first('FN') || spokenName(all('N')[0] ?? '');
  const name = (own || organisation || emails[0] || phones[0] || '').replace(/\s+/g, ' ');
  if (!name) return null;

  const showsCompany = [...all('KIND'), ...all('X-ABSHOWAS')].some((value) =>
    /^(org|company)$/i.test(value.trim()),
  );
  const isCompany = showsCompany || (organisation !== '' && (own || organisation) === organisation);
  return {
    isCompany,
    name,
    aliases: unique(all('NICKNAME').flatMap((value) => split(value, ',').map(unescape))).filter(
      (alias) => alias && alias !== name,
    ),
    company: isCompany ? '' : organisation,
    jobTitle: first('TITLE'),
    phones,
    emails,
    websites: unique(
      all('URL').map((value) => normalised('url', unescape(value)) as string | null),
    ),
    addresses: all('ADR').flatMap((value) => addressOf(value) ?? []),
    ...birthOf(properties),
    notes: all('NOTE').map(unescape).join('\n\n'),
  };
}

/**
 * Reads vCard 2.1, 3.0 and 4.0. A card that is cut off gives what there is of it, because the rest
 * of the file must not suffer for one bad entry.
 */
export function parseCards(bytes: Uint8Array<ArrayBuffer>): ParsedCards {
  const found: Property[][] = [];
  /** How many cards are open. One inside another is an agent or a relative of the outer one. */
  let depth = 0;
  for (const line of unfold(textOf(bytes))) {
    const boundary = BOUNDARY.exec(line)?.[1]?.toUpperCase();
    if (boundary === 'BEGIN') {
      const isInner = found.at(-1)?.at(-1)?.name === 'AGENT' && depth > 0;
      depth = isInner ? depth + 1 : 1;
      if (!isInner) found.push([]);
    } else if (boundary === 'END') {
      depth = Math.max(0, depth - 1);
    } else if (depth === 1) {
      const property = propertyOf(line);
      if (property) found.at(-1)?.push(property);
    }
  }
  const cards = found.map(cardFrom).filter((card) => card !== null);
  return { cards, unreadable: found.length - cards.length };
}
