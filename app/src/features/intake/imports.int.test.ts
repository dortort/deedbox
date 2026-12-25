import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import { wouldLose } from '../../core/unsaved.ts';
import type { DriveItem } from '../../google/drive.ts';
import { replaceFile, uploadFile } from '../../google/upload.ts';
import type { OpenVault, VaultRef } from '../../vault/open.ts';
import type { FileDest } from '../../vault/ops/files.ts';
import { trashFile } from '../../vault/ops/files.ts';
import { openPages } from '../../vault/rights.ts';
import { clearFinished, copyAgain, forgetImports, imports, pickFromDrive } from './imports.ts';

const INBOX: FileDest = { to: 'inbox' };
const PDF = 'application/pdf';

let w: World;
let ann: FakeUser;
let ref: VaultRef;
let v: OpenVault;
beforeEach(async () => {
  w = world();
  ann = w.person('ann');
  const inbox = [{ name: 'Known.pdf', content: 'the same' }];
  ref = await seedVault(w.google, ann, { name: 'Home', inbox });
  v = await w.open(ann, ref);
});
afterEach(forgetImports);

it('keeps the page from closing until everything is copied', async () => {
  const items = [await scan('One.pdf'), await scan('Two.pdf')];
  expect(wouldLose.value).toBe(false);
  const during: boolean[] = [];
  const stop = imports.subscribe((rows) => {
    if (rows.some(({ status }) => status === 'copied')) during.push(wouldLose.value);
  });
  await pick(items);
  stop();
  expect(during).toEqual([true, true, true]);
  expect(wouldLose.value).toBe(false);
});

/** A file outside the household, as a scanner leaves it. */
function scan(name: string, body: BlobPart = name, type = PDF): Promise<DriveItem> {
  const file = new File([body], name, { type });
  return uploadFile(v.app.upload, { name, parents: ['root'] }, file, {});
}
function pick(items: DriveItem[], at = v, dest = INBOX): Promise<boolean> {
  const ids = items.map(({ id }) => id);
  vi.spyOn(at.app.picker, 'pick').mockResolvedValueOnce(ids);
  return pickFromDrive(at, dest);
}
const shown = () => imports.value.map(({ name, status }) => [name, status]);
const inbox = () => w.tree('Home/Inbox').map((path) => path.slice('Home/Inbox/'.length));
const fileOf = (id: string | null | undefined) => v.model.files.value.get(id ?? '');

it('copies what was picked once, and leaves the originals alone', async () => {
  const items = [await scan('Policy.pdf'), await scan('Photo.jpg', 'photo', 'image/jpeg')];
  const before = items.map(({ id }) => structuredClone(w.google.files.get(id)));
  expect(await pick(items)).toBe(true);
  expect(shown()).toEqual([
    ['Policy.pdf', 'copied'],
    ['Photo.jpg', 'copied'],
  ]);
  const [first] = imports.value;
  expect(fileOf(first?.fileId)).toMatchObject({ status: 'inbox' });
  expect(fileOf(first?.fileId)?.item.appProperties).toMatchObject({
    'vf.src': 'drive',
    'vf.from': items[0]?.id,
  });
  expect(items.map(({ id }) => w.google.files.get(id))).toEqual(before);

  await pick(items);
  expect(shown()).toEqual([
    ['Policy.pdf', 'known'],
    ['Photo.jpg', 'known'],
  ]);
  expect(imports.value[0]?.fileId).toBe(first?.fileId);
  expect(inbox().filter((name) => name === 'Policy.pdf')).toHaveLength(1);
  clearFinished();
  expect(imports.value).toEqual([]);
});

it('knows on every device what was copied, also when the copy has changed since', async () => {
  const item = await scan('Policy.pdf');
  await pick([item]);
  const copy = imports.value[0]?.fileId ?? '';
  const other = await w.open(ann, ref);
  await replaceFile(v.app.upload, copy, new File(['signed'], 'Policy.pdf', { type: PDF }), {});
  await pick([item], other);
  expect(shown()).toEqual([['Policy.pdf', 'known']]);
  expect(imports.value[0]?.fileId).toBe(copy);
});

