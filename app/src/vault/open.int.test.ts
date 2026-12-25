import type { FakeUser } from '@deedbox/fake-google';
import { registry } from '@deedbox/registry';
import type { Category } from '@deedbox/registry';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedDrive } from '../../test/sharedDrive.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { App } from '../app.ts';
import { followConnection } from '../core/online.ts';
import { settle } from '../core/testing.ts';
import { fence, upcast } from '../sync/migrate.ts';
import { completeVault, ensureLogs, householdFolder } from './bootstrap.ts';
import type { AccessDoc, ActivityEvent, Member, VaultDoc } from './formats.ts';
import { createVault, findVaults, markLeft, openVault } from './open.ts';
import type { OpenVault, VaultRef } from './open.ts';
import { createPage } from './ops/pages.ts';
import { prefsOf } from './privateStore.ts';
import { writeTags } from './tags.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

const LAYOUT = [
  'Home',
  'Home/Business',
  'Home/Contacts',
  'Home/Employment',
  'Home/Family',
  'Home/Family Resources',
  'Home/Finance',
  'Home/Inbox',
  'Home/Insurance',
  'Home/Legal',
  'Home/Passwords',
  'Home/Property',
  'Home/Taxes',
  'Home/_system',
  'Home/_system/access',
  'Home/_system/access.json',
  'Home/_system/activity',
  'Home/_system/activity/ANN.jsonl',
  'Home/_system/inbox',
  'Home/_system/links',
  'Home/_system/links.json',
  'Home/_system/score.json',
  'Home/vault.json',
];

let w: World;
let ann: FakeUser;
let bob: FakeUser;
beforeEach(() => {
  w = world();
  ann = w.person('ann');
  bob = w.person('bob');
});

const layout = (at: World) => at.tree().map((path) => path.replace(/[^/]*(?=\.jsonl$)/, 'ANN'));
const folderIds = (at = w) => {
  const doc = at.json<VaultDoc>('Home/vault.json');
  return Object.fromEntries(Object.entries(doc.folders).map(([key, { v }]) => [key, v]));
};

/** Every folder that vault.json names exists, and nothing exists twice. */
function expectWhole(at = w, others = 0): void {
  const more = Array.from({ length: others }, () => 'Home/_system/activity/ANN.jsonl');
  expect(layout(at)).toEqual([...LAYOUT, ...more].toSorted());
  const ids = Object.values(folderIds(at));
  expect(ids).toHaveLength(registry.categories.length + 6);
  expect(ids.filter((id) => !at.google.files.has(id ?? ''))).toEqual([]);
}

async function onlyVault(app: App): Promise<VaultRef> {
  const [ref, ...others] = await findVaults(app);
  if (!ref || others.length > 0) throw new Error('expected one household');
  return ref;
}

