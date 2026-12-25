import institutions from '@deedbox/registry/institutions.json' with { type: 'json' };
import { literal } from './literal.ts';
import type { FieldValue } from '../vault/formats.ts';
import type { Page } from '../vault/model.ts';
import { nameKey, nameKeysOf } from '../vault/ops/connectionsMatch.ts';

export interface Institution {
  name: string;
  /** Without the names that are also everyday words. */
  aliases: string[];
  country: string;
  website: string;
  phone?: string;
}

const COMPANY = 'contacts.company';

const directory: readonly Institution[] = institutions;

/** One letter stays one letter, so that a place in the result is the same place in the text. */
const plain = (text: string) =>
  text
    .replaceAll(/\p{L}/gu, (letter) =>
      letter.length > 1 ? letter : letter.normalize('NFD').charAt(0),
    )
    .replaceAll('’', "'");

const byName = new Map(
  directory.flatMap((one) =>
    [one.name, ...one.aliases].map((name) => [plain(name).toLowerCase(), one] as const),
  ),
);

const NAMES = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:${[...byName.keys()]
    // The longest first, or 'Allianz' would hide 'Allianz Australia'.
    .toSorted((a, b) => b.length - a.length)
    .map((name) => literal(name).replaceAll(' ', String.raw`\s+`))
    .join('|')})(?![\p{L}\p{N}])`,
  'giu',
);

export interface Mention {
  institution: Institution;
  start: number;
  end: number;
}

/** The institution a text names most often, where it first does. */
export function institutionIn(text: string): Mention | null {
  const counts = new Map<Institution, { mention: Mention; n: number }>();
  for (const { 0: match, index } of plain(text).matchAll(NAMES)) {
    const institution = byName.get(match.toLowerCase().replaceAll(/\s+/g, ' '));
    // 'eir' and 'tiaa' in small letters are not names.
    if (!institution || !/^[\p{Lu}\p{N}]/u.test(match)) continue;
    const mention = { institution, start: index, end: index + match.length };
    const known = counts.get(institution) ?? { mention, n: 0 };
    counts.set(institution, { ...known, n: known.n + 1 });
  }
  const [most] = [...counts.values()].toSorted((a, b) => b.n - a.n);
  return most?.mention ?? null;
}

/** So that British Gas is not taken for a bill for gas. Every other word stays where it is. */
export const withoutInstitutions = (text: string): string =>
  plain(text).replaceAll(NAMES, (name) => ' '.repeat(name.length));

const keysOf = ({ name, aliases }: Institution) => [name, ...aliases].map(nameKey);

/** The company record of an institution, under whichever of its names. */
export function companyFor(pages: Iterable<Page>, institution: Institution): Page | undefined {
  const keys = keysOf(institution);
  return [...pages].find((page) => {
    if (page.type?.id !== COMPANY || page.doc.archived.v) return false;
    const names = nameKeysOf(page);
    return keys.some((key) => names.has(key));
  });
}

/** What a new company record starts with, or null for a name the directory does not have. */
export function newCompany(
  name: string,
): { type: string; title: string; fields: Record<string, FieldValue> } | null {
  const found = byName.get(plain(name).toLowerCase());
  if (!found) return null;
  const { aliases, website, phone } = found;
  const fields = { website, ...(aliases.length > 0 && { aliases }), ...(phone && { phone }) };
  return { type: COMPANY, title: found.name, fields };
}
