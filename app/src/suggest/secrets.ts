import type { Suggestion } from '../pipeline/types.ts';

type Field = Suggestion['fields'][number];

const bare = (text: string) =>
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
