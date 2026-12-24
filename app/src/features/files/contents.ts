import { registryLabel } from '../../i18n/messages.ts';
import type { Page, VaultFile, VaultFolder } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';

export interface FileEntryView {
  kind: 'file';
  id: string;
  label: string;
  file: VaultFile;
  /** It is filed in another record and only shown here too. */
  isLinked: boolean;
}

export interface FolderView {
  kind: 'folder';
  id: string;
  label: string;
  folder: VaultFolder;
  files: FileEntryView[];
}

export interface PageContents {
  entries: (FileEntryView | FolderView)[];
  /** Folders the record type provides for that nothing has been put into yet. */
  slots: { id: string; label: string }[];
  /** With those in folders. */
  count: number;
}

/**
 * Without the second folder of a slot as long as it is empty. Two devices can both make one, and it
 * has to wait for uploads that may be under way before it can go.
 */
export function foldersOf(v: OpenVault, pageId: string): VaultFolder[] {
  const folders = [...v.model.folders.value.values()].filter((f) => f.pageId === pageId);
  const filled = new Set([...v.model.files.value.values()].map(({ folderId }) => folderId));
  return folders.filter(({ id, slot }) => {
    const isFirst = folders.find((folder) => folder.slot === slot)?.id === id;
    return slot === null || isFirst || filled.has(id);
  });
}

export function contentsOf(v: OpenVault, page: Page): PageContents {
  const all = v.model.files.value;
  const positions = page.doc.order;
  const files: FileEntryView[] = [];
  for (const file of all.values()) {
    const { id, item, pageId } = file;
    const register = page.doc.files[id];
    const isLinked =
      pageId !== page.id && register?.v?.linkedFrom !== undefined && register.del !== true;
    if (pageId === page.id || isLinked) {
      files.push({ kind: 'file', id, label: item.name, file, isLinked });
    }
  }
  const folders = foldersOf(v, page.id);
  const slots = page.type?.slots ?? [];

  const place = ({ id }: { id: string }) => positions[id]?.v ?? Number.MAX_SAFE_INTEGER;
  const madeAt = ({ file }: FileEntryView) =>
    page.doc.files[file.id]?.v?.addedAt ?? file.item.createdTime;
  const byPlace = (a: FileEntryView, b: FileEntryView) =>
    place(a) - place(b) || (madeAt(a) < madeAt(b) ? -1 : 1);
  files.sort(byPlace);

  const folderViews = folders
    .map((folder): FolderView => ({
      kind: 'folder',
      id: folder.id,
      label: folder.name,
      folder,
      files: files.filter(({ file, isLinked }) => !isLinked && file.folderId === folder.id),
    }))
    .toSorted((a, b) => Number(b.folder.slot !== null) - Number(a.folder.slot !== null));
  const inFolders = new Set(folderViews.flatMap((folder) => folder.files));
  const loose = files.filter((file) => !inFolders.has(file));
  // Sorting is stable, so what nobody has placed keeps folders before files.
  const entries = [...folderViews, ...loose].toSorted((a, b) => place(a) - place(b));

  return {
    entries,
    slots: slots
      .filter(({ id }) => !folders.some(({ slot }) => slot === id))
      .map(({ id, folder }) => ({ id, label: registryLabel(folder) })),
    count: files.length,
  };
}