describe('createVault', () => {
  it('makes a folder that was lost to the network later, with the ID it has in the document', async () => {
    let isDown = true;
    const app = await w.app(ann, {
      async before(r) {
        const isIt = isDown && r.method === 'POST' && (await r.clone().text()).includes('"Taxes"');
        if (isIt) throw new TypeError('fetch failed');
      },
    });
    await createVault(app, { name: 'Home' }).catch(() => {});
    await w.clock.advance(5 * MINUTE);
    const before = folderIds();
    expect([before['taxes'], w.file('Home/Taxes')]).toEqual([expect.any(String), undefined]);
    isDown = false;
    await w.open(ann, await onlyVault(app));
    await w.clock.advance(5 * MINUTE);
    expectWhole();
    expect(folderIds()).toEqual(before);
  });

  it('makes the whole layout, with its owner on the roster', async () => {
    const ref = await createVault(await w.app(ann), { name: 'Home' });
    expect(ref).toEqual({ id: w.file('Home')?.id, name: 'Home', driveId: null, role: 'owner' });
    expectWhole();
    expect(w.json('Home/vault.json')).toMatchObject({
      schema: 1,
      kind: 'vault',
      id: ref.id,
      mode: 'my-drive',
      name: { v: 'Home', by: ann.permissionId },
    });
    const { members } = w.json<AccessDoc>('Home/_system/access.json');
    expect(members).toMatchObject({
      [ann.permissionId]: { v: { email: 'ann@example.com', role: 'owner', scope: [] } },
    });
    expect(w.file('Home/Taxes')?.appProperties).toEqual({
      'vf.kind': 'category',
      'vf.vault': ref.id,
      'vf.cat': 'taxes',
    });
  });

  it('opens from the cache afterwards, without another listing', async () => {
    const app = await w.app(ann);
    const ref = await createVault(app, { name: 'Home' });
    w.google.requests.length = 0;
    const v = await openVault(app, ref);
    expect(v.model.vault.value?.name.v).toBe('Home');
    await w.clock.advance(0);
    await v.feed.poll();
    const urls = w.google.requests.map(({ url }) => decodeURIComponent(url));
    expect(urls.filter((url) => url.includes('vf.vault'))).toEqual([]);
    expect(urls.filter((url) => url.includes('/changes?'))).toHaveLength(1);
  });

  it('starts in a folder of a shared drive, with the people who are in it', async () => {
    const boss = w.person('boss', { canCreateDrives: true });
    const drive = await sharedDrive(w.google, boss);
    await drive.add(bob.email);
    const parentId = drive.folderId;

    const app = await w.app(boss);
    const members = { [bob.permissionId]: { email: bob.email, role: 'full' } as Member };
    const ref = await createVault(app, { name: 'Home', parentId, members });
    expect(ref).toMatchObject({ driveId: drive.id, role: 'owner' });
    expect(w.json('Papers/Home/vault.json')).toMatchObject({ mode: 'shared-drive' });
    const access = w.json<AccessDoc>('Papers/Home/_system/access.json');
    expect(access.members).toMatchObject({
      [boss.permissionId]: { v: { role: 'owner' } },
      [bob.permissionId]: { v: { role: 'full' } },
    });
    const logs = w.tree('Papers/Home/_system/activity').slice(1).toSorted();
    const people = [boss.permissionId, bob.permissionId].toSorted();
    expect(logs).toEqual(people.map((id) => `Papers/Home/_system/activity/${id}.jsonl`));
    expect((await w.open(boss, ref)).role).toBe('owner');

    const ids = [...w.google.files.values()].filter(({ driveId }) => driveId === drive.id);
    w.google.grant(
      bob,
      ids.map(({ id }) => id),
    );
    const [found] = await findVaults(await w.app(bob));
    expect(found).toEqual({ ...ref, role: 'full' });
    const v = await w.open(bob, found ?? ref);
    expect(v.role).toBe('full');
    expect(v.model.system<AccessDoc>('access').value).toEqual(access);
  });
});

