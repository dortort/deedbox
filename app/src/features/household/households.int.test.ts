import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import type { App } from '../../app.ts';
import { panelsFor } from '../../features.ts';
import { turnOnCalendar } from '../../reminders/calendar.ts';
import { scanDraft } from '../../scan/draft.ts';
import { searchIndex } from '../../search/index.ts';
import { searchInside } from '../../search/inside.ts';
import { createHouseholds } from '../../shell/households.ts';
import type { Households } from '../../shell/households.ts';
import { openVault } from '../../vault/open.ts';
import type { OpenVault, VaultRef } from '../../vault/open.ts';
import { editPage } from '../../vault/ops/pages.ts';
import { prefsOf } from '../../vault/privateStore.ts';
import feature from './feature.ts';
import { householdsHere, householdsInDrive } from './known.ts';
import type { KnownHousehold } from './known.ts';
import { leaveHousehold } from './leave.ts';

let w: World;
let sam: FakeUser;
beforeEach(() => {
  w = world();
  sam = w.person('sam');
});

const seed = (name: string, title: string, as?: SeedRole) =>
  seedVault(
    w.google,
    sam,
    {
      name,
      pages: [
        { type: 'family.person', title, files: [{ name: `${name}.txt`, content: 'the harbour' }] },
      ],
    },
    as && { as },
  );
const roles = (known: KnownHousehold[]) =>
  Object.fromEntries(known.map(({ ref }) => [ref.name, ref.role]));
const names = (known: KnownHousehold[]) => known.map(({ ref }) => ref.name);
const titles = (v: OpenVault | null) =>
  [...(v?.model.pages.value.values() ?? [])].map(({ title }) => title);

/** Resolves once the household is in the list of the person. */
async function enter(households: Households, app: App, ref: VaultRef): Promise<OpenVault> {
  await households.open(ref);
  await expect
    .poll(() => prefsOf(app).value.value?.vaults?.[ref.id]?.v?.lastOpenedAt)
    .toBe(new Date(w.clock.now()).toISOString());
  const v = app.vault.value;
  if (!v) throw new Error('not open');
  return v;
}

describe('several households of one person', () => {
  it('are listed with the role in each, the one opened last first', async () => {
    const own = await seed('Own', 'Ann');
    const full = await seed('Shared', 'Ben', 'full');
    const part = await seed('Aunt', 'Cleo', 'partial-view');
    const app = await w.app(sam);
    const households = createHouseholds(app);
    for (const [ref, role] of [
      [own, 'owner'],
      [part, 'partial'],
      [full, 'full'],
    ] as const) {
      await w.clock.advance(1000);
      expect((await enter(households, app, ref)).role).toBe(role);
    }
    const inDrive = await householdsInDrive(app);
    expect(roles(inDrive)).toEqual({ Own: 'owner', Shared: 'full', Aunt: 'partial' });
    expect(names(inDrive)).toEqual(['Shared', 'Aunt', 'Own']);
    expect(await householdsHere(app)).toEqual(inDrive);

    // Another browser of the same person knows them from Google alone.
    const other = await w.app(sam);
    expect(await householdsHere(other)).toEqual([]);
    expect(await householdsInDrive(other)).toEqual(inDrive);
    households.stop();
  });

  it('do not mix in the cache or in the search', async () => {
    const own = await seed('Own', 'Ann Harbour');
    const shared = await seed('Shared', 'Ben Harbour', 'full');
    const app = await w.app(sam);
    const households = createHouseholds(app);
    const found = (v: OpenVault) =>
      searchIndex(v)
        .search('harbour')
        .map((hit) => (hit.kind === 'page' ? hit.page.title : hit.file.item.name));
    const inside = async (v: OpenVault) =>
      (await searchInside(v, 'harbour', new AbortController().signal)).map(({ item }) => item.name);

    const first = await enter(households, app, own);
    expect(found(first)).toEqual(['Ann Harbour', 'Own.txt']);
    expect(await inside(first)).toEqual(['Own.txt']);
    const id = [...first.model.pages.value.keys()][0] ?? '';
    await editPage(first, id, (e) => e.title('Anna Harbour'));

    const second = await enter(households, app, shared);
    expect(found(second)).toEqual(['Ben Harbour', 'Shared.txt']);
    expect(await inside(second)).toEqual(['Shared.txt']);
    expect(titles(second)).toEqual(['Ben Harbour']);

    const partOf = async (ref: VaultRef) => {
      const tags = (await app.cache.loadVault(ref.id)).map(
        (i) => i.item.appProperties?.['vf.vault'],
      );
      return new Set(tags);
    };
    expect(await partOf(own)).toEqual(new Set([own.id]));
    expect(await partOf(shared)).toEqual(new Set([shared.id]));

    expect(titles(await enter(households, app, own))).toEqual(['Anna Harbour']);
    households.stop();
  });

  it('the one opened last opens again at the next start', async () => {
    await seed('Own', 'Ann');
    const shared = await seed('Shared', 'Ben', 'full');
    const app = await w.app(sam, { name: 'laptop' });
    const households = createHouseholds(app);
    await enter(households, app, shared);
    households.stop();
    const later = await w.app(sam, { name: 'laptop' });
    const again = createHouseholds(later);
    await expect.poll(() => later.vault.value?.id).toBe(shared.id);
    again.stop();
  });
});

