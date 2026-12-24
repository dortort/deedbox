import { describe, expect, it } from 'vitest';
import { chosenFiles, distinctNames, droppedFiles } from './folders.ts';
import type { Picked } from './folders.ts';

type Tree = { [name: string]: Inside };
/** Null is a file. */
type Inside = Tree | 'unreadable' | null;

const file = (name: string, path = '') =>
  Object.defineProperty(new File(['x'], name), 'webkitRelativePath', { value: path });

/** Like Chromium, it hands out a folder in parts. */
function entryOf(name: string, inside: Inside): FileSystemEntry {
  if (inside === 'unreadable') {
    const reject = (_: unknown, no: (e: Error) => void) =>
      no(new DOMException('', 'NotFoundError'));
    const isFile = name.includes('.');
    const reader = { readEntries: reject };
    return { name, isFile, file: reject, createReader: () => reader } as unknown as FileSystemEntry;
  }
  if (inside === null) {
    return {
      name,
      isFile: true,
      file: (resolve: (f: File) => void) => resolve(file(name)),
    } as unknown as FileSystemEntry;
  }
  return {
    name,
    isFile: false,
    createReader() {
      const left = Object.entries(inside).map(([key, value]) => entryOf(key, value));
      return {
        readEntries: (resolve: (e: FileSystemEntry[]) => void) => resolve(left.splice(0, 2)),
      };
    },
  } as unknown as FileSystemEntry;
}

function drop(tree: Tree): DataTransfer {
  const items = Object.entries(tree).map(([name, inside]) => ({
    webkitGetAsEntry: () => entryOf(name, inside),
  }));
  return { items, files: [] } as unknown as DataTransfer;
}

const shown = (picked: Picked[]) => picked.map((p) => `${p.folder}/${p.file.name}`);

describe('droppedFiles', () => {
  it('takes folders apart at any depth, in the order of their names', async () => {
    const { picked: found } = await droppedFiles(
      drop({
        Taxes: { '2025': { 'b.pdf': null, 'a.pdf': null, 'c.pdf': null } },
        'deed.pdf': null,
      }),
    );
    expect(shown(found)).toEqual(['2025/a.pdf', '2025/b.pdf', '2025/c.pdf', '/deed.pdf']);
  });

  it('leaves out what a system adds to folders, but not what was dropped by itself', async () => {
    const litter = {
      '.DS_Store': null,
      'Thumbs.db': null,
      '~$will.docx': null,
      '.git': { a: null },
    };
    const { picked: found } = await droppedFiles(
      drop({ Legal: { ...litter, 'will.docx': null }, '.env': null }),
    );
    expect(shown(found)).toEqual(['Legal/will.docx', '/.env']);
  });

  it('falls back to the plain list of files', async () => {
    const item = { webkitGetAsEntry: () => null };
    const data = { items: [item], files: [file('a.pdf')] } as unknown as DataTransfer;
    expect(shown((await droppedFiles(data)).picked)).toEqual(['/a.pdf']);
  });

  it('takes what can be read, and names the rest', async () => {
    const data = drop({
      'gone.pdf': 'unreadable',
      'good.pdf': null,
      Taxes: { '2025': 'unreadable', 'gone.docx': 'unreadable', 'return.pdf': null },
    });
    const found = await droppedFiles(data);
    expect(shown(found.picked)).toEqual(['/good.pdf', 'Taxes/return.pdf']);
    expect(found.unreadable).toEqual(['gone.pdf', '2025', 'gone.docx']);
  });

  it('keeps the part of a folder that it got', async () => {
    const parts: (() => FileSystemEntry[])[] = [() => [entryOf('a.pdf', null)]];
    const folder = {
      name: 'Taxes',
      createReader: () => ({
        readEntries(resolve: (e: FileSystemEntry[]) => void, reject: (e: Error) => void) {
          const next = parts.shift();
          if (next) resolve(next());
          else reject(new DOMException('gone', 'NotFoundError'));
        },
      }),
    };
    const items = [{ webkitGetAsEntry: () => folder }];
    const found = await droppedFiles({ items } as unknown as DataTransfer);
    expect(shown(found.picked)).toEqual(['Taxes/a.pdf']);
    expect(found.unreadable).toEqual(['Taxes']);
  });
});

it('chosenFiles knows the folder from the path a folder input gives', () => {
  const files = [
    file('a.pdf', 'Home/Policies/a.pdf'),
    file('.DS_Store', 'Home/.DS_Store'),
    file('b.pdf'),
  ];
  expect(shown(chosenFiles(files))).toEqual(['Policies/a.pdf', '/b.pdf']);
});

describe('distinctNames', () => {
  const names = (...paths: string[]) => [
    ...distinctNames(
      paths.map((path) => {
        const [folder = '', name = ''] = path.split('/');
        return { folder, file: file(name) };
      }),
    ).values(),
  ];

  it('tells files of one name apart by their folder, then by a number', () => {
    expect(names('2024/scan.pdf', '2025/Scan.pdf', '2025/scan.pdf', '/scan.pdf')).toEqual([
      'scan.pdf',
      'Scan (2025).pdf',
      'scan (2).pdf',
      'scan (3).pdf',
    ]);
  });

  it('leaves names alone that differ, and copes with those without an ending', () => {
    expect(names('a/x.pdf', 'b/y.pdf')).toEqual(['x.pdf', 'y.pdf']);
    expect(names('/scan', 'b/scan', '/a.tar.gz', 'c/a.tar.gz')).toEqual([
      'scan',
      'scan (b)',
      'a.tar.gz',
      'a.tar (c).gz',
    ]);
  });
});
