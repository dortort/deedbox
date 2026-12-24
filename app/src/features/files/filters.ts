import { signal } from '@preact/signals';
import type { VaultFile } from '../../vault/model.ts';

export type Sort = 'newest' | 'oldest' | 'name' | 'largest';

export interface Filters {
  text: string;
  category: string;
  type: string;
  uploader: string;
  status: '' | VaultFile['status'];
  sort: Sort;
}

const NO_FILTERS: Filters = {
  text: '',
  category: '',
  type: '',
  uploader: '',
  status: '',
  sort: 'newest',
};

/** Outside the screen, so that they are still there after a look at one file. */
export const filters = signal<Filters>(NO_FILTERS);

export function clearFilters(): void {
  filters.value = { ...NO_FILTERS, sort: filters.peek().sort };
}

export function resetFilters(): void {
  filters.value = NO_FILTERS;
}

/** Without the text and the order. */
export function chosenFilters(f: Filters): number {
  return [f.category, f.type, f.uploader, f.status].filter(Boolean).length;
}
