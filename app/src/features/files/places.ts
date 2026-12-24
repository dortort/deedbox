import { registryLabel } from '../../i18n/messages.ts';
import { householdName } from '../../shell/households.ts';
import type { Page, VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import type { FileDest } from '../../vault/ops/files.ts';
import { t } from './strings.ts';

/** From the query of `/add`, which other features link to. Without a page it means the Inbox. */
export function destOf(query: URLSearchParams): FileDest {
  const pageId = query.get('page');
  if (!pageId) return { to: 'inbox' };
  const folderId = query.get('folder');
  const slot = query.get('slot');
  return { to: 'page', pageId, ...(folderId ? { folderId } : slot ? { slot } : {}) };
}

export function addHref(dest: FileDest): string {
  if (dest.to === 'inbox') return '/add';
  const query = new URLSearchParams({ page: dest.pageId });
  if (dest.folderId !== undefined) query.set('folder', dest.folderId);
  else if (dest.slot !== undefined) query.set('slot', dest.slot);
  return `/add?${query}`;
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

export function mayAdd(v: OpenVault, dest: FileDest): boolean {
  if (dest.to === 'inbox') return v.role !== 'partial';
  const page = v.model.pages.value.get(dest.pageId);
  if (!page?.can.canEdit || page.folderId === null) return false;
  return (
    dest.folderId === undefined || v.model.folders.value.get(dest.folderId)?.pageId === page.id
  );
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
