import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { changeType } from '../../vault/ops/pages.ts';
import { canAddTo } from '../../vault/rights.ts';

/** The folder has to follow, so somebody who was given only the record cannot convert it. */
export function canConvert(v: OpenVault, page: Page, category: 'family' | 'contacts'): boolean {
  const folder = page.folderId === null ? undefined : v.model.item(page.folderId);
  const parent = v.model.item(folder?.parents?.[0] ?? '');
  const canMove = page.can.canEdit && folder?.capabilities.canEdit === true && parent !== undefined;
  return canMove && canAddTo(v, category);
}

/** Every field stays in the record, also one that the new type does not show. */
export function convert(
  v: OpenVault,
  pageId: string,
  category: 'family' | 'contacts',
): Promise<void> {
  return changeType(v, pageId, `${category}.person`);
}
