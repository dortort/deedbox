import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole, VaultSpec } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import type { App } from '../../app.ts';
import { settle } from '../../core/testing.ts';
import type { PrefsDoc } from '../../vault/formats.ts';
import { openVault } from '../../vault/open.ts';
import type { OpenVault, VaultRef } from '../../vault/open.ts';
import { trashPage } from '../../vault/ops/pages.ts';
import { followRecents, recentItems } from './recents.ts';

const address = vi.hoisted(() => ({ go: (path: string) => {} }));
vi.mock('../../shell/router.ts', async () => {
  const { signal } = await import('@preact/signals');
  const route = signal({ path: '/' });
  address.go = (path) => void (route.value = { path });
  return { route };
});

const person = (i: number) => ({ type: 'family.person', title: `Person ${i}`, id: `page-${i}` });
const HOUSE: VaultSpec = {
  name: 'Rivers household',
  pages: [{ ...person(0), files: [{ name: 'Passport.pdf' }] }, person(1), person(2)],
};

let w: World;
let sam: FakeUser;
let stop = () => {};
beforeEach(() => {
  w = world();
  sam = w.person('sam');
  address.go('/');
});
afterEach(() => stop());

async function open(ref: VaultRef): Promise<{ app: App; v: OpenVault }> {
  const app = await w.app(sam);
  stop = followRecents(app);
  const v = await openVault(app, ref);
  app.vault.value = v;
  await settle();
  return { app, v };
}

async function visit(path: string, stay = 1000): Promise<void> {
  address.go(path);
  await w.clock.advance(stay);
}

const names = (v: OpenVault) =>
  recentItems(v).map((r) => (r.kind === 'page' ? r.page.title : r.file.item.name));

it.each<SeedRole>(['full', 'partial-view', 'partial-edit'])(
  'lists what was opened, the last one first: %s',
  async (as) => {
    const { v } = await open(await seedVault(w.google, sam, HOUSE, { as }));
    const [file] = v.model.files.value.values();
    expect(names(v)).toEqual([]);
    await visit('/p/page-0');
    await visit(`/f/${file?.id}`);
    await visit('/p/page-1');
    expect(names(v)).toEqual(['Person 1', 'Passport.pdf', 'Person 0']);
    await visit('/p/page-0');
    expect(names(v)).toEqual(['Person 0', 'Person 1', 'Passport.pdf']);
    await visit('/p/nothing-here');
    expect(names(v)).toHaveLength(3);
  },
);

it('leaves out what is gone and what belongs to another household', async () => {
  const other = await seedVault(w.google, sam, { ...HOUSE, name: 'Other' });
  const { app, v } = await open(await seedVault(w.google, sam, HOUSE));
  await visit('/p/page-1');
  await visit('/p/page-2');
  await trashPage(v, 'page-2');
  expect(names(v)).toEqual(['Person 1']);
  app.vault.value = null;
  address.go('/');
  expect(names(await openVault(app, other))).toEqual([]);
});

it('opens with the list of another device, and keeps it short', async () => {
  // Documents of the Inbox, as they are quicker to make than records.
  const inbox = Array.from({ length: 24 }, (_, i) => ({ name: `Scan ${i}.pdf` }));
  const ref = await seedVault(w.google, sam, { name: 'Many', inbox });
  const first = await open(ref);
  // So quickly that they are saved together.
  for (const id of first.v.model.files.value.keys()) await visit(`/f/${id}`, 1);
  const kept = Object.values(
    first.app.private.doc<PrefsDoc>('prefs.json').value.value?.recents ?? {},
  ).filter(({ del }) => !del);
  expect(kept).toHaveLength(20);
  expect(names(first.v)).toHaveLength(8);
  await w.clock.advance(1000);
  stop();
  address.go('/');
  const second = await open(ref);
  expect(names(second.v)).toEqual(names(first.v));
  // So many uploads and visits are real work, for the encryption of the cache above all.
}, 60_000);
