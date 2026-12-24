import { signal } from '@preact/signals';
import { t } from './strings.ts';

/** From the search window. Kept in memory, because an address can be sent by anybody. */
export const pendingQuestion = signal<string | null>(null);

export function looksLikeQuestion(text: string): boolean {
  const said = text.trim();
  if (/\S.*[?？؟]$/s.test(said)) return true;
  const [first = '', ...rest] = said.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return rest.some(Boolean) && t('questionWords').split(' ').includes(first);
}
