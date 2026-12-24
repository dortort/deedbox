import type { ActivityEvent } from '../vault/formats.ts';
import type { Page } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';

type Subject = Pick<ActivityEvent, 'file' | 'page'>;

const quoted = (name: string | undefined): string | null => (name ? `“${name}”` : null);
const isSecret = (page: Page | undefined) => page?.category === 'passwords';

/**
 * The names that an entry of the history may show. `stored` is what an event has kept, which can be
 * from before its record moved to Passwords. Null for what is there, and for what has no name.
 */
export function recordName({ model }: OpenVault, id: unknown, stored?: string): string | null {
  const page = model.pages.value.get(String(id));
  return isSecret(page) ? null : quoted(stored ?? page?.title);
}

export function fileName({ model }: OpenVault, e: Subject, stored?: string): string | null {
  const pages = model.pages.value;
  const file = model.files.value.get(e.file ?? '');
  const isHidden = isSecret(pages.get(file?.pageId ?? '')) || isSecret(pages.get(e.page ?? ''));
  return isHidden ? null : quoted(stored ?? file?.item.name);
}
