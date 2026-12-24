import { findAll } from '@deedbox/registry/validators.ts';
import { fieldsOf, valueLines } from '../forms/values.ts';
import { live } from '../sync/registers.ts';
import { readAccountNumber, readField } from '../vault/fieldLock.ts';
import type { Page } from '../vault/model.ts';

/** What a model gets in place of a value that Deedbox covers on the screen too. */
export const HIDDEN = '(hidden)';

/** The sensitive values of a record, as far as they are unlocked. */
export function secretsOf(page: Page): string[] {
  const { declared, other } = fieldsOf(page.type, page.doc);
  const values = [...declared, ...other].flatMap((def) => {
    const read = def.sensitive ? readField(page, def.key) : null;
    return read?.state === 'value' ? valueLines(def, read.v) : [];
  });
  const numbers = Object.keys(live(page.doc.accountNumbers)).flatMap((id) => {
    const read = readAccountNumber(page, id);
    return read.state === 'value' ? [read.v] : [];
  });
  return [...values, ...numbers];
}

function patternOf(secret: string): RegExp | null {
  const letters = secret.match(/[\p{L}\p{N}]/gu) ?? [];
  // A short word would be found in many sentences that have nothing to do with it.
  if (letters.length < (/\p{N}/u.test(secret) ? 3 : 5)) return null;
  // People and printers put spaces, dots and line ends into long numbers.
  const spelt = letters.join(String.raw`[^\p{L}\p{N}]{0,3}`);
  return new RegExp(String.raw`(?<![\p{L}\p{N}])${spelt}(?![\p{L}\p{N}])`, 'giu');
}

/** Also covers copies of a sensitive value in a note or a document. */
export function hide(text: string, secrets: readonly string[]): string {
  return secrets.reduce((rest, secret) => {
    const pattern = patternOf(secret);
    return pattern ? rest.replaceAll(pattern, HIDDEN) : rest;
  }, text);
}

/** Bank account numbers and the coded lines of passports, which can be told by their form. */
export function hideNumbers(text: string): string {
  const found = findAll(text).filter(({ kind }) => kind === 'iban' || kind === 'mrz');
  return found.reduceRight(
    (rest, { start, end }) => rest.slice(0, start) + HIDDEN + rest.slice(end),
    text,
  );
}

/**
 * For the names of things in a record with locked values. Whether they repeat one cannot be told,
 * so whatever may be a number of a paper goes. A date may stay.
 */
export function hideLong(text: string): string {
  return text.replaceAll(/\d(?:[ .\-/]?\d){4,}/g, (found) =>
    /^\d{4}-\d\d-\d\d$/.test(found) ? found : HIDDEN,
  );
}