describe('an interrupted creation', () => {
  const members = { bob: { email: 'bob@example.com', role: 'full' } as Member };
  const isBobs = (path: string) => path.endsWith('/bob.jsonl');
  const roster = (at: World) =>
    Object.keys(at.json<AccessDoc>('Home/_system/access.json').members).toSorted();

  async function interrupt(at: World, n: number, answered: boolean) {
    const user = at.person('ann');
    const name = `interrupted-${n}-${answered}-${Math.random()}`;
    const app = await at.app(user, { name, ...at.dying(n, answered) });
    const created = await createVault(app, { name: 'Home', members }).then(
      () => true,
      () => false,
    );
    return { created, name, user };
  }

  /** Resolves to true when request n was never made. */
  async function resume(n: number, answered: boolean): Promise<boolean> {
    const at = world();
    const { created, name, user } = await interrupt(at, n, answered);
    // On the same browser, and on another one that knows nothing of it.
    const app = await at.app(user, n % 2 ? { name } : {});
    // Without a folder there is nothing to go on with, and nothing left behind.
    if (at.tree().length === 0) return created;
    const v = await openVault(app, await onlyVault(app));
    expect(v.role).toBe('owner');
    await completeVault(v);
    await v.docs.flush();
    expectWhole(at, at.tree().filter(isBobs).length);
    await v.feed.rebuild();
    expect(v.model.vault.value?.folders['taxes']?.v).toBe(at.file('Home/Taxes')?.id);
    // Only the browser that began knows who else belongs to it. It adds them when it is back.
    const first = await at.app(user, { name });
    await completeVault(await openVault(first, await onlyVault(first)));
    expect(roster(at)).toEqual([user.permissionId, 'bob'].toSorted());
    expect(at.tree().filter(isBobs)).toHaveLength(1);
    expectWhole(at, 1);
    return created;
  }

  it.each([
    ['before', false],
    ['after', true],
  ])(
    'dies %s any one request, and the next open finishes it',
    async (_, answered) => {
      const batch = 10;
      let n = 1;
      for (let whole = false; !whole; n += batch) {
        const runs = Array.from({ length: batch }, (_none, i) => resume(n + i, answered));
        whole = (await Promise.all(runs)).includes(true);
      }
      expect(n).toBeGreaterThan(25);
    },
    30_000,
  );

  it('ends with one of everything when two devices finish it at once', async () => {
    const root = (r: Request) => r.method === 'POST' && r.url.includes('/drive/v3/files?');
    let isDead = false;
    const dying = await w.app(ann, {
      before() {
        if (isDead) throw new TypeError('fetch failed');
      },
      after(r) {
        isDead ||= root(r);
      },
    });
    await expect(createVault(dying, { name: 'Home' })).rejects.toMatchObject({ kind: 'offline' });
    expect(w.tree()).toEqual(['Home']);
    const apps = [await w.app(ann), await w.app(ann)];
    const refs = await Promise.all(apps.map(async (app) => ({ app, found: await onlyVault(app) })));
    const opened = await Promise.all(refs.map(({ app, found }) => openVault(app, found)));
    await w.clock.advance(5 * MINUTE);
    for (const v of opened) {
      await v.feed.poll();
      expect(v.model.vault.value?.folders['taxes']?.v).toBe(folderIds()['taxes']);
    }
    await w.clock.advance(5 * MINUTE);
    expectWhole();
  });

  it('is not made twice by a device that opens it while it is being made', async () => {
    const second = await w.app(ann);
    let opening: Promise<OpenVault> | undefined;
    const first = await w.app(ann, {
      after() {
        if (w.tree().length === 0) return;
        opening ??= onlyVault(second).then((ref) => openVault(second, ref));
      },
    });
    const ref = await createVault(first, { name: 'Home' });
    const opened = [await openVault(first, ref), await opening];
    await w.clock.advance(5 * MINUTE);
    expectWhole();
    for (const v of opened) {
      await v?.feed.poll();
      expect(v?.model.vault.value?.folders['taxes']?.v).toBe(w.file('Home/Taxes')?.id);
    }
  });

  it('is finished at once when a folder is asked for, not only in the background', async () => {
    const { name } = await interrupt(w, 6, false);
    const app = await w.app(ann, { name });
    const v = await openVault(app, await onlyVault(app));
    const id = await householdFolder(v, 'taxes');
    expect(w.google.files.get(id)?.name).toBe('Taxes');
  });
});

