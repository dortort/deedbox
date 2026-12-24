import type { PageType } from '@deedbox/registry';
import { pageType } from '@deedbox/registry';
import type { Address } from '@deedbox/registry/fields.ts';
import type { Candidate } from '../pipeline/types.ts';
import { pageDocument } from '../search/documents.ts';
import { live } from '../sync/registers.ts';
import { readAccountNumber, readField } from '../vault/fieldLock.ts';
import type { Page } from '../vault/model.ts';
import { nameKey, nameKeysOf } from '../vault/ops/connectionsMatch.ts';
import type { Embed } from './embed.ts';
import { literal } from './literal.ts';
import { similarity } from './vectors.ts';

/** Shorter numbers turn up in a document by accident. */
const SHORTEST_NUMBER = 5;
const LONGEST_NAME = 4;

const NAMED = 0.8;
const SAME_COMPANY = 0.4;
const SAME_PERSON = 0.15;
const SAME_TYPE = 0.1;
const LIKENESS = 0.3;

/** What a document says that a record can be recognised by. */
export interface Clues {
  text: string;
  names: ReadonlySet<string>;
  /** The year it names most often. */
  year: number | null;
}

/** Every run of words that could be a name, as `nameKey` spells it. */
function namesIn(text: string): Set<string> {
  // Passports separate names with '<'.
  const words = text.split(/[\s<]+/).filter((word) => /\p{L}/u.test(word));
  const names = new Set<string>();
  words.forEach((word, i) => {
    // Small letters begin no name, whatever they stand before.
    if (!/\p{Lu}/u.test(word)) return;
    for (let n = 1; n <= LONGEST_NAME; n += 1) {
      names.add(nameKey(words.slice(i, i + n).join(' ')));
    }
  });
  names.delete('');
  return names;
}

function mostFrequent(items: readonly string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return [...counts].toSorted(([, a], [, b]) => b - a)[0]?.[0];
}

export function cluesIn(text: string): Clues {
  const year = mostFrequent(text.match(/(?<![\p{L}\p{N}])(?:19|20)\d\d(?![\p{L}\p{N}])/gu) ?? []);
  return { text, names: namesIn(text), year: year === undefined ? null : Number(year) };
}

/** However it is spaced: a policy number is printed with blanks, dashes or neither. */
function hasNumber(text: string, number: string): boolean {
  const signs = [...number.replace(/^https?:\/\/(?:www\.)?/, '').matchAll(/[\p{L}\p{N}]/gu)];
  if (signs.length < SHORTEST_NUMBER || !/[\d.]/.test(number)) return false;
  const spelt = signs.map(([sign]) => literal(sign)).join(String.raw`[\s\-./@]?`);
  return new RegExp(String.raw`(?<![\p{L}\p{N}])${spelt}(?![\p{L}\p{N}])`, 'iu').test(text);
}

function isIdentified(page: Page, { text }: Clues): boolean {
  const numbers = [
    ...(page.type?.identifiers ?? []).map((key) => readField(page, key)),
    ...Object.keys(live(page.doc.accounts)).map((id) => readAccountNumber(page, id)),
  ];
  return numbers.some(
    (read) => read.state === 'value' && typeof read.v === 'string' && hasNumber(text, read.v),
  );
}

/** People need two names. Pets and companies are known by one. */
function isNamed(page: Page, { names }: Clues): boolean {
  const isPerson = /^(?:family|contacts)\.person$/.test(page.type?.id ?? '');
  if (!isPerson && !/^(?:family\.pet|contacts\.company)$/.test(page.type?.id ?? '')) return false;
  const least = isPerson ? 2 : 1;
  return [...nameKeysOf(page)].some((key) => key.split(' ').length >= least && names.has(key));
}

