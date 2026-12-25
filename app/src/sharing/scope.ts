import type { Member } from '../vault/formats.ts';

export interface ScopedItem {
  /** As in the tag `vf.kind`. */
  kind: string;
  category?: string;
  pageId?: string;
  fileId?: string;
}

/** What a member who sees only parts of a household can see at all. The rest is in `_system`. */
const SHAREABLE = new Set(['category', 'page', 'record', 'folder', 'file']);

/** `manifestId` tells the member's own manifest from those of others. */
export function covers(
  m: Pick<Member, 'role' | 'scope'> & Partial<Pick<Member, 'manifestId'>>,
  item: ScopedItem,
): boolean {
  if (m.role === 'owner' || m.role === 'full') return true;
  if (m.role === 'legacy') return false;
  if (item.kind === 'manifest') return !!m.manifestId && item.fileId === m.manifestId;
  if (!SHAREABLE.has(item.kind)) return false;
  return m.scope.some(({ kind, id }) => {
    switch (kind) {
      case 'category':
        return item.category === id;
      case 'page':
        return item.pageId === id;
      case 'file':
        return item.kind === 'file' && item.fileId === id;
    }
  });
}
