import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import type { SeedRole } from '../../test/seed.ts';
import type { DeviceOptions } from '../../test/device.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { App } from '../app.ts';
import { deferred, testLocks } from '../core/testing.ts';
import { scanDraft } from '../scan/draft.ts';
import type { PrefsDoc } from '../vault/formats.ts';
import { findVaults, openVault } from '../vault/open.ts';
import type { OpenVault } from '../vault/open.ts';
import { deleteHousehold, finishDeletions, forgetHousehold } from './delete.ts';
import type { DeleteStep } from './delete.ts';
import { renameHousehold } from './rename.ts';

const SPEC = { name: 'Rivers household', pages: [{ type: 'family.person', title: 'Ann' }] };

let w: World;
let sam: FakeUser;
let names = 0;
beforeEach(() => {
  w = world();
  sam = w.person('sam');
});

/** A device with its household open, as the shell leaves it. */
async function home(o: Partial<DeviceOptions> = {}, as?: SeedRole) {
  const { id } = await seedVault(w.google, sam, SPEC, as && { as });
  names += 1;
  const name = `home-${names}`;
  const app = await w.app(sam, { name, ...o });
  const [ref] = await findVaults(app);
  if (!ref) throw new Error('no household');
  const v = await openVault(app, ref);
  app.vault.value = v;
  const session = await app.cache.session.get();
  if (session) await app.cache.session.set({ ...session, vaultId: id });
  await w.clock.advance(60_000);
  return { app, v, id, name };
}

const prefs = (app: App) => app.private.doc<PrefsDoc>('prefs.json').load();
const isListed = async (app: App, id: string) => Boolean((await prefs(app))?.vaults?.[id]?.v);

async function cached(app: App, id: string): Promise<number> {
  const items = await app.cache.loadVault(id);
  return items.length + (await app.cache.outbox(id)).length;
}

