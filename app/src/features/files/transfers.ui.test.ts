import { beforeEach, expect, it, vi } from 'vitest';
import { filesVault } from '../../vault/ops/files.testing.ts';
import { toast } from '../../shell/toasts.tsx';
import { downloadFiles, printFile } from './transfers.ts';

vi.mock('../../shell/toasts.tsx', () => ({ toast: vi.fn() }));

const files = [
  { id: 'a', name: 'Scan.pdf' },
  { id: 'b', name: 'Scan.pdf' },
  { id: 'c', name: 'Notes', item: { originalFilename: 'notes.txt', mimeType: 'text/plain' } },
  { id: 'big', name: 'Big.pdf', item: { size: '600000000', webViewLink: 'https://drive.example' } },
];
const { v } = filesVault({
  files,
  content: async (id) => {
    if (id === 'c') throw new Error('gone');
    return new Blob([`content of ${id}`]);
  },
});
const some = (...ids: string[]) => ids.flatMap((id) => v.model.files.value.get(id) ?? []);

const saved: { name: string; blob: Blob }[] = [];
beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(toast).mockClear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  saved.length = 0;
  let last = new Blob();
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    last = blob as Blob;
    return 'blob:x';
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ name: this.download, blob: last });
  });
});

/** From the headers of the files, because a time or a checksum can have any byte in it. */
function namesIn(archive: ArrayBuffer): string[] {
  const view = new DataView(archive);
  const starts = Array.from({ length: Math.max(0, view.byteLength - 30) }, (_, i) => i);
  return starts
    .filter((at) => view.getUint32(at, true) === 0x04_03_4b_50)
    .map((at) =>
      new TextDecoder().decode(new Uint8Array(archive, at + 30, view.getUint16(at + 26, true))),
    );
}

it('downloads one file as it is', async () => {
  await downloadFiles(v, some('a'));
  expect(saved.map(({ name }) => name)).toEqual(['Scan.pdf']);
  expect(await saved[0]?.blob.text()).toBe('content of a');
});

it('downloads several as one archive, under names that differ', async () => {
  await downloadFiles(v, some('a', 'b'));
  expect(saved.map(({ name }) => name)).toEqual(['Deedbox files.zip']);
  const archive = (await saved[0]?.blob.text()) ?? '';
  expect(archive.startsWith('PK')).toBe(true);
  for (const part of ['Scan.pdf', 'Scan (2).pdf', 'content of a', 'content of b']) {
    expect(archive).toContain(part);
  }
});

it('puts no path into the archive, whatever a file is called', async () => {
  const names = [
    { id: 'evil', name: '../../.config/autostart/x.pdf' },
    { id: 'slash', name: 'Invoice 3/2027.pdf' },
  ];
  const other = filesVault({ files: names, content: async () => new Blob(['x']) }).v;
  await downloadFiles(other, [...other.model.files.value.values()]);
  const found = namesIn(await (saved[0]?.blob ?? new Blob()).arrayBuffer());
  expect(found).toEqual(['.. .. .config autostart x.pdf', 'Invoice 3 2027.pdf']);
});

it('says when it cannot, instead of saving a part', async () => {
  await downloadFiles(v, some('a', 'c'));
  expect(toast).toHaveBeenLastCalledWith(expect.stringMatching(/could not be downloaded/));
  await downloadFiles(v, some('a', 'big'));
  expect(toast).toHaveBeenLastCalledWith('Choose at most 500 MB to download at once.');
  expect(saved).toEqual([]);
});

it('leaves what is too much to print to Google Drive', async () => {
  const print = vi.spyOn(window, 'print').mockImplementation(() => {});
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  await printFile(v, some('big')[0] ?? failed());
  const [text, options] = vi.mocked(toast).mock.lastCall ?? [];
  expect(text).toMatch(/too long to print/);
  await options?.action?.run();
  expect(open).toHaveBeenCalledWith('https://drive.example', '_blank', 'noopener');
  await printFile(v, some('c')[0] ?? failed());
  expect(toast).toHaveBeenLastCalledWith(expect.stringMatching(/could not be printed/));
  expect(print).not.toHaveBeenCalled();
});

function failed(): never {
  throw new Error('no such file');
}
