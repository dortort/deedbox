import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it } from 'vitest';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import type { App } from '../../app.ts';
import { createVault, openVault } from '../open.ts';
import type { OpenVault, VaultRef } from '../open.ts';
import { connect, connectionsOf, disconnect } from './connections.ts';
import { repairConnections } from './connectionsRepair.ts';
import { createFolder, uploadTo } from './files.ts';
import { createPage } from './pages.ts';

let w: World;
let ann: FakeUser;
let bob: FakeUser;
let app: App;
let ref: VaultRef;
let v: OpenVault;
const { signal } = new AbortController();

beforeEach(async () => {
  w = world();
  ann = w.person('ann');
  bob = w.person('bob');
  app = await w.app(ann);
  ref = await createVault(app, { name: 'Home' });
  v = await openVault(app, ref);
});

const DAY = 86_400_000;
const saved = () => w.clock.advance(120_000);
/** Until no upload can be under way any more that began before. */
const later = async () => {
  await w.clock.advance(9 * DAY);
  await app.auth.renew();
};
const repair = (at = v) => repairConnections(at, signal);
const writes = () => w.google.requests.filter(({ method }) => method !== 'GET');

describe('connections', () => {
  let bee: string;
  let rex: string;
  let other: OpenVault;
  const side = (from: string, to: string) => {
    const register = v.model.pages.value.get(from)?.doc.connections[to];
    return register?.del ? null : register?.v;
  };
  beforeEach(async () => {
    bee = await createPage(v, { type: 'family.person', title: 'Bee' });
    rex = await createPage(v, { type: 'family.pet', title: 'Rex' });
    await saved();
    // Bob can edit Bee and only read Rex.
    await w.share(app, ref.id, 'reader', bob);
    await w.share(app, v.model.pages.value.get(bee)?.folderId ?? '', 'writer', bob);
    other = await openVault(await w.app(bob), { ...ref, role: 'partial' });
  });

  it('completes the side that somebody else could not write', async () => {
    await connect(other, bee, rex, { label: 'Owner' });
    await saved();
    await repair();
    expect(side(rex, bee)).toEqual({ auto: false, label: 'Owner' });
    await saved();
    const events = await app.cache.events(v.id);
    expect(events.filter(({ type }) => type.startsWith('connection.'))).toEqual([]);
  });

  it('completes a removal instead of undoing it', async () => {
    await connect(v, bee, rex);
    await saved();
    await other.feed.poll();
    await disconnect(other, bee, rex);
    await saved();
    await repair();
    expect([side(bee, rex), side(rex, bee)]).toEqual([null, null]);
  });

  it('writes nothing when both sides agree', async () => {
    await connect(v, bee, rex);
    await saved();
    await repair();
    await saved();
    w.google.requests.length = 0;
    await repair();
    await saved();
    expect(writes()).toEqual([]);
  });

  it('leaves a removal standing that a device offline has made before the repair', async () => {
    await connect(other, bee, rex);
    await saved();
    let isOffline = false;
    const phone = await w.open(ann, ref, {
      before() {
        if (isOffline) throw new TypeError('fetch failed');
      },
    });
    isOffline = true;
    await disconnect(phone, bee, rex);
    await saved();
    await repair();
    await saved();
    expect(side(rex, bee)).toEqual({ auto: false });
    isOffline = false;
    await phone.feed.poll();
    await saved();
    await v.feed.poll();
    for (const at of [v, phone]) {
      expect(connectionsOf(at.model.pages.value, bee).get(rex)).toBeNull();
    }
  });

  it('looks at Drive first, so that an old copy does not count as news', async () => {
    await connect(other, bee, rex);
    await saved();
    const old = await openVault(await w.app(ann), ref);
    await v.feed.poll();
    await connect(v, bee, rex, { label: 'Owner' });
    await saved();
    await repair(old);
    await saved();
    await v.feed.poll();
    expect([side(bee, rex), side(rex, bee)]).toEqual([
      { auto: false, label: 'Owner' },
      { auto: false, label: 'Owner' },
    ]);
  });

  it('leaves pages alone that cannot be edited, and connections to nowhere', async () => {
    await connect(other, bee, rex);
    await saved();
    w.google.requests.length = 0;
    await repair(other);
    await saved();
    expect(writes()).toEqual([]);
  });
});

describe('folders that exist twice', () => {
  let home: string;
  const slot = 'policy';
  const upload = (folderId: string, name: string, at = v) =>
    uploadTo(at, { to: 'page', pageId: home, folderId }, new File([name], name), {
      source: 'upload',
    });
  const twins = async () => {
    const first = await createFolder(v, home, 'Policy Document', { slot });
    await w.clock.advance(1000);
    const second = await createFolder(v, home, 'Policy Document', { slot });
    return [first, second] as const;
  };
  const inside = () => w.tree('Home/Insurance/House').map((path) => path.slice(21));
  beforeEach(async () => {
    home = await createPage(v, { type: 'insurance.home', title: 'House' });
    await saved();
  });

  it('become one, with everything that was in either', async () => {
    const [first, second] = await twins();
    const a = await upload(first, 'a.pdf');
    const b = await upload(second, 'b.pdf');
    await saved();
    await repair();
    expect(v.model.files.value.get(b)?.folderId).toBe(first);
    await later();
    await repair();
    await saved();
    expect(inside()).toEqual([
      '',
      'Policy Document',
      'Policy Document/a.pdf',
      'Policy Document/b.pdf',
      'page.json',
    ]);
    const { files, folders, pages } = v.model;
    expect([a, b].map((id) => files.value.get(id)?.folderId)).toEqual([first, first]);
    expect(folders.value.has(second)).toBe(false);
    expect(pages.value.get(home)?.doc.files[b]?.v?.source).toBe('upload');
    w.google.requests.length = 0;
    await repair();
    await saved();
    expect(writes()).toEqual([]);
  });

  it('stay when something in one of them cannot be moved', async () => {
    const [, second] = await twins();
    // Not Deedbox's own, so the model does not hold it.
    const drive = app.drive;
    await drive.createText({ name: 'mine.txt', parents: [second], mimeType: 'text/plain' }, 'x');
    await later();
    await repair();
    await saved();
    expect(inside()).toContain('Policy Document/mine.txt');
    expect(v.model.folders.value.has(second)).toBe(true);
  });

  it('stay while an upload into one of them can be under way', async () => {
    const [first, second] = await twins();
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const slow = await w.open(ann, ref, {
      before: (r) => (r.method === 'PUT' ? held : undefined),
    });
    const sending = upload(second, 'late.pdf', slow);
    await saved();
    await repair();
    release();
    const id = await sending;
    expect(w.google.files.get(id)?.trashed).toBe(false);
    await v.feed.poll();
    await repair();
    expect(v.model.files.value.get(id)?.folderId).toBe(first);
  });

  it('stay for somebody who can only read them', async () => {
    await twins();
    await saved();
    await w.share(app, ref.id, 'reader', bob);
    const reader = await openVault(await w.app(bob), { ...ref, role: 'partial' });
    w.google.requests.length = 0;
    await repair(reader);
    expect(writes()).toEqual([]);
  });

  it('are not touched when Google cannot be reached', async () => {
    const [, second] = await twins();
    await later();
    w.google.fail((r) => r.url.includes('/changes'), 'network', 9);
    await repair();
    expect(v.model.folders.value.has(second)).toBe(true);
  });
});
