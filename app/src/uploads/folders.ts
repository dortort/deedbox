/** A file with the name of the folder it was in, which is empty for one chosen by itself. */
export interface Picked {
  file: File;
  folder: string;
}

/** What systems put into folders without anybody asking for it. */
function isLitter(name: string): boolean {
  return /^(\.|~\$)|^(thumbs\.db|desktop\.ini)$/i.test(name);
}

async function childrenOf(folder: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = folder.createReader();
  const all: FileSystemEntry[] = [];
  for (;;) {
    // Browsers hand out a folder in parts, 100 entries at a time in Chromium.
    const part = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (part.length === 0) return all;
    all.push(...part);
  }
}

async function filesIn(entry: FileSystemEntry, folder: string): Promise<Picked[]> {
  if (folder && isLitter(entry.name)) return [];
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject),
    );
    return [{ file, folder }];
  }
  const children = await childrenOf(entry as FileSystemDirectoryEntry);
  children.sort((a, b) => (a.name < b.name ? -1 : 1));
  const inside = await Promise.all(children.map((child) => filesIn(child, entry.name)));
  return inside.flat();
}

/**
 * Everything that was dropped, with folders taken apart. Must be called while the event is handled,
 * because its data is gone afterwards.
 */
export function droppedFiles(data: DataTransfer): Promise<Picked[]> {
  const entries = [...data.items].flatMap((item) => item.webkitGetAsEntry() ?? []);
  if (entries.length === 0) return Promise.resolve(chosenFiles(data.files));
  return Promise.all(entries.map((entry) => filesIn(entry, ''))).then((all) => all.flat());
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
