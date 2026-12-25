import type { OpenVault } from '../vault/open.ts';
import type { FileDest } from '../vault/ops/files.ts';

/** From the query of a screen that adds files. Without a page it means the Inbox. */
export function destOf(query: URLSearchParams): FileDest {
  const pageId = query.get('page');
  if (!pageId) return { to: 'inbox' };
  const folderId = query.get('folder');
  const slot = query.get('slot');
  return { to: 'page', pageId, ...(folderId ? { folderId } : slot ? { slot } : {}) };
}

export function queryOf(dest: FileDest): URLSearchParams {
  if (dest.to === 'inbox') return new URLSearchParams();
  const query = new URLSearchParams({ page: dest.pageId });
  if (dest.folderId !== undefined) query.set('folder', dest.folderId);
  else if (dest.slot !== undefined) query.set('slot', dest.slot);
  return query;
}

export function mayAdd(v: OpenVault, dest: FileDest): boolean {
  if (dest.to === 'inbox') return v.role !== 'partial';
  const page = v.model.pages.value.get(dest.pageId);
  if (!page?.can.canEdit || page.folderId === null) return false;
  return (
    dest.folderId === undefined || v.model.folders.value.get(dest.folderId)?.pageId === page.id
  );
}