describe('leaving', () => {
  const isOffered = (vault: OpenVault) =>
    panelsFor('settings.section', { vault }).some(({ id }) => id === 'leave-household');

  async function home(as: SeedRole) {
    const ref = await seed('Aunt', 'Cleo', as);
    /** What is still there each time a calendar is deleted. */
    const kept: { open: boolean; listed: boolean }[] = [];
    const app: App = await w.app(sam, {
      before(r) {
        if (r.method !== 'DELETE' || !r.url.includes('/calendar/')) return;
        const entry = prefsOf(app).value.peek()?.vaults?.[ref.id];
        kept.push({ open: app.vault.peek() !== null, listed: !!entry?.v });
      },
    });
    app.vault.value = await openVault(app, ref);
    await expect.poll(async () => (await prefsOf(app).load())?.vaults?.[ref.id]?.v).toBeTruthy();
    return { ref, app, v: app.vault.value, kept };
  }

  it('is not for the owner, who deletes the household', async () => {
    const v = await w.open(sam, await seed('Own', 'Ann'));
    expect(isOffered(v)).toBe(false);
    await expect(leaveHousehold(v)).rejects.toThrow(RangeError);
  });

  it.each<SeedRole>(['full', 'partial-view', 'partial-edit'])(
    '%s: takes it from the list and the device, and from nobody else',
    async (as) => {
      const { ref, app, v } = await home(as);
      expect(isOffered(v)).toBe(true);
      const before = w.tree('Aunt');
      expect(await leaveHousehold(v)).toBe(true);
      expect(app.vault.value).toBeNull();
      expect(await app.cache.loadVault(ref.id)).toEqual([]);
      expect(await householdsHere(app)).toEqual([]);
      expect(await householdsInDrive(app)).toEqual([]);
      expect((await prefsOf(app).load())?.vaults?.[ref.id]?.v).toBeFalsy();
      expect(w.tree('Aunt')).toEqual(before);

      const households = createHouseholds(app);
      await expect.poll(() => households.phase.value.kind).toBe('create');
      // Following the invitation again.
      await enter(households, app, ref);
      await expect.poll(async () => names(await householdsInDrive(app))).toEqual(['Aunt']);
      households.stop();
    },
  );

  it('deletes the calendar first', async () => {
    const { app, v, kept } = await home('full');
    await app.auth.requestScope('calendar');
    await turnOnCalendar(v);
    expect(w.google.calendars(sam)).toHaveLength(1);
    expect(await leaveHousehold(v)).toBe(true);
    expect(w.google.calendars(sam)).toEqual([]);
    expect(kept).toEqual([{ open: true, listed: true }]);
  });

  it('stops when the calendar cannot be deleted, and works on the next try', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ref, app, v } = await home('full');
    await app.auth.requestScope('calendar');
    await turnOnCalendar(v);
    const refusal = Response.json(
      { error: { errors: [{ reason: 'forbidden' }] } },
      { status: 403 },
    );
    w.google.fail((r) => r.method === 'DELETE' && r.url.includes('/calendar/'), refusal);
    expect(await leaveHousehold(v)).toBe(false);
    expect(app.vault.value).toBe(v);
    expect(names(await householdsInDrive(app))).toEqual(['Aunt']);
    expect(await app.cache.loadVault(ref.id)).not.toEqual([]);
    expect(w.google.calendars(sam)).toHaveLength(1);
    expect(await leaveHousehold(v)).toBe(true);
    expect(w.google.calendars(sam)).toEqual([]);
  });

  it('takes the copy from another device at its next start, unless it is open there', async () => {
    const { ref, v } = await home('full');
    const phone = await w.app(sam);
    phone.vault.value = await openVault(phone, ref);
    await (await scanDraft(phone.vault.value)).add(new Blob(['page']), null);
    const reading = feature.start?.(phone);
    expect(await leaveHousehold(v)).toBe(true);
    await w.clock.advance(1000);
    expect(await phone.cache.loadVault(ref.id)).not.toEqual([]);
    reading?.();
    phone.vault.value.feed.stop();
    phone.vault.value = null;
    const stop = feature.start?.(phone);
    await expect.poll(() => phone.cache.loadVault(ref.id)).toEqual([]);
    expect(await phone.cache.drafts('scan')).toEqual([]);
    stop?.();
  });
});