it('takes a file again that has changed, or whose copy was deleted', async () => {
  const item = await scan('Statement.pdf');
  await pick([item]);
  await w.clock.advance(60_000);
  const next = new File(['next month'], 'Statement.pdf', { type: PDF });
  await replaceFile(v.app.upload, item.id, next, {});
  await pick([item]);
  expect(shown()).toEqual([['Statement.pdf', 'copied']]);
  expect(inbox().filter((name) => name === 'Statement.pdf')).toHaveLength(2);

  const copies = [...v.model.files.value.values()].filter(({ item: { name } }) =>
    name.startsWith('Statement'),
  );
  for (const { id } of copies) await trashFile(v, id);
  await pick([item]);
  expect(shown()).toEqual([['Statement.pdf', 'copied']]);
});

it('recognises the same content, and copies it again only when asked', async () => {
  await pick([await scan('From the scanner.pdf', 'the same')]);
  const [row] = imports.value;
  expect(row?.status).toBe('known');
  expect(fileOf(row?.fileId)?.item.name).toBe('Known.pdf');
  if (row) await copyAgain(v, row);
  expect(shown()).toEqual([['From the scanner.pdf', 'copied']]);
  expect(inbox().toSorted()).toEqual(['', 'From the scanner.pdf', 'Known.pdf']);
});

it('refuses what is no PDF or photo, whatever the Picker returns', async () => {
  const page = await scan('page.pdf', '<script>', 'text/html');
  const folder = await v.app.drive.createFolder({ name: 'Scans.pdf', parents: ['root'] });
  const inside = [...v.model.files.value.values()].flatMap(({ item }) => item);
  await pick([page, folder, ...inside]);
  expect(shown()).toEqual([
    ['page.pdf', 'refused'],
    ['Scans.pdf', 'refused'],
    ['Known.pdf', 'known'],
  ]);
  expect(inbox()).toEqual(['', 'Known.pdf']);
});

it('makes one copy when the answer was lost and the person tries again', async () => {
  let isLost = true;
  const lossy = await w.open(ann, ref, {
    after(r) {
      if (!isLost || !r.url.includes('/copy')) return;
      isLost = false;
      throw new TypeError('fetch failed');
    },
  });
  await pick([await scan('Policy.pdf'), await scan('Roof.pdf')], lossy);
  expect(shown()).toEqual([
    ['Policy.pdf', 'failed'],
    ['Roof.pdf', 'copied'],
  ]);
  const [row] = imports.value;
  expect(row?.problem).toBe('offline');
  if (row) await copyAgain(lossy, row);
  expect(shown()[0]).toEqual(['Policy.pdf', 'copied']);
  expect(inbox().toSorted()).toEqual(['', 'Known.pdf', 'Policy.pdf', 'Roof.pdf']);
});

it('copies a large file without a byte of it passing through here', async () => {
  const item = await scan('Deeds.pdf', new Uint8Array(12_000_000));
  const from = w.google.requests.length;
  await pick([item]);
  const copy = imports.value[0]?.fileId ?? '';
  expect(fileOf(copy)?.item.size).toBe('12000000');
  const urls = w.google.requests.slice(from).map(({ url }) => url);
  const isContent = (url: string) =>
    /upload|alt=media/.test(url) && (url.includes(item.id) || url.includes(copy));
  expect(urls.filter(isContent)).toEqual([]);
});

it('does nothing when the Picker was closed', async () => {
  expect(await pick([])).toBe(false);
  expect(imports.value).toEqual([]);
});

it.each<[SeedRole, FileDest, string, Partial<{ pageId: string | null; source: string }>[]]>([
  ['full', INBOX, 'copied', [{ pageId: null }]],
  [
    'partial-edit',
    { to: 'page', pageId: 'house' },
    'copied',
    [{ pageId: 'house', source: 'drive' }],
  ],
  ['partial-view', { to: 'page', pageId: 'house' }, 'failed', []],
])('%s', async (as, dest, status, copies) => {
  w = world();
  const bob = w.person('bob');
  const pages = [{ type: 'insurance.home', title: 'House', id: 'house' }];
  v = await w.open(bob, await seedVault(w.google, bob, { name: 'Home', pages }, { as }));
  expect(openPages(v)).toHaveLength(as === 'partial-view' ? 0 : 1);
  await pick([await scan('Policy.pdf')], v, dest);
  expect(shown()).toEqual([['Policy.pdf', status]]);
  const files = [...v.model.files.value.values()];
  const found = files.map(({ pageId, entry }) => ({
    pageId,
    ...(entry && { source: entry.source }),
  }));
  expect(found).toEqual(copies);
});
