import type { Category, PageType } from '@deedbox/registry';
import { registryLabel } from '../../i18n/messages.ts';
import type { Page } from '../../vault/model.ts';
import { t } from './strings.ts';

export interface Group {
  id: string;
  label: string;
  pages: Page[];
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
