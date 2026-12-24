import { expect, it } from 'vitest';
import { filesVault } from '../../vault/ops/files.testing.ts';
import { contentsOf } from './contents.ts';

const on = (folderId?: string) => ({
  to: 'page' as const,
  pageId: 'home',
  ...(folderId && { folderId }),
});
const added = (day: number) => ({ addedAt: `2027-03-0${day}T10:00:00.000Z` });

function contents(order: string[]) {
  const { v } = filesVault({
    pages: [
      {
        id: 'home',
        type: 'insurance.home',
        title: 'Home insurance',
        folders: [
          { id: 'claims', name: 'Claims' },
          { id: 'policies', name: 'My policies', slot: 'policy' },
        ],
        order,
        links: { photo: 'car' },
      },
      { id: 'car', type: 'insurance.vehicle', title: 'Car' },
    ],
    files: [
      { id: 'late', dest: on(), entry: added(5) },
      { id: 'early', dest: on(), entry: added(1) },
      { id: 'claim-b', dest: on('claims'), entry: added(3) },
      { id: 'claim-a', dest: on('claims'), entry: added(2) },
      { id: 'photo', dest: { to: 'page', pageId: 'car' }, entry: added(9) },
      { id: 'other', dest: { to: 'page', pageId: 'car' } },
    ],
  });
  const page = v.model.pages.value.get('home');
  const car = v.model.pages.value.get('car');
  if (!page || !car) throw new Error('no page');
  return { home: contentsOf(v, page), car: contentsOf(v, car) };
}

it('starts with folders, those of the record type first, then the files in the order they came', () => {
  const { home } = contents([]);
  expect(home.entries.map(({ id }) => id)).toEqual([
    'policies',
    'claims',
    'early',
    'late',
    'photo',
  ]);
  expect(home.entries[1]).toMatchObject({ files: [{ id: 'claim-a' }, { id: 'claim-b' }] });
  expect(home.entries[4]).toMatchObject({ id: 'photo', isLinked: true });
  expect(home.count).toBe(5);
  expect(home.slots).toEqual([]);
});

it('keeps the order somebody chose, inside folders too, with new files at the end', () => {
  const { home } = contents(['early', 'claims', 'claim-b', 'claim-a']);
  expect(home.entries.map(({ id }) => id)).toEqual([
    'early',
    'claims',
    'policies',
    'late',
    'photo',
  ]);
  expect(home.entries[1]).toMatchObject({ files: [{ id: 'claim-b' }, { id: 'claim-a' }] });
});

it('names the folders of the record type that are still to come', () => {
  const { car } = contents([]);
  expect(car.slots).toEqual([{ id: 'policy', label: 'Policy Document' }]);
  expect(car.entries.map(({ id }) => id)).toEqual(['other', 'photo']);
  expect(car.entries.every((entry) => entry.kind === 'file' && !entry.isLinked)).toBe(true);
});

it('shows the second folder of a slot only when there is something in it', () => {
  const folders = ['a', 'b', 'c'].map((id) => ({ id, name: 'Policy Document', slot: 'policy' }));
  const { v } = filesVault({
    pages: [{ id: 'home', type: 'insurance.home', title: 'Home insurance', folders }],
    files: [{ id: 'late', dest: on('c') }],
  });
  const page = v.model.pages.value.get('home');
  if (!page) throw new Error('no page');
  expect(contentsOf(v, page).entries.map(({ id }) => id)).toEqual(['a', 'c']);
});