describe('a household that lost something', () => {
  let ref: VaultRef;
  beforeEach(async () => {
    ref = await createVault(await w.app(ann), { name: 'Home' });
    await w.clock.advance(2 * MINUTE);
  });

  it('takes a folder back out of the trash, with the same ID', async () => {
    const { drive } = await w.app(ann);
    const before = folderIds();
    await drive.update(before['taxes'] ?? '', { trashed: true });
    await w.open(ann, ref);
    await w.clock.advance(0);
    expectWhole();
    expect(folderIds()).toEqual(before);
  });

  it('gets a new folder for one that was deleted for good', async () => {
    const { drive } = await w.app(ann);
    const before = folderIds();
    await drive.delete(before['taxes'] ?? '');
    const v = await w.open(ann, ref);
    const asked = householdFolder(v, 'taxes');
    await w.clock.advance(2 * MINUTE);
    expectWhole();
    expect(await asked).toBe(folderIds()['taxes']);
    expect(folderIds()).toEqual({ ...before, taxes: w.file('Home/Taxes')?.id });
  });

  it('keeps the ID of a folder while Drive only fails for a time', async () => {
    const { drive } = await w.app(ann);
    const before = folderIds();
    const taxes = before['taxes'] ?? '';
    let isDown = true;
    const isAboutIt = (r: Request) => isDown && r.method === 'GET' && r.url.includes(taxes);
    w.google.fail(isAboutIt, new Response('{}', { status: 503 }), Infinity);
    await drive.update(taxes, { trashed: true });
    await w.open(ann, ref);
    await w.clock.advance(5 * MINUTE);
    expect(folderIds()).toEqual(before);
    isDown = false;
    await w.open(ann, ref);
    await w.clock.advance(5 * MINUTE);
    expectWhole();
    expect(folderIds()).toEqual(before);
  });

  it('gets a new vault.json for one that was deleted for good, and names that one', async () => {
    const { drive } = await w.app(ann);
    const before = w.file('Home/vault.json')?.id;
    await drive.delete(before ?? '');
    const v = await w.open(ann, ref);
    await w.clock.advance(2 * MINUTE);
    const { id } = w.file('Home/vault.json') ?? {};
    expect(id).not.toBe(before);
    expect(w.file('Home')?.appProperties['vf.doc']).toBe(id);
    expect(v.model.vault.value?.name.v).toBe('Home');
    expectWhole();
  });

  it('gets back a document that was deleted for good or put in the trash', async () => {
    const { drive } = await w.app(ann);
    const links = w.file('Home/_system/links.json')?.id ?? '';
    await drive.update(links, { trashed: true });
    await drive.delete(w.file('Home/_system/score.json')?.id ?? '');
    await completeVault(await w.open(ann, ref));
    expectWhole();
    expect(w.file('Home/_system/links.json')?.id).toBe(links);
    expect(w.json('Home/_system/score.json')).toEqual({ schema: 1, kind: 'score' });
  });

  it('a member does not replace a folder that is only not granted to them', async () => {
    const app = await w.app(ann);
    const permission = { type: 'user', role: 'writer', emailAddress: bob.email } as const;
    await app.drive.permissions.create(ref.id, permission);
    const taxes = w.file('Home/Taxes')?.id;
    const files = [...w.google.files.keys()].filter((id) => id !== taxes);
    w.google.grant(
      bob,
      files.filter((id) => w.google.files.get(id)?.space === 'drive'),
    );
    const v = await w.open(bob, { ...ref, role: 'full' });
    expect(v.role).toBe('full');
    const asked = householdFolder(v, 'taxes').catch((error: unknown) => error);
    await w.clock.advance(5 * MINUTE);
    expect(await asked).toMatchObject({ kind: 'no-access' });
    expectWhole();
    expect(folderIds()['taxes']).toBe(taxes);
  });
});

