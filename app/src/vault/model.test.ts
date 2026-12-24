import { describe, expect, it } from 'vitest';
import type { DriveItem } from '../google/drive.ts';
import type { CachedItem } from '../store/cache.ts';
import { itemsSignal } from '../sync/testing.ts';
import type { AccessDoc, FileEntry, Register } from './formats.ts';
import { createModel } from './model.ts';
import { writeTags } from './tags.ts';
import type { Tags } from './tags.ts';

const can = {
  canEdit: true,
  canTrash: true,
  canDelete: true,
  canShare: true,
  canAddChildren: true,
};
const reg = <T>(v: T | null, extra: Partial<Register> = {}) => ({
  v,
  t: '2027',
  by: 'ann',
  ...extra,
});

function entry(
  id: string,
  tags: Omit<Tags, 'vault'> & { vault?: string },
  o: Partial<DriveItem> & { doc?: object; parent?: string } = {},
): CachedItem {
  const { doc, parent, ...item } = o;
  return {
    item: {
      id,
      name: id,
      mimeType: 'text/plain',
      createdTime: '2027-01-01T00:00:00.000Z',
      modifiedTime: '2027-01-02T00:00:00.000Z',
      trashed: false,
      capabilities: can,
      appProperties: writeTags({ vault: 'v', ...tags }),
      ...(parent && { parents: [parent] }),
      ...item,
    },
    ...(doc && { doc: doc as NonNullable<CachedItem['doc']> }),
  };
}

const pageDoc = (id: string, o: object = {}) => ({
  schema: 1,
  kind: 'page',
  id,
  type: reg('family.pet'),
  title: reg('Rex'),
  ...o,
});
const record = (doc: ReturnType<typeof pageDoc>, o = {}) =>
  entry(
    `record-${doc.id}`,
    { kind: 'record', id: doc.id },
    { doc, parent: `page-${doc.id}`, ...o },
  );
const pageFolder = (id: string, o = {}) => entry(`page-${id}`, { kind: 'page', id }, o);
const inbox = entry('inbox', { kind: 'inbox' });
const model = (...entries: CachedItem[]) => createModel(itemsSignal(entries), 'v', 'ann');

describe('pages', () => {
  it('come from the record and its folder', () => {
    const page = model(record(pageDoc('p1')), pageFolder('p1')).pages.value.get('p1');
    expect(page).toMatchObject({
      id: 'p1',
      title: 'Rex',
      category: 'family',
      recordId: 'record-p1',
      folderId: 'page-p1',
      modifiedAt: '2027-01-02T00:00:00.000Z',
    });
    expect(page?.type?.label).toBe('Pet');
    expect(page?.can.canEdit).toBe(true);
    // Maps nobody has written to yet.
    expect(page?.doc.accounts).toEqual({});
    expect(page?.doc.notes.v).toBeNull();
  });

  it('stay visible without their folder, and with a type of a newer release', () => {
    const doc = pageDoc('p1', { type: reg('insurance.spaceship') });
    expect(model(record(doc)).pages.value.get('p1')).toMatchObject({
      folderId: null,
      type: null,
      category: 'insurance',
    });
  });

  it('leave out other households, trash, records without content and second copies', () => {
    const copy = entry(
      'copy',
      { kind: 'record', id: 'p1' },
      {
        doc: pageDoc('p1', { title: reg('Copy') }),
        createdTime: '2027-01-05T00:00:00.000Z',
      },
    );
    const { pages } = model(
      copy,
      record(pageDoc('p1')),
      entry('other', { kind: 'record', id: 'p2', vault: 'w' }, { doc: pageDoc('p2') }),
      record(pageDoc('p3'), { trashed: true }),
      entry('unread', { kind: 'record', id: 'p4' }),
      { item: { ...inbox.item, id: 'untagged', appProperties: {} } },
    );
    expect([...pages.value.values()].map(({ title }) => title)).toEqual(['Rex']);
  });

  it('are told apart from records whose document cannot be read', () => {
    const unread = (id: string) => entry(`unread-${id}`, { kind: 'record', id, cat: 'family' });
    const { unreadable } = model(
      record(pageDoc('p1', { removed: { 'page-gone': reg(true) } })),
      unread('p1'),
      unread('p2'),
      pageFolder('p2', { name: 'Biscuit', webViewLink: 'https://drive.google.com/p2' }),
      unread('gone'),
      pageFolder('gone'),
    );
    expect(unreadable.value).toMatchObject([
      { id: 'p2', category: 'family', name: 'Biscuit', link: 'https://drive.google.com/p2' },
    ]);
  });
});

