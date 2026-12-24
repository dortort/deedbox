import type { FieldValue, Share } from '../formats.ts';
import { readField } from '../fieldLock.ts';
import type { Page } from '../model.ts';
import { connectionsOf } from './connections.ts';

const LEGAL_FORM =
  /^(ab|ag|as|bv|co|company|corp|corporation|gmbh|inc|incorporated|limited|llc|llp|ltd|nv|oy|plc|sa|sarl|sas|spa|srl)$/;

/** The words of a name in one order, without case, accents and the legal form of a company. */
export function nameKey(name: string): string {
  const words = name
    .normalize('NFKD')
    .replace(/\p{M}|['’.]/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  while (words.length > 1 && LEGAL_FORM.test(words.at(-1) ?? '')) words.pop();
  return words.toSorted().join(' ');
}

/** What is not sealed of a field, as the names it holds. */
function textsOf(page: Page, key: string): string[] {
  const read = readField(page, key);
  if (read.state !== 'value') return [];
  const value: FieldValue = read.v;
  if (typeof value === 'string') return [value];
  if (!Array.isArray(value)) return [];
  return value.map((entry: string | Share) => (typeof entry === 'string' ? entry : entry.name));
}

/** The keys of everything a person, a pet or a company is called. */
export function nameKeysOf(page: Page): Set<string> {
  const names = [page.title, ...textsOf(page, 'legalName'), ...textsOf(page, 'aliases')];
  return new Set(names.map(nameKey).filter(Boolean));
}

interface Rule {
  label: string;
  /** Whether a field names the other page. */
  isNamed: boolean;
}

function rulesFrom(page: Page, to: Page): Rule[] {
  const rules = (page.type?.connects ?? []).filter(({ type }) => type === to.type?.id);
  if (rules.length === 0) return [];
  const names = nameKeysOf(to);
  return rules.map(({ label, byField }) => ({
    label,
    isNamed:
      byField !== undefined && textsOf(page, byField).some((text) => names.has(nameKey(text))),
  }));
}

export interface ConnectionProposal {
  pageId: string;
  label: string;
}

/** Records that a field of one names and that nobody has connected or disconnected yet. */
export function proposeConnections(
  pages: ReadonlyMap<string, Page>,
  pageId: string,
): ConnectionProposal[] {
  const page = pages.get(pageId);
  if (!page) return [];
  const known = connectionsOf(pages, pageId);
  return [...pages.values()].flatMap((other) => {
    if (other.id === pageId || known.has(other.id) || other.doc.archived.v) return [];
    const rule = [...rulesFrom(page, other), ...rulesFrom(other, page)].find(
      ({ isNamed }) => isNamed,
    );
    return rule ? [{ pageId: other.id, label: rule.label }] : [];
  });
}

/** What a connection between two records is most likely about, when there is one answer. */
export function likelyLabel(a: Page, b: Page): string | undefined {
  const rules = [...rulesFrom(a, b), ...rulesFrom(b, a)];
  const labels = new Set(rules.map(({ label }) => label));
  return (
    rules.find(({ isNamed }) => isNamed)?.label ?? (labels.size === 1 ? [...labels][0] : undefined)
  );
}