describe('a category that a later release adds', () => {
  const garden: Category = {
    id: 'garden',
    label: 'Garden',
    folder: 'Garden',
    icon: 'home',
    order: 1200,
    intro: 'Plants.',
    types: [],
    documents: [],
  };
  let ref: VaultRef;
  beforeEach(async () => {
    const app = await w.app(ann);
    ref = await createVault(app, { name: 'Home' });
    await w.share(app, ref.id, 'writer', bob);
    await w.clock.advance(5 * MINUTE);
    registry.categories.push(garden);
  });
  afterEach(() => {
    registry.categories.pop();
  });

  const gardens = () => w.tree('Home/Garden');
  const registered = () => folderIds()['garden'];

  it('gets one folder when two people open the household at once', async () => {
    const [one, two] = [await w.app(ann), await w.app(bob)];
    const opened = await Promise.all([
      openVault(one, ref),
      openVault(two, { ...ref, role: 'full' }),
    ]);
    await w.clock.advance(30 * SECOND);
    // Nothing is made while the other could still write another ID.
    expect(gardens()).toEqual([]);
    await w.clock.advance(5 * MINUTE);
    expect(gardens()).toEqual(['Home/Garden']);
    expect(registered()).toBe(w.file('Home/Garden')?.id);
    for (const v of opened) {
      await v.feed.poll();
      expect(v.model.vault.value?.folders['garden']?.v).toBe(registered());
    }
  });

  it('gets one folder when the second person opens while the first is waiting', async () => {
    await openVault(await w.app(ann), ref);
    await w.clock.advance(20 * SECOND);
    const id = registered();
    expect(id).toBeDefined();
    await openVault(await w.app(bob), { ...ref, role: 'full' });
    await w.clock.advance(20 * SECOND);
    expect([gardens(), registered()]).toEqual([[], id]);
    await w.clock.advance(5 * MINUTE);
    expect(gardens()).toEqual(['Home/Garden']);
    expect(w.file('Home/Garden')?.id).toBe(id);
  });

  it('gets one folder from two tabs', async () => {
    const one = await w.app(ann, { name: 'tabs' });
    const two = await w.app(ann, { name: 'tabs', locks: one.locks });
    await Promise.all([openVault(one, ref), openVault(two, ref)]);
    await w.clock.advance(10 * MINUTE);
    expect(gardens()).toEqual(['Home/Garden']);
  });

  it('takes a folder that is there already, without waiting', async () => {
    const { drive } = await w.app(ann);
    const tags = writeTags({ kind: 'category', vault: ref.id, cat: 'garden' });
    const made = { name: 'Garden', parents: [ref.id], appProperties: tags };
    const { id } = await drive.createFolder(made);
    await openVault(await w.app(ann), ref);
    await w.clock.advance(0);
    expect([gardens(), registered()]).toEqual([['Home/Garden'], id]);
  });

  it('points back at the folder when an old edit named another', async () => {
    await openVault(await w.app(ann), ref);
    await w.clock.advance(5 * MINUTE);
    const id = registered();
    const late = await w.app(ann);
    const [other = ''] = await late.drive.ids(1);
    const v = await openVault(late, ref);
    const fileId = v.model.items('vaultdoc')[0]?.id ?? '';
    await v.docs.edit({ fileId }, (e) => e.set(['folders', 'garden'], other));
    await w.clock.advance(5 * MINUTE);
    expect(registered()).toBe(other);
    await openVault(await w.app(ann), ref);
    await w.clock.advance(5 * MINUTE);
    expect([gardens(), registered()]).toEqual([['Home/Garden'], id]);
  });

  it('is finished by the next open when the first was closed too early', async () => {
    let online = true;
    const before = () => {
      if (!online) throw new TypeError('fetch failed');
    };
    await openVault(await w.app(ann, { before }), ref);
    await w.clock.advance(20 * SECOND);
    online = false;
    await w.clock.advance(10 * MINUTE);
    expect(gardens()).toEqual([]);
    await openVault(await w.app(bob), { ...ref, role: 'full' });
    await w.clock.advance(5 * MINUTE);
    expect(gardens()).toEqual(['Home/Garden']);
  });
});

