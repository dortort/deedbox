import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import type { SeedRole, VaultSpec } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { openVault } from '../vault/open.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { householdHistory } from './household.ts';
import { recordViews, viewHistory } from './views.ts';

const address = vi.hoisted(() => ({ go: (path: string) => {} }));
vi.mock('../shell/router.ts', async () => {
  const { signal } = await import('@preact/signals');
  const route = signal({ path: '/' });
  address.go = (path) => void (route.value = { path });
  return { route };
});

const MINUTE = 60_000;
const HOUSE: VaultSpec = {
  name: 'Rivers',
  pages: [
    { type: 'family.person', title: 'Sam Rivers', id: 'sam', files: [{ name: 'Passport.pdf' }] },
  ],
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

async function open(ref: VaultRef): Promise<OpenVault> {
  const app = await w.app(sam);
  stop = recordViews(app);
  const v = await openVault(app, ref);
  app.vault.value = v;
  return v;
}
async function visit(path: string): Promise<void> {
  address.go(path);
  await w.clock.advance(MINUTE);
}
async function seen(v: OpenVault): Promise<string[]> {
  const history = viewHistory(v);
  await history.refresh();
  expect(history.error.value).toBeNull();
  return (history.entries.value ?? []).map(({ event }) => event.page ?? event.file ?? '');
}
const filesWith = (text: string) =>
  [...w.google.files.values()].filter(({ content }) =>
    new TextDecoder().decode(content ?? undefined).includes(text),
  );

it.each<SeedRole>(['full', 'partial-view', 'partial-edit'])(
  'never leave the private store of the person: %s',
  async (as) => {
    const ref = await seedVault(w.google, sam, HOUSE, { as });
    const v = await open(ref);
    const [file] = v.model.files.value.values();
    await visit('/p/sam');
    await visit(`/f/${file?.id}`);
    await visit('/p/nothing-here');
    await visit('/files');
    expect(await seen(v)).toEqual([file?.id, 'sam']);
    expect(filesWith('"type":"view"').map(({ name, space }) => [name, space])).toEqual([
      ['views.jsonl', 'appDataFolder'],
    ]);
    // Names are looked up when it is shown, so nothing of a record is copied here.
    expect(filesWith('"type":"view"')[0]?.content).toBeDefined();
    expect(filesWith('Passport.pdf').filter(({ name }) => name === 'views.jsonl')).toEqual([]);

    const olive = await w.open(w.google.user('owner@example.com'), { ...ref, role: 'owner' });
    expect(await seen(olive)).toEqual([]);
    for (const other of [olive, v]) {
      await householdHistory(other).refresh();
      const types = householdHistory(other).entries.value?.map(({ event }) => event.type);
      expect(types).not.toContain('view');
    }
  },
);

it('keeps households apart', async () => {
  const other = await seedVault(w.google, sam, { ...HOUSE, name: 'Other' });
  const v = await open(await seedVault(w.google, sam, HOUSE));
  await visit('/p/sam');
  expect(await seen(v)).toEqual(['sam']);
  expect(await seen(await openVault(v.app, other))).toEqual([]);
});

it('clears what every device has noted, archives too', async () => {
  const ref = await seedVault(w.google, sam, HOUSE);
  const v = await open(ref);
  const events = Array.from({ length: 30 }, (_, i) => ({
    id: `v${i}`,
    t: new Date(w.clock.now() - (30 - i) * 60 * MINUTE).toISOString(),
    by: v.me,
    type: 'view',
    page: 'sam',
    data: { vault: v.id, long: 'x'.repeat(20_000) },
  }));
  await v.app.cache.apply('private/views.jsonl', { put: [], remove: [], events });
  await visit('/p/sam');
  await w.clock.advance(5 * MINUTE);
  const laptop = await w.open(sam, ref);
  expect(await seen(laptop)).toHaveLength(31);
  await viewHistory(laptop).clear();
  expect(await seen(laptop)).toEqual([]);
  await w.clock.advance(5 * MINUTE);
  expect(await seen(v)).toEqual([]);
  expect(filesWith('"type":"view"')).toEqual([]);
  address.go('/');
  await visit('/p/sam');
  expect(await seen(laptop)).toEqual(['sam']);
});
