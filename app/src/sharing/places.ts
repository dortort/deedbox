import type { Entry } from './manifests.ts';

/** Somewhere in Google Drive that a person can open, whether or not Deedbox has access. */
export interface Place {
  id: string;
  kind: 'household' | 'folder' | 'file';
  pageId: string | null;
  url: string;
}

const FOLDERS = new Set(['vault', 'system', 'inbox', 'category', 'page', 'folder']);

/** Where the items with these IDs are: the folder of a record rather than all that is in it. */
export function placesOf(entries: readonly [string, Entry][], ids: readonly string[]): Place[] {
  const folders = new Map(
    entries.flatMap(([id, { kind, pageId }]) => (kind === 'page' ? [[pageId, id]] : [])),
  );
  const byId = new Map(entries);
  const household = entries.find(([, { kind }]) => kind === 'vault')?.[0];
  const places = new Map<string, Place>();
  for (const id of ids) {
    const entry = byId.get(id);
    if (!entry) continue;
    const { pageId } = entry;
    const top = household ?? (pageId === null ? undefined : folders.get(pageId)) ?? id;
    const isFolder = top !== id || FOLDERS.has(entry.kind);
    places.set(top, {
      id: top,
      kind: top === household ? 'household' : isFolder ? 'folder' : 'file',
      pageId,
      url: isFolder
        ? `https://drive.google.com/drive/folders/${encodeURIComponent(top)}`
        : `https://drive.google.com/file/d/${encodeURIComponent(top)}/view`,
    });
  }
  return [...places.values()];
}