describe('roles', () => {
  let ref: VaultRef;
  let app: App;
  beforeEach(async () => {
    app = await w.app(ann);
    ref = await createVault(app, { name: 'Home' });
  });

  it('full: everything but the ownership', async () => {
    await w.share(app, ref.id, 'writer', bob);
    const bobs = await w.app(bob);
    const found = await findVaults(bobs);
    expect(found).toEqual([{ ...ref, role: 'full' }]);
    const v = await openVault(bobs, found[0] ?? ref);
    expect([v.role, v.me]).toEqual(['full', bob.permissionId]);
    expect(v.model.vault.value?.name.v).toBe('Home');
    const before = w.tree();
    await w.clock.advance(5 * MINUTE);
    expect(w.tree()).toEqual(before);
  });

  it('partial: a manifest and what it covers', async () => {
    const v = await openVault(app, ref);
    const category = w.file('Home/Family')?.id ?? '';
    const reg = <T>(value: T) => ({ v: value, t: '2027', by: ann.permissionId });
    const manifest = {
      schema: 1,
      kind: 'manifest',
      vaultId: ref.id,
      vaultName: reg('Home'),
      memberId: bob.permissionId,
      role: reg('partial'),
      locked: reg(false),
      items: { [category]: reg({ kind: 'category', pageId: null }) },
    };
    const { id } = await app.drive.createText(
      {
        name: `${bob.permissionId}.json`,
        parents: [w.file('Home/_system/access')?.id ?? ''],
        mimeType: 'application/json',
        appProperties: writeTags({ kind: 'manifest', vault: ref.id }),
      },
      JSON.stringify(manifest),
    );
    await w.share(app, id, 'writer', bob);
    await w.share(app, category, 'reader', bob);
    const bobs = await w.app(bob);
    const found = await findVaults(bobs);
    expect(found).toEqual([{ ...ref, role: 'partial' }]);
    const partial = await openVault(bobs, found[0] ?? ref);
    expect(partial.role).toBe('partial');
    expect(partial.model.vault.value).toBeNull();
    expect(partial.model.system('access').value).toBeNull();
    expect(partial.model.system('manifest').value).toMatchObject({ vaultName: { v: 'Home' } });
    expect(await householdFolder(partial, 'family')).toBe(category);
    await expect(householdFolder(partial, 'taxes')).rejects.toMatchObject({ kind: 'no-access' });
    // The owner sees the manifest too, and it does not make a second household of it.
    expect(await findVaults(app)).toEqual([ref]);
    partial.log({ type: 'page.update' });
    v.log({ type: 'vault.settings' });
    await w.clock.advance(MINUTE);
    expect(await bobs.cache.events(ref.id)).toEqual([]);
  });

  it('nobody opens what they cannot see', async () => {
    const bobs = await w.app(bob);
    expect(await findVaults(bobs)).toEqual([]);
    await expect(openVault(bobs, ref)).rejects.toMatchObject({ kind: 'no-access' });
  });
});