describe('files', () => {
  const details = { docType: 'family.pet-registration', keywords: ['chip'] } as FileEntry;

  it('are placed by the folder they are in, whatever their tags say', () => {
    const { files } = model(
      record(pageDoc('p1', { files: { b: reg(details), c: reg(null, { del: true }) } })),
      pageFolder('p1'),
      entry('bills', { kind: 'folder', id: 'p1' }, { parent: 'page-p1' }),
      inbox,
      entry('a', { kind: 'file', id: 'p1', status: 'filed' }, { parent: 'inbox' }),
      entry('b', { kind: 'file', status: 'inbox' }, { parent: 'page-p1' }),
      entry('c', { kind: 'file', id: 'p9' }, { parent: 'bills' }),
    );
    expect(files.value.get('a')).toMatchObject({ pageId: null, status: 'inbox', entry: null });
    expect(files.value.get('b')).toMatchObject({ pageId: 'p1', folderId: null, entry: details });
    expect(files.value.get('b')?.status).toBe('filed');
    expect(files.value.get('c')).toMatchObject({ pageId: 'p1', folderId: 'bills', entry: null });
  });

  it('are placed by their tags when the folder is not shared with this person', () => {
    const { files } = model(
      entry('a', { kind: 'file', id: 'p1', status: 'filed' }, { parent: 'hidden' }),
      entry('b', { kind: 'file', status: 'inbox' }),
    );
    expect(files.value.get('a')).toMatchObject({ pageId: 'p1', status: 'filed' });
    expect(files.value.get('b')).toMatchObject({ pageId: null, status: 'inbox' });
  });
});

describe('folders', () => {
  it('have their place, slot and account', () => {
    const doc = pageDoc('p1', {
      folders: { b: reg({ accountId: 'x' }) },
      order: { b: reg(2) },
    });
    const { folders } = model(
      record(doc),
      pageFolder('p1'),
      entry('a', { kind: 'folder', id: 'p1', slot: 'policy' }, { parent: 'page-p1' }),
      entry('b', { kind: 'folder', id: 'p1' }, { name: 'Bills' }),
      entry('stray', { kind: 'folder' }),
    );
    expect([...folders.value.values()]).toMatchObject([
      { id: 'a', pageId: 'p1', slot: 'policy', accountId: null, order: Number.MAX_SAFE_INTEGER },
      { id: 'b', name: 'Bills', slot: null, accountId: 'x', order: 2 },
    ]);
  });
});

describe('what waits for its owner to trash it', () => {
  const file = (id: string, parent: string) => entry(id, { kind: 'file' }, { parent });

  it('hides files and folders with their contents', () => {
    const m = model(
      record(
        pageDoc('p1', { removed: { a: reg(true), bills: reg(true), b: reg(null, { del: true }) } }),
      ),
      pageFolder('p1'),
      entry('bills', { kind: 'folder', id: 'p1' }, { parent: 'page-p1' }),
      file('a', 'page-p1'),
      file('b', 'page-p1'),
      file('c', 'bills'),
      entry('d', { kind: 'file', status: 'removed' }, { parent: 'inbox' }),
      inbox,
    );
    expect([...m.files.value.keys()]).toEqual(['b']);
    expect(m.folders.value.size).toBe(0);
  });

  it('hides a whole page', () => {
    const m = model(
      record(pageDoc('p1', { removed: { 'page-p1': reg(true) } })),
      pageFolder('p1'),
      entry('bills', { kind: 'folder', id: 'p1' }, { parent: 'page-p1' }),
      file('a', 'page-p1'),
    );
    expect([m.pages.value.size, m.files.value.size, m.folders.value.size]).toEqual([0, 0, 0]);
  });
});

describe('household documents', () => {
  const vault = (o = {}) =>
    entry('vault.json', { kind: 'vaultdoc' }, { doc: { name: reg('Home'), ...o } });
  const manifest = (id: string, locked: boolean) =>
    entry(id, { kind: 'manifest' }, { doc: { memberId: id, locked: reg(locked) } });

  it('are read by kind, the oldest first', () => {
    const m = model(
      vault(),
      entry('new', { kind: 'access' }, { doc: {}, createdTime: '2027-02-01T00:00:00.000Z' }),
      entry('old', { kind: 'access' }, { doc: { members: { ann: reg({ role: 'owner' }) } } }),
      entry('links', { kind: 'links' }, { doc: { schema: 1 } }),
    );
    expect(m.vault.value).toMatchObject({ name: { v: 'Home' }, folders: {} });
    expect(m.items('access').map(({ id }) => id)).toEqual(['old', 'new']);
    expect(m.item('old')?.id).toBe('old');
    const access = m.system<AccessDoc>('access');
    expect(access.value?.members['ann']?.v?.role).toBe('owner');
    expect(m.system('access')).toBe(access);
    expect(m.system('links').value).toEqual({ schema: 1, links: {} });
    expect(m.system('score').value).toBeNull();
  });

  it('a partial member has no vault.json, and only their own manifest', () => {
    const m = model(manifest('bob', true), manifest('ann', false));
    expect(m.vault.value).toBeNull();
    expect(m.system('manifest').value).toMatchObject({ memberId: 'ann', items: {} });
    expect(m.locked.value).toBe(false);
  });

  it('locked fields are on when vault.json or the own manifest says so', () => {
    expect(model(vault()).locked.value).toBe(false);
    expect(model(vault({ locks: reg({ v: 1 }) })).locked.value).toBe(true);
    expect(model(vault({ locks: reg(null, { del: true }) })).locked.value).toBe(false);
    expect(model(manifest('ann', true)).locked.value).toBe(true);
  });
});

it('follows the items', () => {
  const items = itemsSignal();
  const m = createModel(items, 'v', 'ann');
  expect(m.pages.value.size).toBe(0);
  const added = record(pageDoc('p1'));
  items.value = new Map([[added.item.id, added]]);
  expect(m.pages.value.size).toBe(1);
});
