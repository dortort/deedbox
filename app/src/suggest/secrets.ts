import type { Suggestion } from '../pipeline/types.ts';
import type { VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { readTags } from '../vault/tags.ts';

type Field = Suggestion['fields'][number];

/** The letters and digits alone, by which two spellings of one number are the same. */
export const bare = (text: string) =>
  text
    .normalize('NFKC')
    .replaceAll(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();

/** Values to look for in other texts, however they are spelt there. */
export function secretsIn(values: readonly unknown[]): string[] {
  return (
    values
      .flat()
      .map((value) => (typeof value === 'string' ? bare(value) : ''))
      // One or two characters would be found in every sentence.
      .filter((secret) => secret.length > 2)
  );
}

export function holdsSecret(text: string, secrets: readonly string[]): boolean {
  const letters = bare(text);
  return secrets.some((secret) => letters.includes(secret));
}

/**
 * Leaves out each quote of an open field that repeats a sensitive value, as the coded lines of a
 * passport do. Only the fields that are sensitive themselves are masked and sealed.
 */
export function coverQuotes(fields: readonly Field[]): Field[] {
  const secrets = secretsIn(fields.filter(({ sensitive }) => sensitive).map(({ value }) => value));
  return fields.map((field) =>
    !field.sensitive && field.quote !== null && holdsSecret(field.quote, secrets)
      ? { ...field, quote: null }
      : field,
  );
}

/**
 * Whether no service may ever read a file: one of a record of the category Passwords, or a Family
 * summary, which repeats the sensitive values of the whole household.
 */
export function isNeverSent({ model }: OpenVault, { id, item, pageId }: VaultFile): boolean {
  const tags = readTags(item.appProperties);
  if (tags?.src === 'summary') return true;
  const pages = model.pages.peek();
  const home = pages.get(pageId ?? '');
  if ((home?.category ?? tags?.cat) === 'passwords') return true;
  return [...pages.values()].some(({ category, doc }) => {
    const link = doc.files[id];
    return category === 'passwords' && link !== undefined && !link.del;
  });
}
