import type { Category, PageType } from '@deedbox/registry';
import { locale, registryLabel } from '../../i18n/messages.ts';
import { live } from '../../sync/registers.ts';
import type { VaultDoc } from '../../vault/formats.ts';
import type { Page } from '../../vault/model.ts';
import { titleOf } from './names.ts';
import { t } from './strings.ts';

export interface Group {
  id: string;
  label: string;
  pages: Page[];
}

/** Records nobody has put in order come after the others, by name. */
export function inOrder(pages: Iterable<Page>, order: VaultDoc['order'] = {}): Page[] {
  const positions = live(order);
  const at = ({ id }: Page) => positions[id]?.v ?? Infinity;
  return [...pages].toSorted((a, b) => {
    const [first, second] = [at(a), at(b)];
    if (first !== second) return first < second ? -1 : 1;
    return titleOf(a).localeCompare(titleOf(b), locale.value) || (a.id < b.id ? -1 : 1);
  });
}

const nameOf = ({ group, label }: PageType) => group ?? label;

/** By type, in the order of the registry. Records of a type this build does not know come last. */
export function groupPages(category: Category, pages: readonly Page[]): Group[] {
  const groups = new Map<string, Group>();
  for (const type of category.types) {
    const name = nameOf(type);
    if (!groups.has(name)) groups.set(name, { id: name, label: registryLabel(name), pages: [] });
  }
  const others: Group = { id: '', label: t('otherType'), pages: [] };
  for (const page of pages) {
    const group = page.type && groups.get(nameOf(page.type));
    (group ?? others).pages.push(page);
  }
  return [...groups.values(), others].filter((group) => group.pages.length > 0);
}

/** The whole order after some of it was rearranged: the others keep their places. */
export function rearranged(all: readonly string[], part: readonly string[]): string[] {
  const moving = new Set(part);
  const next = part.values();
  return all.map((id) => (moving.has(id) ? (next.next().value ?? id) : id));
}
