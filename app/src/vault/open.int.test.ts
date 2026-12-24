import type { FakeUser } from '@deedbox/fake-google';
import { registry } from '@deedbox/registry';
import type { Category } from '@deedbox/registry';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { App } from '../app.ts';
import { fence, upcast } from '../sync/migrate.ts';
import { completeVault, householdFolder } from './bootstrap.ts';
import type { AccessDoc, ActivityEvent, Member, VaultDoc } from './formats.ts';
import { createVault, findVaults, openVault } from './open.ts';
import type { OpenVault, VaultRef } from './open.ts';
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
function expectWhole(at = w): void {
  expect(layout(at)).toEqual(LAYOUT);
  const ids = Object.values(folderIds(at));
  expect(ids).toHaveLength(registry.categories.length + 6);
  expect(ids.filter((id) => !at.google.files.has(id ?? ''))).toEqual([]);
}

async function share(app: App, id: string, role: 'reader' | 'writer', user = bob) {
  const permission = { type: 'user', role, emailAddress: user.email, notify: false } as const;
  await app.drive.permissions.create(id, permission);
  const inside = [...w.google.files.values()].filter((file) => isWithin(file.id, id));
  w.google.grant(
    user,
    inside.map((file) => file.id),
  );
}

function isWithin(id: string, top: string): boolean {
  if (id === top) return true;
  const parent = w.google.files.get(id)?.parents[0];
  return parent !== undefined && isWithin(parent, top);
}

async function onlyVault(app: App): Promise<VaultRef> {
  const [ref, ...others] = await findVaults(app);
  if (!ref || others.length > 0) throw new Error('expected one household');
  return ref;
}

describe('createVault', () => {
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
    const boss = w.person('boss', { workspace: true, canCreateDrives: true });
    const all = w.google.fetchFor(boss, ['drive']);
    const api = 'https://www.googleapis.com/drive/v3';
    const headers = { 'content-type': 'application/json' };
    const post = async (path: string, body: object) => {
      const init = { method: 'POST', headers, body: JSON.stringify(body) };
      return (await (await all(`${api}/${path}`, init)).json()) as { id: string };
    };
    const drive = await post('drives?requestId=1', { name: 'Rivers' });
    const member = { type: 'user', role: 'fileOrganizer', emailAddress: bob.email };
    await post(`files/${drive.id}/permissions?supportsAllDrives=true`, member);
    const mimeType = 'application/vnd.google-apps.folder';
    const folder = { name: 'Papers', mimeType, parents: [drive.id] };
    const { id: parentId } = await post('files?supportsAllDrives=true', folder);
    w.google.grant(boss, [parentId]);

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
  const isDrive = (r: Request) => r.url.includes('/drive/v3/') && !r.url.includes('/about');

  /** Creates a household on a connection that dies at the nth request, before or after it counts. */
  async function interrupt(at: World, n: number, answered: boolean) {
    let count = 0;
    let dead = false;
    const die = (r: Request) => {
      if (dead || (isDrive(r) && (count += 1) === n)) {
        dead = true;
        throw new TypeError('fetch failed');
      }
    };
    const user = at.person('ann');
    const name = `interrupted-${n}-${answered}-${Math.random()}`;
    const app = await at.app(user, {
      name,
      before: (r) => (answered ? dead && die(r) : die(r)) as undefined,
      after: (r) => (answered ? die(r) : undefined),
    });
    const created = await createVault(app, { name: 'Home' }).then(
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
    expectWhole(at);
    await v.feed.rebuild();
    expect(v.model.vault.value?.folders['taxes']?.v).toBe(at.file('Home/Taxes')?.id);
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
    await share(app, ref.id, 'writer');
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
    await share(app, ref.id, 'writer');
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
    await share(app, id, 'writer');
    await share(app, category, 'reader');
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

  it('opens from the cache without a sign-in', async () => {
    await w.clock.advance(2 * MINUTE);
    const next = await w.app(ann, { name: app.cache.name, stayExpired: true });
    const offline = await openVault(next, { ...v, name: 'Home' });
    expect(offline.role).toBe('owner');
    expect(offline.model.vault.value?.name.v).toBe('Home');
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
