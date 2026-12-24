import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, expect, it } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import type { SeedRole, VaultSpec } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { OpenVault } from '../vault/open.ts';
import { editPage, trashPage } from '../vault/ops/pages.ts';
import { searchIndex } from './index.ts';
import { searchInside } from './inside.ts';

const RIVERS: VaultSpec = {
  name: 'Rivers household',
  pages: [
    {
      type: 'insurance.home',
      title: 'Home insurance',
      id: 'page-home',
      fields: { insurer: 'Harbour Mutual', policyNumber: 'HM-553-901' },
      files: [
        { name: 'Policy.txt', content: 'The excess for storm damage is 250.' },
        { name: 'Storm photos.txt', content: 'Pictures of the roof' },
      ],
    },
  ],
  inbox: [{ name: 'Letter.txt', content: 'About the storm in October' }],
};

let w: World;
let sam: FakeUser;
beforeEach(() => {
  w = world();
  sam = w.person('sam');
});

const never = () => new AbortController().signal;
const titles = (v: OpenVault, query: string) =>
  searchIndex(v)
    .search(query)
    .map((found) => (found.kind === 'page' ? found.page.title : found.file.item.name));
const inside = async (v: OpenVault, query: string, signal = never()) =>
  (await searchInside(v, query, signal)).map(({ item }) => item.name);

it('follows what another person writes', async () => {
  const ref = await seedVault(w.google, sam, RIVERS, { as: 'full' });
  const mine = await w.open(sam, ref);
  expect(titles(mine, 'harbour')).toEqual(['Home insurance']);
  const owner = await w.open(w.person('owner'), ref);
  await editPage(owner, 'page-home', (e) => e.field('insurer', 'Northgate'));
  await owner.docs.flush();
  await mine.feed.poll();
  expect(titles(mine, 'northgate')).toEqual(['Home insurance']);
  expect(titles(mine, 'harbour')).toEqual([]);

  await trashPage(owner, 'page-home');
  await owner.docs.flush();
  await mine.feed.poll();
  expect(titles(mine, 'northgate')).toEqual([]);
});

it.each<[SeedRole, string[]]>([
  ['full', ['Letter.txt', 'Policy.txt']],
  ['partial-view', ['Policy.txt']],
  ['partial-edit', ['Policy.txt']],
])('finds only what this person can see: %s', async (as, stormy) => {
  const ref = await seedVault(w.google, sam, RIVERS, { as });
  const v = await w.open(sam, ref);
  expect(titles(v, 'letter')).toEqual(as === 'full' ? ['Letter.txt'] : []);
  expect(titles(v, 'home')).toContain('Home insurance');
  expect(titles(v, '553')).toEqual([]);
  expect(
    (await inside(v, 'storm')).filter((name) => name !== 'Storm photos.txt').toSorted(),
  ).toEqual(stormy);
});

it('looks inside documents of this household only, and never inside records', async () => {
  const ref = await seedVault(w.google, sam, RIVERS);
  await seedVault(w.google, sam, { name: 'Other', inbox: [{ name: 'x.txt', content: 'storm' }] });
  const v = await w.open(sam, ref);
  expect((await inside(v, 'storm')).toSorted()).toEqual([
    'Letter.txt',
    'Policy.txt',
    'Storm photos.txt',
  ]);
  // The record holds these, but Drive must not give them away.
  expect(await inside(v, 'Harbour Mutual')).toEqual([]);
  expect(await inside(v, `it's a \\ "storm`)).toEqual([]);
});

it('stops when it is told to', async () => {
  const ref = await seedVault(w.google, sam, RIVERS);
  const stop = new AbortController();
  const v = await w.open(sam, ref, {
    after(r) {
      if (new URL(r.url).searchParams.get('q')?.includes('fullText')) stop.abort();
    },
  });
  await expect(inside(v, 'storm', stop.signal)).rejects.toThrow('aborted');
});
