import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { App } from '../app.ts';
import { changeMember, invite, removeMember } from '../sharing/members.ts';
import type { NewInvitation } from '../sharing/members.ts';
import { createHouseholds } from '../shell/households.ts';
import type { Households } from '../shell/households.ts';
import type { ScopeItem } from '../vault/formats.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { deleteHousehold } from './delete.ts';

type Access = Pick<NewInvitation, 'role' | 'scope' | 'expiresAt'>;
const TAXES: ScopeItem = { kind: 'category', id: 'taxes', access: 'view' };
const FULL: Access = { role: 'full', scope: [], expiresAt: null };
const PARTIAL: Access = { role: 'partial', scope: [TAXES], expiresAt: null };

const replaceState = vi.fn();
let w: World;
let bob: FakeUser;
let ref: VaultRef;
let v: OpenVault;
beforeEach(async () => {
  vi.stubGlobal('document', { baseURI: 'https://deedbox.test/app/' });
  vi.stubGlobal('history', { replaceState });
  vi.stubGlobal('location', { hash: '#/p/will' });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  w = world();
  const ann = w.person('ann', { name: 'Ann Moss' });
  bob = w.person('bob', { name: 'Bob Reed' });
  ref = await seedVault(w.google, ann, {
    name: 'Moss household',
    pages: [
      { type: 'taxes.year', title: '2026', id: 'y26' },
      { type: 'legal.will', title: 'Will', id: 'will' },
    ],
  });
  v = await w.open(ann, ref);
  return () => void vi.unstubAllGlobals();
});

/** Bob has it open. */
async function reading(access: Access): Promise<{ app: App; households: Households }> {
  await invite(v, { ...access, email: bob.email, pageId: null });
  await w.pickAll(bob);
  const app = await w.app(bob);
  const households = createHouseholds(app);
  await expect.poll(() => households.phase.value.kind).toBe('open');
  await app.vault.value?.feed.rebuild();
  return { app, households };
}
const poll = async (app: App) => {
  await w.clock.advance(60_000);
  await app.vault.peek()?.feed.poll();
};
const cached = async (app: App) => (await app.cache.loadVault(ref.id)).length;

describe('a household that somebody has open', () => {
  it.each<[string, Access, (id: string) => Promise<unknown>]>([
    ['a full member who is removed', FULL, (id) => removeMember(v, id)],
    ['a partial member who is removed', PARTIAL, (id) => removeMember(v, id)],
    ['a full member of a deleted household', FULL, () => deleteHousehold(v)],
    ['a partial member of a deleted household', PARTIAL, () => deleteHousehold(v)],
  ])('closes and leaves this device: %s', async (_, access, end) => {
    const { app, households } = await reading(access);
    expect(app.vault.value?.role).toBe(access.role);
    expect(await cached(app)).toBeGreaterThan(0);
    await end(bob.permissionId);
    await poll(app);
    await expect
      .poll(() => households.phase.value)
      .toEqual({ kind: 'missing', name: 'Moss household', vaults: [] });
    expect(app.vault.value).toBeNull();
    expect(await cached(app)).toBe(0);
    expect(replaceState).toHaveBeenLastCalledWith(null, '', '#/');
  });

  it('goes on with what is left for somebody who may see less of it', async () => {
    const { app, households } = await reading(FULL);
    expect([...(app.vault.value?.model.pages.value.keys() ?? [])]).toHaveLength(2);
    await changeMember(v, bob.permissionId, PARTIAL);
    await w.pickAll(bob);
    await poll(app);
    await expect.poll(() => app.vault.value?.role).toBe('partial');
    expect(households.phase.value.kind).toBe('open');
    const pages = app.vault.value?.model.pages.value ?? new Map();
    expect([...pages.values()].map(({ title }) => title)).toEqual(['2026']);
    expect(app.vault.value?.model.item(ref.id)).toBeUndefined();
  });

  it('keeps the changes that did not reach Drive, for when they are let in again', async () => {
    const { app, households } = await reading(FULL);
    const pending = { vaultId: ref.id, fileId: 'x', changes: {} };
    vi.spyOn(app.cache, 'outbox').mockResolvedValue([pending as never]);
    await removeMember(v, bob.permissionId);
    await poll(app);
    await expect.poll(() => households.phase.value.kind).toBe('missing');
    // The screen says so before anything is forgotten.
    await expect.poll(async () => (await app.cache.session.get())?.vaultId).toBeNull();
    expect(await app.cache.cursor(ref.id)).not.toBeNull();
  });

  it('is not given up while Google cannot be asked', async () => {
    const { app, households } = await reading(PARTIAL);
    await removeMember(v, bob.permissionId);
    const open = app.vault.peek();
    const isList = (r: Request) => r.method === 'GET' && r.url.includes('vf.kind');
    w.google.fail(isList, new Response('', { status: 403 }), 1);
    await poll(app);
    await expect.poll(() => vi.mocked(console.warn).mock.calls.length).toBeGreaterThan(0);
    expect(app.vault.value).toBe(open);
    await poll(app);
    await expect.poll(() => households.phase.value.kind).toBe('missing');
  });

  it('is asked about again when Drive still listed it the first time', async () => {
    const { app, households } = await reading(FULL);
    const open = app.vault.peek();
    const root = await app.drive.get(ref.id);
    await removeMember(v, bob.permissionId);
    const list = vi.spyOn(app.drive, 'list').mockImplementationOnce(async function* () {
      yield root;
    });
    await poll(app);
    await expect.poll(() => list.mock.settledResults.length).toBeGreaterThan(1);
    expect(app.vault.value).toBe(open);
    await poll(app);
    await expect.poll(() => households.phase.value.kind).toBe('missing');
  });

  it('is asked about again when an answer fails to come until after the next poll', async () => {
    const { app, households } = await reading(FULL);
    const open = app.vault.peek();
    await removeMember(v, bob.permissionId);
    let reject = (_: Error) => {};
    const answer = new Promise<never>((_, no) => void (reject = no));
    vi.spyOn(app.drive, 'list').mockImplementationOnce(async function* () {
      yield await answer;
    });
    await poll(app);
    await poll(app);
    reject(new Error('timed out'));
    await expect.poll(() => vi.mocked(console.warn).mock.calls.length).toBeGreaterThan(0);
    expect(app.vault.value).toBe(open);
    await poll(app);
    await expect.poll(() => households.phase.value.kind).toBe('missing');
  });
});
