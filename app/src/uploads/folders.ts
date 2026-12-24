/** A file with the name of the folder it was in, which is empty for one chosen by itself. */
export interface Picked {
  file: File;
  folder: string;
}

/** What systems put into folders without anybody asking for it. */
function isLitter(name: string): boolean {
  return /^(\.|~\$)|^(thumbs\.db|desktop\.ini)$/i.test(name);
}

export interface Dropped {
  picked: Picked[];
  /** Names of files and folders that are gone meanwhile, or that the browser may not read. */
  unreadable: string[];
}

function joined(parts: Dropped[]): Dropped {
  return {
    picked: parts.flatMap(({ picked }) => picked),
    unreadable: parts.flatMap(({ unreadable }) => unreadable),
  };
}

async function childrenOf(
  folder: FileSystemDirectoryEntry,
): Promise<{ children: FileSystemEntry[]; isWhole: boolean }> {
  const reader = folder.createReader();
  const children: FileSystemEntry[] = [];
  for (;;) {
    // Browsers hand out a folder in parts, 100 entries at a time in Chromium.
    const part = await new Promise<FileSystemEntry[] | null>((resolve) =>
      reader.readEntries(resolve, () => resolve(null)),
    );
    if (!part?.length) return { children, isWhole: part !== null };
    children.push(...part);
  }
}

async function filesIn(entry: FileSystemEntry, folder: string): Promise<Dropped> {
  const { name } = entry;
  if (folder && isLitter(name)) return joined([]);
  if (entry.isFile) {
    const file = await new Promise<File | null>((resolve) =>
      (entry as FileSystemFileEntry).file(resolve, () => resolve(null)),
    );
    return file ? { picked: [{ file, folder }], unreadable: [] } : lost(name);
  }
  const { children, isWhole } = await childrenOf(entry as FileSystemDirectoryEntry);
  children.sort((a, b) => (a.name < b.name ? -1 : 1));
  const inside = await Promise.all(children.map((child) => filesIn(child, name)));
  return joined(isWhole ? inside : [...inside, lost(name)]);
}

function lost(name: string): Dropped {
  return { picked: [], unreadable: [name] };
}

/**
 * Everything that was dropped, with folders taken apart. Must be called while the event is handled,
 * because its data is gone afterwards.
 */
export async function droppedFiles(data: DataTransfer): Promise<Dropped> {
  const entries = [...data.items].flatMap((item) => item.webkitGetAsEntry() ?? []);
  if (entries.length === 0) return { picked: chosenFiles(data.files), unreadable: [] };
  return joined(await Promise.all(entries.map((entry) => filesIn(entry, ''))));
}

/** From a file input, which may have been one for folders. */
export function chosenFiles(files: Iterable<File>): Picked[] {
  return [...files].flatMap((file) => {
    const folder = file.webkitRelativePath?.split('/').at(-2) ?? '';
    return folder && isLitter(file.name) ? [] : [{ file, folder }];
  });
}

/**
 * Names for files that end up side by side. One that is taken already gets its folder in brackets,
 * or else a number.
 */
export function distinctNames(picked: readonly Picked[]): Map<File, string> {
  const taken = new Set<string>();
  const names = new Map<File, string>();
  for (const { file, folder } of picked) {
    const [, stem = '', ending = ''] = /^(.+?)(\.[^.]*)?$/s.exec(file.name) ?? [];
    let name = file.name;
    if (folder && taken.has(name.toLowerCase())) name = `${stem} (${folder})${ending}`;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${stem} (${n})${ending}`;
    taken.add(name.toLowerCase());
    names.set(file, name);
  }
  return names;
}
