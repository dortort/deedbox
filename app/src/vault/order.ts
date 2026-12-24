import { locale } from '../i18n/messages.ts';
import { live } from '../sync/registers.ts';
import type { VaultDoc } from './formats.ts';
import type { Page } from './model.ts';

/** Records nobody has put in order come after the others, by name. */
export function inOrder(pages: Iterable<Page>, order: VaultDoc['order'] = {}): Page[] {
  const positions = live(order);
  const at = ({ id }: Page) => positions[id]?.v ?? Infinity;
  return [...pages].toSorted((a, b) => {
    const [first, second] = [at(a), at(b)];
    if (first !== second) return first < second ? -1 : 1;
    return a.title.localeCompare(b.title, locale.value) || (a.id < b.id ? -1 : 1);
  });
}
