import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { canDismiss, dismiss, isDismissed } from '../../vault/ops/dismiss.ts';
import { createFolder } from '../../vault/ops/files.ts';

const suggestionId = (pageId: string) => `folders:${pageId}`;

const canonical = (name: string) => name.trim().toLowerCase();

/** The folders its type suggests that the record of a person does not have, by their names. */
export function missingFolders(v: OpenVault, page: Page): string[] {
  const has = new Set(
    [...v.model.folders.value.values()]
      .filter(({ pageId }) => pageId === page.id)
      .map(({ name }) => canonical(name)),
  );
  return (page.type?.folders ?? []).filter((name) => !has.has(canonical(name)));
}

export function offersFolders(v: OpenVault, page: Page): boolean {
  const folder = page.folderId === null ? undefined : v.model.item(page.folderId);
  const { doc } = page;
  return (
    page.type?.id === 'family.person' &&
    v.editable.value &&
    page.can.canEdit &&
    folder?.capabilities.canAddChildren === true &&
    !doc.archived.v &&
    !isDismissed(v, suggestionId(page.id)) &&
    missingFolders(v, page).length > 0
  );
}

export function declineFolders(v: OpenVault, pageId: string): Promise<void> {
  return dismiss(v, suggestionId(pageId));
}

/** One by one, and only what is missing, so that a run that failed can be repeated. */
export async function addFolders(v: OpenVault, pageId: string): Promise<void> {
  const page = v.model.pages.peek().get(pageId);
  if (!page) return;
  for (const name of missingFolders(v, page)) await createFolder(v, pageId, name);
  // Once, so that a folder somebody deletes later is not asked for again.
  if (canDismiss(v)) await declineFolders(v, pageId);
}
