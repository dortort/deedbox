import { describe, expect, it } from 'vitest';
import { filesVault } from '../../vault/ops/files.testing.ts';
import {
  addHref,
  destOf,
  dropDestOf,
  linkedPages,
  mayAdd,
  mayTrash,
  openPages,
  placeOf,
  placeOfFile,
  whereIs,
} from './places.ts';

const NO = { canEdit: false, canTrash: false };

function household(role: 'owner' | 'partial' = 'owner') {
  return filesVault({
    role,
    pages: [
      {
        id: 'home',
        type: 'insurance.home',
        title: 'Home insurance',
        folders: [{ id: 'claims', name: 'Claims' }],
      },
      { id: 'car', type: 'insurance.vehicle', title: 'Car', can: NO, links: { photo: 'home' } },
    ],
    files: [
      { id: 'letter', dest: { to: 'page', pageId: 'home', folderId: 'claims' } },
      { id: 'photo', dest: { to: 'page', pageId: 'home' }, can: NO },
      { id: 'card', dest: { to: 'page', pageId: 'car' }, can: NO },
      ...(role === 'owner' ? [{ id: 'scan' }] : []),
    ],
  }).v;
}
const fileIn = (v: ReturnType<typeof household>, id: string) => {
  const file = v.model.files.value.get(id);
  if (!file) throw new Error(`no file ${id}`);
  return file;
};

describe('the address of the screen for adding files', () => {
  it.each([
    ['', { to: 'inbox' }],
    ['page=home', { to: 'page', pageId: 'home' }],
    ['page=home&folder=claims', { to: 'page', pageId: 'home', folderId: 'claims' }],
    ['page=home&slot=policy', { to: 'page', pageId: 'home', slot: 'policy' }],
    ['folder=claims', { to: 'inbox' }],
  ] as const)('%s', (query, dest) => {
    expect(destOf(new URLSearchParams(query))).toEqual(dest);
    const href = addHref(dest);
    expect(destOf(new URLSearchParams(href.split('?')[1]))).toEqual(dest);
  });
});

it.each([
  ['/', { to: 'inbox' }],
  ['/files', { to: 'inbox' }],
  ['/inbox', { to: 'inbox' }],
  ['/p/a%20b', { to: 'page', pageId: 'a b' }],
  ['/add', { to: 'page', pageId: 'home' }],
  ['/f/letter', null],
  ['/settings', null],
])('a file dropped on %s goes to %o', (path, dest) => {
  expect(dropDestOf(path, new URLSearchParams('page=home'))).toEqual(dest);
});

it('files can be added where the person may edit', () => {
  const v = household();
  expect(openPages(v).map(({ id }) => id)).toEqual(['home']);
  expect(mayAdd(v, { to: 'inbox' })).toBe(true);
  expect(mayAdd(household('partial'), { to: 'inbox' })).toBe(false);
  expect(mayAdd(v, { to: 'page', pageId: 'home' })).toBe(true);
  expect(mayAdd(v, { to: 'page', pageId: 'home', folderId: 'claims' })).toBe(true);
  expect(mayAdd(v, { to: 'page', pageId: 'home', folderId: 'elsewhere' })).toBe(false);
  expect(mayAdd(v, { to: 'page', pageId: 'car' })).toBe(false);
  expect(mayAdd(v, { to: 'page', pageId: 'unknown' })).toBe(false);
});

it('says where files are', () => {
  const v = household();
  expect(placeOfFile(v, fileIn(v, 'scan'))).toBe('Inbox');
  expect(placeOfFile(v, fileIn(v, 'photo'))).toBe('Home insurance');
  expect(placeOfFile(v, fileIn(v, 'letter'))).toBe('Home insurance, in Claims');
  expect(whereIs(fileIn(v, 'letter'))).toEqual({
    to: 'page',
    pageId: 'home',
    folderId: 'claims',
  });
  const slot = { to: 'page', pageId: 'home', slot: 'policy' } as const;
  expect(placeOf(v, slot)).toBe('Home insurance, in Policy Document');
  expect(placeOf(v, { to: 'inbox' })).toBe('the Inbox');
  const apart = { ...fileIn(v, 'photo'), pageId: 'hidden' };
  expect(placeOfFile(v, apart)).toBe('Shared with you');
  const { item } = fileIn(v, 'photo');
  const summary = { ...apart, pageId: null, item: { ...item, parents: [v.id] } };
  expect(placeOfFile(v, summary)).toBe('Stone household');
  expect(linkedPages(v, 'photo').map(({ id }) => id)).toEqual(['car']);
  expect(linkedPages(v, 'letter')).toEqual([]);
});

it('a file can be deleted by whoever can edit its record', () => {
  const v = household();
  expect(mayTrash(v, fileIn(v, 'letter'))).toBe(true);
  expect(mayTrash(v, fileIn(v, 'photo'))).toBe(true);
  expect(mayTrash(v, fileIn(v, 'card'))).toBe(false);
  expect(mayTrash(v, { ...fileIn(v, 'scan'), can: { ...fileIn(v, 'photo').can } })).toBe(false);
  Object.assign(v, { editable: { value: false } });
  expect(mayTrash(v, fileIn(v, 'letter'))).toBe(false);
});
