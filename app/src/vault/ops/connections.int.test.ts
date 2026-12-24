import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it } from 'vitest';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import type { App } from '../../app.ts';
import { createVault, openVault } from '../open.ts';
import type { OpenVault, VaultRef } from '../open.ts';
import { connect, connectionsOf, disconnect } from './connections.ts';
import { createPage } from './pages.ts';

let w: World;
let app: App;
let bob: FakeUser;
let ref: VaultRef;
let v: OpenVault;
let bee: string;
let rex: string;
beforeEach(async () => {
  w = world();
  bob = w.person('bob');
  app = await w.app(w.person('ann'));
  ref = await createVault(app, { name: 'Home' });
  v = await openVault(app, ref);
  bee = await createPage(v, { type: 'family.person', title: 'Bee' });
  rex = await createPage(v, { type: 'family.pet', title: 'Rex' });
  await w.clock.advance(120_000);
});

const side = (from: string, to: string, at = v) => {
  const register = at.model.pages.value.get(from)?.doc.connections[to];
  return register?.del ? null : register?.v;
};
async function types(): Promise<string[]> {
  await w.clock.advance(0);
  return (await app.cache.events(v.id)).map(({ type }) => type);
}

it('writes both pages and logs once', async () => {
  await connect(v, bee, rex, { label: 'Owner' });
  await connect(v, rex, bee, { label: 'Owner' });
  expect(side(bee, rex)).toEqual({ auto: false, label: 'Owner' });
  expect(side(rex, bee)).toEqual({ auto: false, label: 'Owner' });
  expect(await types()).toEqual(['connection.add']);
  await disconnect(v, rex, bee);
  await disconnect(v, rex, bee);
  expect([side(bee, rex), side(rex, bee)]).toEqual([null, null]);
  expect(await types()).toEqual(['connection.add', 'connection.remove']);
});

it('an automatic connection leaves the decisions of people alone', async () => {
  await connect(v, bee, rex, { auto: true });
  expect(side(bee, rex)).toEqual({ auto: true });
  await connect(v, bee, rex, { label: 'Owner' });
  await connect(v, bee, rex, { auto: true });
  expect(side(bee, rex)).toEqual({ auto: false, label: 'Owner' });
  await disconnect(v, bee, rex);
  await connect(v, bee, rex, { auto: true });
  expect(side(bee, rex)).toBeNull();
});

it('writes the side a person can edit', async () => {
  const folderOf = (id: string) => v.model.pages.value.get(id)?.folderId ?? '';
  await w.share(app, ref.id, 'reader', bob);
  await w.share(app, folderOf(bee), 'writer', bob);
  const other = await openVault(await w.app(bob), { ...ref, role: 'partial' });
  await connect(other, rex, bee);
  expect([side(bee, rex, other), side(rex, bee, other)]).toEqual([{ auto: false }, undefined]);
});

it('refuses a page and itself, and two pages that cannot be edited', async () => {
  await expect(connect(v, bee, bee)).rejects.toBeInstanceOf(RangeError);
  await expect(connect(v, 'x', 'y')).rejects.toMatchObject({ kind: 'no-access' });
  await expect(disconnect(v, 'x', 'y')).rejects.toMatchObject({ kind: 'no-access' });
});

describe('with one side that cannot be edited', () => {
  let other: OpenVault;
  const effective = (from: string, to: string, at = v) =>
    connectionsOf(at.model.pages.value, from).get(to);
  beforeEach(async () => {
    const folderOf = (id: string) => v.model.pages.value.get(id)?.folderId ?? '';
    await connect(v, bee, rex, { label: 'Owner' });
    await w.clock.advance(120_000);
    await w.share(app, ref.id, 'reader', bob);
    await w.share(app, folderOf(bee), 'writer', bob);
    other = await openVault(await w.app(bob), { ...ref, role: 'partial' });
  });

  it('both pages show what was written last', async () => {
    expect(effective(rex, bee, other)).toEqual({ auto: false, label: 'Owner' });
    await disconnect(other, rex, bee);
    expect(side(rex, bee, other)).toEqual({ auto: false, label: 'Owner' });
    expect([effective(bee, rex, other), effective(rex, bee, other)]).toEqual([null, null]);
  });

  it('a connection that only the other side has can be removed too', async () => {
    await disconnect(v, bee, rex);
    await connect(v, bee, rex);
    await w.clock.advance(120_000);
    const fresh = await openVault(await w.app(bob), { ...ref, role: 'partial' });
    // As a merge or an interrupted run leaves it.
    const record = fresh.model.pages.value.get(bee)?.recordId ?? '';
    await fresh.docs.edit({ fileId: record }, (e) => e.del(['connections', rex]));
    await v.docs.edit({ fileId: v.model.pages.value.get(rex)?.recordId ?? '' }, (e) =>
      e.set(['connections', bee], { auto: true }),
    );
    await w.clock.advance(120_000);
    await fresh.feed.poll();
    expect(effective(bee, rex, fresh)).toEqual({ auto: true });
    await disconnect(fresh, bee, rex);
    expect(effective(bee, rex, fresh)).toBeNull();
  });
});