describe('findVaults', () => {
  it('has the household opened last first, and leaves out the trash', async () => {
    const app = await w.app(ann);
    const refs: VaultRef[] = [];
    for (const name of ['A', 'B', 'C']) refs.push(await createVault(app, { name }));
    const [a, b, c] = refs as [VaultRef, VaultRef, VaultRef];
    await openVault(app, b);
    await w.clock.advance(MINUTE);
    await openVault(app, c);
    await w.clock.advance(MINUTE);
    expect((await findVaults(app)).map(({ name }) => name)).toEqual(['C', 'B', 'A']);
    await app.drive.update(b.id, { trashed: true });
    expect(await findVaults(await w.app(ann))).toEqual([c, a]);
  });

  it('tells which one the person has left, until they open it again', async () => {
    const annsApp = await w.app(ann);
    const { id } = await createVault(annsApp, { name: 'Home' });
    await w.share(annsApp, id, 'writer', bob);
    const phone = await w.app(bob);
    const ref = await onlyVault(phone);
    const onPhone = await openVault(phone, ref);
    await expect.poll(async () => (await prefsOf(phone).load())?.vaults?.[id]?.v).toBeTruthy();

    const laptop = await w.app(bob);
    await markLeft(laptop, id);
    expect(await onlyVault(laptop)).toEqual({ ...ref, left: true });
    // The phone has it open and has not heard of it. Opening it there again is no return.
    onPhone.feed.stop();
    await openVault(phone, ref);
    await settle(50);
    expect(await onlyVault(await w.app(bob))).toMatchObject({ left: true });

    await openVault(laptop, ref);
    await expect.poll(() => onlyVault(laptop)).toEqual(ref);
  });

  it('works without preferences, not without Drive', async () => {
    const app = await w.app(ann);
    const ref = await createVault(app, { name: 'Home' });
    w.google.fail((r) => r.url.includes('spaces=appDataFolder'), 'network');
    expect(await findVaults(app)).toEqual([ref]);
    w.google.fail((r) => r.url.includes('spaces=drive'), 'network');
    await expect(findVaults(app)).rejects.toMatchObject({ kind: 'offline' });
  });
});