describe('delete household', () => {
  it('trashes the folder, then forgets it here', async () => {
    const { app, v, id } = await home();
    const steps: [DeleteStep, boolean, boolean][] = [];
    const from = w.google.requests.length;
    await deleteHousehold(v, (step) =>
      steps.push([step, w.google.files.get(id)?.trashed ?? false, app.vault.peek() === null]),
    );
    expect(steps).toEqual([
      ['trash', false, false],
      ['forget', true, false],
    ]);
    expect(app.vault.value).toBeNull();
    expect(await cached(app, id)).toBe(0);
    expect((await app.cache.session.get())?.vaultId).toBeNull();
    await w.clock.advance(60_000);
    expect(await isListed(app, id)).toBe(false);
    expect(await findVaults(app)).toEqual([]);
    expect(w.tree()).toEqual([]);
    // Nothing is deleted for good: the person has 30 days to change their mind.
    expect(w.google.requests.slice(from).filter(({ method }) => method === 'DELETE')).toEqual([]);
    expect(w.google.files.has(id)).toBe(true);
  });

  it('keeps everything when Drive cannot be reached', async () => {
    const { app, v, id } = await home();
    w.google.fail((r) => r.method === 'PATCH', 'network', 9);
    const work = deleteHousehold(v).catch((error: unknown) => error);
    await w.clock.advance(120_000);
    expect(await work).toMatchObject({ kind: 'offline' });
    expect(app.vault.value).toBe(v);
    expect(await isListed(app, id)).toBe(true);
    expect(await cached(app, id)).toBeGreaterThan(0);
  });

  it.each([false, true])(
    'goes on after the connection died at the trash (answered: %s)',
    async (answered) => {
      const dying = w.dying(1, answered);
      dying.state.armed = false;
      const { app, v, id } = await home(dying);
      const work = deleteHousehold(v, (step) => {
        if (step === 'trash') dying.state.armed = true;
      }).catch((error: unknown) => error);
      await w.clock.advance(120_000);
      expect(await work).toMatchObject({ kind: 'offline' });
      expect(w.google.files.get(id)?.trashed).toBe(answered);
      dying.state.armed = false;
      dying.state.dead = false;
      await deleteHousehold(v);
      expect(w.google.files.get(id)?.trashed).toBe(true);
      expect(app.vault.value).toBeNull();
      expect(await cached(app, id)).toBe(0);
    },
  );

  it('a tab that closed after the trash finishes at the next start', async () => {
    const { v, id, name } = await home();
    await v.app.drive.update(id, { trashed: true });
    v.feed.stop();
    // The feed had already told this device.
    await v.app.cache.apply(id, { put: [], remove: [id] });

    const app = await w.app(sam, { name });
    await finishDeletions(app);
    expect(await cached(app, id)).toBe(0);
    expect(await isListed(app, id)).toBe(false);
    expect((await app.cache.session.get())?.vaultId).toBeNull();
  });

  it('a tab that closed while it was forgetting finishes at the next start', async () => {
    const { app, v, id, name } = await home();
    const file = v.app.private.doc<PrefsDoc>('prefs.json');
    const edit = () => Promise.reject(new Error('the tab was closed'));
    const close = (step: DeleteStep) => {
      if (step === 'forget') vi.spyOn(v.app.private, 'doc').mockReturnValueOnce({ ...file, edit });
    };
    await expect(deleteHousehold(v, close)).rejects.toThrow('closed');
    expect(await cached(app, id)).toBe(0);
    expect(await isListed(app, id)).toBe(true);
    const next = await w.app(sam, { name });
    await finishDeletions(next);
    expect(await isListed(next, id)).toBe(false);
  });

  it('leaves the household that is about to open to the person', async () => {
    const { v, id, name } = await home();
    await v.app.drive.update(id, { trashed: true });
    v.feed.stop();
    const app = await w.app(sam, { name });
    await finishDeletions(app);
    expect(await cached(app, id)).toBeGreaterThan(0);
    expect(await isListed(app, id)).toBe(true);
    await forgetHousehold(app, id);
    expect(await cached(app, id)).toBe(0);
  });

  it('leaves the open household to the person, also when the feed has dropped its folder', async () => {
    const { app, v, id } = await home();
    await app.drive.update(id, { trashed: true });
    await v.feed.poll();
    expect(v.model.item(id)).toBeUndefined();
    await finishDeletions(app);
    expect(app.vault.value).toBe(v);
    expect(await isListed(app, id)).toBe(true);
  });

  it('never forgets one that is there, that it cannot see, or that has unsent changes', async () => {
    const { app, v, id } = await home();
    app.vault.value?.feed.stop();
    app.vault.value = null;
    await app.cache.apply(id, { put: [], remove: [id] });
    await finishDeletions(app);
    expect(await isListed(app, id)).toBe(true);

    w.google.fail((r) => r.url.includes(`/files/${id}`), new Response('', { status: 404 }));
    await finishDeletions(app);
    expect(await isListed(app, id)).toBe(true);

    await app.drive.update(id, { trashed: true });
    const [file] = v.model.items('vaultdoc');
    await v.docs.edit({ fileId: file?.id ?? '' }, (e) => e.set(['name'], 'Not sent'));
    await finishDeletions(app);
    expect(await isListed(app, id)).toBe(true);
  });

  it('nothing that a poll under way brings is written after the cache was emptied', async () => {
    let hold: Promise<void> | null = null;
    const { app, v, id } = await home({
      after: (r) => (r.url.includes('/changes?') && hold ? hold : undefined),
    });
    const other = await w.open(sam, { id, name: '', driveId: null, role: 'owner' });
    await renameHousehold(other, 'Lake house');
    await w.clock.advance(60_000);
    const { promise, resolve } = deferred();
    hold = promise;
    const from = w.google.requests.length;
    const poll = v.feed.poll();
    const asked = () => w.google.requests.slice(from).some(({ url }) => url.includes('/changes?'));
    await expect.poll(asked).toBe(true);
    await forgetHousehold(app, id);
    resolve();
    await poll;
    await w.clock.advance(60_000);
    expect(await cached(app, id)).toBe(0);
    expect(await app.cache.cursor(id)).toBeNull();
  });

  it('takes an unfinished scan along, and leaves that of other households', async () => {
    const { app, v, id } = await home();
    for (const of of [v, { ...v, id: 'other' }]) {
      const scan = await scanDraft(of);
      await scan.add(new Blob([of.id]), null);
      await scan.choose({ name: 'Lease' });
    }
    await forgetHousehold(app, id);
    const left = await app.cache.drafts('scan');
    expect(left.map(({ vaultId }) => vaultId)).toEqual(['other', 'other']);
  });

  it('takes the import from Gmail along, and leaves that of other households', async () => {
    const { app, id } = await home();
    const saved = app.private.doc<PrefsDoc>('prefs.json');
    await saved.edit((e) => {
      for (const map of ['gmail', 'gmailRuns']) {
        e.set([map, `${id}/sam@example.com`], { version: '1' });
        e.set([map, 'other/sam@example.com'], { version: '1' });
      }
    });
    await forgetHousehold(app, id);
    for (const map of ['gmail', 'gmailRuns'] as const) {
      const live = Object.entries(saved.value.value?.[map] ?? {}).filter(([, entry]) => entry.v);
      expect(live.map(([key]) => key)).toEqual(['other/sam@example.com']);
    }
  });

  it('a second household and its cache stay', async () => {
    const { app, v } = await home();
    const other = await seedVault(w.google, sam, { name: 'Lake house' });
    const ref = (await findVaults(app)).find(({ id }) => id === other.id);
    if (!ref) throw new Error('no second household');
    (await openVault(app, ref)).feed.stop();
    await w.clock.advance(60_000);
    await deleteHousehold(v);
    expect((await findVaults(app)).map(({ name }) => name)).toEqual(['Lake house']);
    expect(await cached(app, other.id)).toBeGreaterThan(0);
  });
});

