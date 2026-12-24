import { findAll } from '@deedbox/registry/validators.ts';
import { fieldsOf, valueLines } from '../forms/values.ts';
import { live } from '../sync/registers.ts';
import { readAccountNumber, readField } from '../vault/fieldLock.ts';
import type { Register } from '../vault/formats.ts';
import type { Page } from '../vault/model.ts';

/** What a model gets in place of a value that Deedbox covers on the screen too. */
export const HIDDEN = '(hidden)';

/**
 * The sensitive values of a record, as far as they are unlocked. Those that are `unsealed` are the
 * same on every device.
 */
export function secretsOf(page: Page, which: 'unlocked' | 'unsealed' = 'unlocked'): string[] {
  const { accountNumbers, fields } = page.doc;
  const counts = (register: Register<unknown> | undefined) =>
    which === 'unlocked' || register?.e === undefined;
  const { declared, other } = fieldsOf(page.type, page.doc);
  const values = [...declared, ...other].flatMap((def) => {
    const read = def.sensitive && counts(fields[def.key]) ? readField(page, def.key) : null;
    return read?.state === 'value' ? valueLines(def, read.v) : [];
  });
  const numbers = Object.entries(live(accountNumbers)).flatMap(([id, register]) => {
    const read = counts(register) ? readAccountNumber(page, id) : null;
    return read?.state === 'value' ? [read.v] : [];
  });
  return [...values, ...numbers];
}

const lettersOf = (secret: string) => secret.match(/[\p{L}\p{N}]/gu) ?? [];
const hasDigit = (text: string) => /\p{N}/u.test(text);

/**
 * Whether to look for a value in the texts of all other records too. A place such as "Kitchen" or
 * a short code would be found where it means something else.
 */
export function isDistinct(secret: string): boolean {
  return lettersOf(secret).length >= (hasDigit(secret) ? 5 : 12);
}

function patternOf(secret: string): string | null {
  const letters = lettersOf(secret);
  // A short word would be found in many sentences that have nothing to do with it.
  if (letters.length < (hasDigit(secret) ? 3 : 5)) return null;
  // People and printers put spaces, dots and line ends into long numbers.
  return letters.join(String.raw`[^\p{L}\p{N}]{0,3}`);
}

/** Also covers copies of a sensitive value in a note or a document. */
export function hiderOf(secrets: Iterable<string>): (text: string) => string {
  const patterns = [...new Set(secrets)]
    // Or a value that begins with another one would keep its end.
    .toSorted((a, b) => b.length - a.length)
    .flatMap((secret) => patternOf(secret) ?? []);
  if (patterns.length === 0) return (text) => text;
  const any = `(?:${patterns.join('|')})`;
  const pattern = new RegExp(String.raw`(?<![\p{L}\p{N}])${any}(?![\p{L}\p{N}])`, 'giu');
  return (text) => text.replaceAll(pattern, HIDDEN);
}

/** Bank account numbers and the coded lines of passports, which can be told by their form. */
export function hideNumbers(text: string): string {
  const found = findAll(text).filter(({ kind }) => kind === 'iban' || kind === 'mrz');
  return found.reduceRight(
    (rest, { start, end }) => rest.slice(0, start) + HIDDEN + rest.slice(end),
    text,
  );
}

const NUMBER = String.raw`(?<![\p{L}\p{N}]|[\p{L}\p{N}][-/])\d+(?:[ .\-/]?\d+)*(?![\p{L}\p{N}]|[-/][\p{L}\p{N}])`;
const WORD = String.raw`[\p{L}\p{N}]+(?:[-/][\p{L}\p{N}]+)*`;
const numberOrWord = new RegExp(`${NUMBER}|${WORD}`, 'gu');
const isDateOrYear = (text: string) => /^(?:\d{4}-\d\d-\d\d|(?:19|20)\d\d)$/.test(text);

/**
 * For the names of things in a record with locked values. Whether they repeat one cannot be told,
 * so whatever may be a code or the number of a paper goes. A date and a year may stay.
 */
export function hideLong(text: string): string {
  return text.replaceAll(numberOrWord, (found) =>
    hasDigit(found) && lettersOf(found).length > 2 && !isDateOrYear(found) ? HIDDEN : found,
  );
}
