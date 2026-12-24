import { live } from '../../sync/registers.ts';
import type { Page } from '../../vault/model.ts';

/** Also a record that has changed its type since, so that no account goes out of sight. */
export function hasAccounts(page: Page): boolean {
  return page.type?.id === 'contacts.company' || Object.keys(live(page.doc.accounts)).length > 0;
}