describe('for a member', () => {
  it.each<SeedRole>(['full', 'partial-view', 'partial-edit'])(
    '%s cannot delete the household',
    async (as) => {
      const { v } = await home({}, as);
      await expect(deleteHousehold(v)).rejects.toThrow(RangeError);
      expect([...w.google.files.values()].filter(({ trashed }) => trashed)).toEqual([]);
    },
  );

  it('full can rename it', async () => {
    const { v } = await home({}, 'full');
    await renameHousehold(v, 'Lake house');
    await w.clock.advance(60_000);
    expect(w.tree()).toContain('Lake house');
  });
});

describe('rename', () => {
  const vaultName = (v: OpenVault) => v.model.vault.value?.name.v;

  it('changes the household and its folder, and says so in the activity', async () => {
    const { v, id } = await home();
    await renameHousehold(v, '  Lake house ');
    expect(vaultName(v)).toBe('Lake house');
    expect(w.google.files.get(id)?.name).toBe('Lake house');
    expect(v.model.item(id)?.name).toBe('Lake house');
    await w.clock.advance(60_000);
    const other = await w.app(sam, { locks: testLocks() });
    const [ref] = await findVaults(other);
    expect(ref?.name).toBe('Lake house');
    const log = [...w.google.files.values()].find(({ name }) => name.endsWith('.jsonl'));
    expect(new TextDecoder().decode(log?.content)).toContain('"vault.settings"');
    await expect(renameHousehold(v, '  ')).rejects.toThrow(RangeError);
  });

  it('a second try renames the folder that the first left behind', async () => {
    const { v, id } = await home();
    w.google.fail(
      (r) => r.method === 'PATCH' && r.url.includes(`/files/${id}`),
      new Response('', { status: 403 }),
    );
    await expect(renameHousehold(v, 'Lake house')).rejects.toMatchObject({ status: 403 });
    expect(vaultName(v)).toBe('Lake house');
    await renameHousehold(v, 'Lake house');
    expect(w.google.files.get(id)?.name).toBe('Lake house');
  });
});