/** At a street and number that the document names. */
function isPlaceOf(page: Page, { text }: Clues): boolean {
  return (page.type?.fields ?? [])
    .filter(({ kind }) => kind === 'address')
    .some(({ key }) => {
      const read = readField(page, key);
      const [street = ''] = read.state === 'value' ? (read.v as Address).lines : [];
      if (!/\d/.test(street) || !/\p{L}/u.test(street)) return false;
      const spelt = street
        .trim()
        .split(/[\s,]+/)
        .map(literal)
        .join(String.raw`[\s,]+`);
      return new RegExp(String.raw`(?<![\p{L}\p{N}])${spelt}(?![\p{L}\p{N}])`, 'iu').test(text);
    });
}

function hasFieldOf(page: Page, target: RegExp, names: ReadonlySet<string>): boolean {
  return (page.type?.connects ?? []).some(({ type, byField }) => {
    if (!target.test(type) || !byField) return false;
    const read = readField(page, byField);
    if (read.state !== 'value') return false;
    const values = [read.v].flat().map((v) => (typeof v === 'object' && 'name' in v ? v.name : v));
    return values.some((v) => typeof v === 'string' && names.has(nameKey(v)));
  });
}

export interface Match {
  page: Page;
  /** Its number, name or address stands in the text. */
  isFound: boolean;
  isIdentified: boolean;
}

/** The records in use, with what the document says about each. */
export function matchRecords(pages: Iterable<Page>, clues: Clues): Match[] {
  return [...pages]
    .filter(({ doc, type }) => type && !doc.archived.v)
    .map((page) => {
      const identified = isIdentified(page, clues);
      return { page, isIdentified: identified, isFound: identified || isNamed(page, clues) };
    });
}

function byDetails({ page, isIdentified: identified, isFound }: Match, clues: Clues): number {
  if (identified) return 1;
  const isItsYear = page.type?.id === 'taxes.year' && yearOf(page) === clues.year;
  if (isFound || isItsYear || isPlaceOf(page, clues)) return NAMED;
  return (
    (hasFieldOf(page, /^contacts\.company$/, clues.names) ? SAME_COMPANY : 0) +
    (hasFieldOf(page, /\.person$/, clues.names) ? SAME_PERSON : 0)
  );
}

function yearOf(page: Page): number | null {
  const read = readField(page, 'year');
  return read.state === 'value' && typeof read.v === 'number' ? read.v : null;
}

/** The records that a document of these types of record can belong to, the best first. */
export async function rankRecords(
  matches: readonly Match[],
  clues: Clues,
  types: readonly string[],
  recordType: string | null,
  model: { embed: Embed; vector: Float32Array } | null,
): Promise<Candidate<string>[]> {
  const fitting = matches.filter(({ page }) => types.includes(page.type?.id ?? ''));
  const texts = fitting.map(({ page }) => {
    const { title, type: label, details } = pageDocument(page);
    return `${title}\n${label}\n${details}`;
  });
  const vectors = model ? await model.embed(texts) : [];
  return fitting
    .map((match, i) => {
      const known = byDetails(match, clues);
      const vector = vectors[i];
      const like = model && vector ? Math.max(0, similarity(model.vector, vector)) : 0;
      const isType = match.page.type?.id === recordType;
      const guess = known + (isType ? SAME_TYPE : 0) + LIKENESS * like;
      return { id: match.page.id, score: known >= NAMED ? known : Math.min(guess, NAMED) };
    })
    .toSorted((a, b) => b.score - a.score);
}

const connects = (from: PageType, to: Page) =>
  from.connects.some(({ type }) => type === to.type?.id);

/** Records the document names that a record of this type is usually connected to. */
export function relatedRecords(matches: readonly Match[], typeId: string): Page[] {
  const type = pageType(typeId);
  if (!type) return [];
  return matches
    .filter(({ isFound }) => isFound)
    .map(({ page }) => page)
    .filter(
      (page) => connects(type, page) || page.type?.connects.some((rule) => rule.type === typeId),
    );
}

/** Where on a record a document of this type is shown, such as the policy document. */
export function slotFor(recordType: string, documentType: string): string | null {
  const slots = pageType(recordType)?.slots ?? [];
  return slots.find(({ accepts }) => accepts.includes(documentType))?.id ?? null;
}
