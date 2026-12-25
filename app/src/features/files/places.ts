import { registryLabel } from '../../i18n/messages.ts';
import { householdName } from '../../shell/households.ts';
import { destOf, queryOf } from '../../uploads/dest.ts';
import type { Page, VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import type { FileDest } from '../../vault/ops/files.ts';
import { t } from './strings.ts';

export function addHref(dest: FileDest): string {
  const query = queryOf(dest).toString();
  return query ? `/add?${query}` : '/add';
}

/** What a file dropped on this screen is meant for. Null where dropping makes no sense. */
export function dropDestOf(path: string, query: URLSearchParams): FileDest | null {
  const [, screen, id] = path.split('/');
  if (screen === 'p' && id) return { to: 'page', pageId: decodeURIComponent(id) };
  if (screen === 'add') return destOf(query);
  return ['', 'files', 'inbox'].includes(screen ?? '') && id === undefined ? { to: 'inbox' } : null;
}

/** The pages this person can put files on, by title. */
export function openPages(v: OpenVault) {
  return [...v.model.pages.value.values()]
    .filter((page) => page.can.canEdit && page.folderId !== null && !page.doc.archived.v)
    .toSorted((a, b) => a.title.localeCompare(b.title));
}

/** Reads well in a sentence and by itself. */
export function placeOf(v: OpenVault, dest: FileDest): string {
  if (dest.to === 'inbox') return t('inboxPlace');
  const page = v.model.pages.value.get(dest.pageId);
  const record = page?.title ?? t('sharedWithYou');
  const slot = page?.type?.slots?.find(({ id }) => id === dest.slot);
  const folder =
    dest.folderId === undefined
      ? slot && registryLabel(slot.folder)
      : v.model.folders.value.get(dest.folderId)?.name;
  return folder ? t('inPlace', { record, folder }) : record;
}

export function whereIs({ pageId, folderId, status }: VaultFile): FileDest | null {
  if (pageId === null) return status === 'inbox' ? { to: 'inbox' } : null;
  return { to: 'page', pageId, ...(folderId !== null && { folderId }) };
}

export function placeOfFile(v: OpenVault, file: VaultFile): string {
  const dest = whereIs(file);
  if (dest?.to === 'inbox') return t('inbox');
  if (file.item.parents?.includes(v.id)) return householdName(v);
  return dest && v.model.pages.value.has(dest.pageId) ? placeOf(v, dest) : t('sharedWithYou');
}

/** The pages a file is shown on besides the one it is filed in. */
export function linkedPages(v: OpenVault, fileId: string): Page[] {
  return [...v.model.pages.value.values()].filter(({ doc }) => {
    const register = doc.files[fileId];
    return register?.v?.linkedFrom !== undefined && register.del !== true;
  });
}

/** Whether `trashFile` can do something for this person. */
export function mayTrash(v: OpenVault, { can, pageId }: VaultFile): boolean {
  if (!v.editable.value) return false;
  if (can.canTrash) return true;
  return pageId === null ? can.canEdit : v.model.pages.value.get(pageId)?.can.canEdit === true;
}
