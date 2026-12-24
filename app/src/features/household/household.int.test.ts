import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, expect, it } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import type { App } from '../../app.ts';
import { panelsFor } from '../../features.ts';
import type { PrefsDoc } from '../../vault/formats.ts';
import { findVaults, openVault } from '../../vault/open.ts';
import type { OpenVault } from '../../vault/open.ts';
import feature from './feature.ts';

let w: World;
let sam: FakeUser;
beforeEach(() => {
  w = world();
  sam = w.person('sam');
});

async function home(as?: SeedRole) {
  const pages = [{ type: 'family.person', title: 'Ann' }];
  const { id } = await seedVault(w.google, sam, { name: 'Home', pages }, as && { as });
  const app = await w.app(sam);
  const [ref] = await findVaults(app);
  if (!ref) throw new Error('no household');
  const v = await openVault(app, ref);
  await w.clock.advance(60_000);
  return { v, id };
}

const isTold = (vault: OpenVault | null) =>
  panelsFor('banner', { vault }).some(({ id }) => id === 'household-gone');

it.each<SeedRole>(['full', 'partial-view', 'partial-edit'])(
  '%s is not told that the folder is gone',
  async (as) => {
    expect(isTold((await home(as)).v)).toBe(false);
  },
);

it('the owner is told when the folder has gone to the trash elsewhere', async () => {
  const { v, id } = await home();
  expect(isTold(v)).toBe(false);
  const other = await w.app(sam);
  await other.drive.update(id, { trashed: true });
  await v.feed.poll();
  expect(isTold(v)).toBe(true);
});

it('a tab finishes a deletion from another device when it starts', async () => {
  const { v } = await home();
  const later = await w.app(sam);
  const list = async (app: App) => {
    const prefs = await app.private.doc<PrefsDoc>('prefs.json').load();
    return Object.values(prefs?.vaults ?? {}).filter((entry) => entry.v).length;
  };
  await v.app.drive.update(v.id, { trashed: true });
  expect(await list(later)).toBe(1);
  const stop = feature.start?.(later);
  await expect.poll(() => list(later)).toBe(0);
  stop?.();
});