describe('an open household', () => {
  let app: App;
  let v: OpenVault;
  beforeEach(async () => {
    app = await w.app(ann, { name: `open-${Math.random()}` });
    v = await openVault(app, await createVault(app, { name: 'Home' }));
  });
  const events = () =>
    new TextDecoder()
      .decode(w.file(`Home/_system/activity/${ann.permissionId}.jsonl`)?.content)
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as ActivityEvent);

  it('makes the activity file of a member only once', async () => {
    const files = () => w.tree('Home/_system/activity').slice(1);
    await ensureLogs(v, [ann.permissionId, bob.permissionId]);
    expect(files()).toHaveLength(2);
    expect(files()).toContain(`Home/_system/activity/${bob.permissionId}.jsonl`);
    // Another device has not heard of it yet.
    await ensureLogs(await openVault(await w.app(ann), { ...v, name: 'Home' }), [bob.permissionId]);
    expect(files()).toHaveLength(2);
  });

  it('opens from the cache without a sign-in', async () => {
    await w.clock.advance(2 * MINUTE);
    const next = await w.app(ann, { name: app.cache.name, stayExpired: true });
    const offline = await openVault(next, { ...v, name: 'Home' });
    expect(offline.role).toBe('owner');
    expect(offline.model.vault.value?.name.v).toBe('Home');
  });

  it('opens from the cache with every unsent edit, also of two tabs', async () => {
    let isOnline = true;
    const o = {
      name: app.cache.name,
      locks: app.locks,
      before() {
        if (!isOnline) throw new TypeError('fetch failed');
      },
    };
    const tabs = [await w.app(ann, o), await w.app(ann, o)];
    const open = tabs.map((tab) => openVault(tab, { ...v, name: 'Home' }));
    const opened = await Promise.all(open);
    await w.clock.advance(2 * MINUTE);
    isOnline = false;
    const fileId = v.model.items('vaultdoc')[0]?.id ?? '';
    for (const [i, { docs }] of opened.entries()) {
      await docs.edit({ fileId }, (e) => e.set(['onboarding', `q${i}`], 'yes'));
    }
    const next = await openVault(await w.app(ann, { ...o, stayExpired: true }), {
      ...v,
      name: 'Home',
    });
    expect(next.model.vault.value?.onboarding).toMatchObject({
      q0: { v: 'yes' },
      q1: { v: 'yes' },
    });
  });

  it('does not show what another tab removed while it was opening', async () => {
    const page = await createPage(v, { type: 'family.person', title: 'Bee' });
    await w.clock.advance(2 * MINUTE);
    const folderId = v.model.pages.value.get(page)?.folderId ?? '';
    const next = await w.app(ann, { name: app.cache.name, locks: app.locks });
    const cache = next.cache.pin();
    const loadVault = async (id: string) => {
      const loaded = await cache.loadVault(id);
      await w.clock.sleep(SECOND);
      return loaded;
    };
    next.cache.pin = () => ({ ...cache, loadVault });
    const opening = openVault(next, { ...v, name: 'Home' });
    await w.clock.advance(0);
    await app.drive.update(folderId, { trashed: true });
    await v.feed.poll();
    await w.clock.advance(MINUTE);
    const opened = await opening;
    await opened.feed.poll();
    expect([v, opened].map(({ model }) => model.item(folderId))).toEqual([undefined, undefined]);
  });

  it('is read-only while there is no network, and stays so while it tries again', async () => {
    expect(v.editable.value).toBe(true);
    w.google.fail((r) => r.url.includes('/changes'), 'network');
    await v.feed.poll();
    expect(v.editable.value).toBe(false);
    const seen: boolean[] = [];
    const stop = v.editable.subscribe((editable) => seen.push(editable));
    await v.feed.poll();
    stop();
    expect(seen).toEqual([false, true]);
  });

  it('is read-only as soon as the browser knows that it is offline, also without a token', () => {
    const connection = new EventTarget();
    const stop = followConnection(connection, () => false);
    expect(v.editable.value).toBe(false);
    stop();
    followConnection(connection, () => true)();
    expect(v.editable.value).toBe(true);
  });

  it('logs events under the name of their author, and keeps unsent ones over a restart', async () => {
    v.log({ type: 'vault.settings', data: { keys: ['name'] } });
    await w.clock.advance(11 * SECOND);
    expect(events()).toMatchObject([
      { type: 'vault.settings', by: ann.permissionId, data: { keys: ['name'] } },
    ]);
    v.log({ type: 'vault.export' });
    await w.clock.advance(0);
    const next = await w.app(ann, { name: app.cache.name });
    await openVault(next, { ...v, name: 'Home' });
    await w.clock.advance(0);
    expect(events().map(({ type }) => type)).toEqual(['vault.settings', 'vault.export']);
  });

  it('reports what two devices finish as one event, when it is given an ID', async () => {
    const other = await w.open(ann, { ...v, name: 'Home' });
    for (const on of [v, other]) on.log({ id: 'same', type: 'test.done' });
    await w.clock.advance(11 * SECOND);
    expect(events()).toMatchObject([{ id: 'same', type: 'test.done' }]);
  });

  it('keeps events of one instant in the order they happened', async () => {
    const types = Array.from({ length: 8 }, (_, i) => `test.${i}`);
    for (const type of types) v.log({ type });
    await w.clock.advance(11 * SECOND);
    expect(events().map(({ type }) => type)).toEqual(types);
  });

  it('stores an event only after the one before it, also when that one is slow or fails', async () => {
    const { cache } = v.app;
    const apply = cache.apply.bind(cache);
    vi.spyOn(cache, 'apply').mockImplementation(async (id, change) => {
      const type = change.events?.[0]?.type;
      if (type === 'test.slow') await settle(5);
      if (type === 'test.failing') throw new Error('disk full');
      await apply(id, change);
    });
    for (const type of ['test.slow', 'test.failing', 'test.last']) v.log({ type });
    await w.clock.advance(0);
    const stored = await cache.events(v.id);
    expect(stored.map(({ type }) => type)).toEqual(['test.slow', 'test.last']);
  });

  it('completing it again asks Drive nothing', async () => {
    await w.clock.advance(2 * MINUTE);
    w.google.requests.length = 0;
    await completeVault(v);
    expect(w.google.requests).toEqual([]);
  });
});

it('behind the schema fence nothing can be edited', async () => {
  const app = await w.app(ann);
  const v = await openVault(app, await createVault(app, { name: 'Home' }));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  upcast({ schema: 2 });
  expect(fence.value).toBe(true);
  expect(v.editable.value).toBe(false);
});
