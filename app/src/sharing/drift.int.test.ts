import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import { sharedDrive } from '../../test/sharedDrive.ts';
import type { SharedDrive } from '../../test/sharedDrive.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { ManifestDoc, ScopeItem } from '../vault/formats.ts';
import { createVault } from '../vault/open.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { createPage } from '../vault/ops/pages.ts';
import { accept, acceptedAs, checkDrift, endExpired, endOutside } from './drift.ts';
import { driftOf } from './drift/state.ts';
import type { Finding } from './drift/state.ts';
import { createLink } from './links.ts';
import { changeMember, invite, removeMember } from './members.ts';
import type { NewInvitation } from './members.ts';
import { putMember, rosterOf } from './roster.ts';

const MINUTE = 60_000;
const HOME = 'Moss household';
const PAGES = [
  { type: 'legal.will', title: 'Will', id: 'will', files: [{ name: 'will.pdf' }] },
  { type: 'legal.trust', title: 'Trust', id: 'trust' },
];
const WILL: ScopeItem = { kind: 'page', id: 'will', access: 'view' };
const partial = { role: 'partial' as const, scope: [WILL] };

let w: World;
let ann: FakeUser;
let bob: FakeUser;
beforeEach(() => {
  vi.stubGlobal('document', { baseURI: 'https://deedbox.test/' });
  w = world();
  ann = w.person('ann', { name: 'Ann Moss' });
  bob = w.person('bob', { name: 'Bob Reed' });
});
afterEach(() => void vi.unstubAllGlobals());

const to = (person: FakeUser, i: Partial<NewInvitation> = {}): NewInvitation => ({
  email: person.email,
  role: 'full',
  scope: [],
  expiresAt: null,
  pageId: null,
  ...i,
});

/** What somebody does in Google Drive itself, without Deedbox. */
async function inDrive(person: FakeUser, method: string, path: string, body?: object) {
  const url = `https://www.googleapis.com/drive/v3/files/${path}${path.includes('?') ? '&' : '?'}supportsAllDrives=true`;
  const init = {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
  };
  const answer = await w.google.fetchFor(person, ['drive'])(url, init);
  if (!answer.ok) throw new Error(await answer.text());
  return answer;
}
const shareInDrive = (by: FakeUser, id: string, body: object) =>
  inDrive(by, 'POST', `${id}/permissions`, body);
const reaches = async (person: FakeUser, id: string) => {
  const url = `https://www.googleapis.com/drive/v3/files/${id}?supportsAllDrives=true`;
  return (await w.google.fetchFor(person, ['drive'])(url)).ok;
};

const folderOf = (v: OpenVault, pageId: string) => v.model.pages.peek().get(pageId)?.folderId ?? '';
/** What the job does after a change on Drive. */
async function check(v: OpenVault): Promise<Finding[]> {
  await v.feed.rebuild();
  await checkDrift(v);
  return driftOf(v).peek();
}
const one = async (v: OpenVault): Promise<Finding> => {
  const [finding, ...others] = await check(v);
  if (!finding || others.length > 0) throw new Error('expected one finding');
  return finding;
};
const outside = (finding: Finding) => {
  if (finding.kind !== 'outside') throw new Error(`expected another kind than ${finding.kind}`);
  return finding;
};
const lists = () =>
  w.google.requests.filter(({ method, url }) => method === 'GET' && url.includes('/permissions'));

describe('in My Drive', () => {
  let ref: VaultRef;
  let v: OpenVault;
  beforeEach(async () => {
    ref = await seedVault(w.google, ann, { name: HOME, pages: PAGES });
    v = await w.open(ann, ref);
  });

  it('asks Google for nothing while everybody has what they were given', async () => {
    await invite(v, to(bob));
    await invite(v, to(w.person('cpa'), partial));
    const before = lists().length;
    expect(await check(v)).toEqual([]);
    expect(lists()).toHaveLength(before);
  });

  it('finds who was let in by hand, and ends that', async () => {
    const id = folderOf(v, 'will');
    await shareInDrive(ann, id, { type: 'user', role: 'reader', emailAddress: bob.email });
    const finding = outside(await one(v));
    expect(finding).toMatchObject({
      itemId: id,
      who: { displayName: 'Bob Reed', emailAddress: bob.email, role: 'reader' },
    });
    // It is not asked again as long as nothing changes.
    const before = lists().length;
    await check(v);
    expect(lists()).toHaveLength(before);

    await endOutside(v, finding);
    expect(driftOf(v).peek()).toEqual([]);
    expect(await reaches(bob, id)).toBe(false);
  });

  it('puts somebody on the roster with what they have, or with more of it', async () => {
    await shareInDrive(ann, folderOf(v, 'will'), {
      type: 'user',
      role: 'reader',
      emailAddress: bob.email,
    });
    await accept(v, await one(v));
    expect(rosterOf(v)[bob.permissionId]).toMatchObject({
      name: 'Bob Reed',
      email: bob.email,
      ...partial,
    });
    const list = w.json<ManifestDoc>(`${HOME}/_system/access/${bob.permissionId}.json`);
    expect(Object.keys(list.items)).toContain(folderOf(v, 'will'));
    expect(await check(v)).toEqual([]);

    await shareInDrive(ann, folderOf(v, 'trust'), {
      type: 'user',
      role: 'writer',
      emailAddress: bob.email,
    });
    await accept(v, await one(v));
    const trust = { kind: 'page', id: 'trust', access: 'edit' };
    expect(rosterOf(v)[bob.permissionId]?.scope).toEqual([WILL, trust]);
    expect(await check(v)).toEqual([]);

    const cleo = w.person('cleo');
    await shareInDrive(ann, ref.id, { type: 'user', role: 'writer', emailAddress: cleo.email });
    await accept(v, await one(v));
    expect(rosterOf(v)[cleo.permissionId]).toMatchObject({ role: 'full' });
    expect(await check(v)).toEqual([]);
    await removeMember(v, cleo.permissionId);
    expect(await reaches(cleo, ref.id)).toBe(false);
  });

  it('goes on with a designee whom somebody let in by hand', async () => {
    const legacy = { waitMonths: 6, confirmedAt: null, kitPrintedAt: null };
    const named = { name: 'Bobby', email: 'Bob@example.com', role: 'legacy' as const, legacy };
    await putMember(v, 'legacy:1', { ...named, pageId: 'trust' });
    expect(await check(v)).toEqual([]);
    await shareInDrive(ann, ref.id, { type: 'user', role: 'writer', emailAddress: bob.email });
    await accept(v, await one(v));
    expect(Object.keys(rosterOf(v)).toSorted()).toEqual(
      [ann.permissionId, bob.permissionId].toSorted(),
    );
    expect(rosterOf(v)[bob.permissionId]).toMatchObject({ role: 'full', legacy, pageId: 'trust' });
    expect(await check(v)).toEqual([]);
  });

  it('does not take share links for access that nobody knows of', async () => {
    const fileId = [...v.model.files.peek().keys()][0] ?? '';
    const link = { fileId, lasts: 'day', locked: false, message: () => '' } as const;
    await createLink(v, { ...link, recipient: null });
    await createLink(v, { ...link, recipient: bob.email });
    expect(await check(v)).toEqual([]);
  });

  it('accepts a link for anybody without making it a person', async () => {
    const id = folderOf(v, 'will');
    await shareInDrive(ann, id, { type: 'anyone', role: 'reader' });
    const finding = outside(await one(v));
    expect(finding.who).toMatchObject({ type: 'anyone' });
    expect(acceptedAs(v, finding)).toBeNull();
    await accept(v, finding);
    expect(driftOf(v).peek()).toEqual([]);
    expect(Object.keys(rosterOf(v))).toEqual([ann.permissionId]);
    await endOutside(v, finding);
    expect(await reaches(bob, id)).toBe(false);
  });

  it('finds a folder with limited access, until somebody accepts it', async () => {
    const id = folderOf(v, 'will');
    await inDrive(ann, 'PATCH', id, { inheritedPermissionsDisabled: true });
    const finding = await one(v);
    expect(finding).toMatchObject({ kind: 'limited', itemId: id });
    await accept(v, finding);
    expect(await check(v)).toEqual([]);
  });

  it('finds somebody whose access was taken away by hand, and gives it back', async () => {
    await invite(v, to(bob));
    await inDrive(ann, 'DELETE', `${ref.id}/permissions/${bob.permissionId}`);
    expect(await one(v)).toMatchObject({ kind: 'missing', memberId: bob.permissionId });
    await changeMember(v, bob.permissionId, { role: 'full', scope: [], expiresAt: null });
    expect(await reaches(bob, ref.id)).toBe(true);
    expect(await check(v)).toEqual([]);
  });

  it('makes what a member still lacks', async () => {
    const permission = { type: 'user', role: 'writer', emailAddress: bob.email };
    await shareInDrive(ann, ref.id, permission);
    await putMember(v, bob.permissionId, { email: bob.email, name: 'Bob', role: 'full' });
    expect(await check(v)).toEqual([]);
    const { manifestId } = rosterOf(v)[bob.permissionId] ?? {};
    expect(w.google.files.get(manifestId ?? '')?.name).toBe(`${bob.permissionId}.json`);
    expect(w.tree(`${HOME}/_system/activity`)).toHaveLength(3);
  });

  it('trashes the lists that another member could only empty', async () => {
    await invite(v, to(bob));
    const cleo = w.person('cleo');
    await invite(v, to(cleo, partial));
    const { manifestId } = rosterOf(v)[cleo.permissionId] ?? {};
    const everything = [...w.google.files.values()].filter(({ space }) => space === 'drive');
    w.google.grant(
      bob,
      everything.map(({ id }) => id),
    );
    const theirs = await w.open(bob, { ...ref, role: 'full' });
    await removeMember(theirs, cleo.permissionId);
    expect(w.google.files.get(manifestId ?? '')?.trashed).toBe(false);
    await check(v);
    expect(w.google.files.get(manifestId ?? '')?.trashed).toBe(true);
  });

  it('ends the access of those whose time is up, unless they were given more', async () => {
    const cleo = w.person('cleo');
    const at = (minutes: number) => new Date(w.clock.now() + minutes * MINUTE).toISOString();
    const [soon, later] = [at(1), at(5)];
    await invite(v, to(bob, { expiresAt: soon }));
    await invite(v, to(cleo, { ...partial, expiresAt: soon }));
    await endExpired(v);
    expect(await reaches(bob, ref.id)).toBe(true);

    const other = await w.open(ann, ref);
    await changeMember(other, cleo.permissionId, { ...partial, expiresAt: later });
    await w.clock.advance(2 * MINUTE);
    await endExpired(v);
    expect(await reaches(bob, ref.id)).toBe(false);
    expect(await reaches(cleo, folderOf(v, 'will'))).toBe(true);
    expect(Object.keys(rosterOf(v)).toSorted()).toEqual(
      [ann.permissionId, cleo.permissionId].toSorted(),
    );
  });
});

describe('when Google or another device does not go along', () => {
  let ref: VaultRef;
  let v: OpenVault;
  const soon = () => new Date(w.clock.now() + MINUTE).toISOString();
  const isRemovalOf = (person: FakeUser) => (r: Request) =>
    r.method === 'DELETE' && r.url.includes(`/permissions/${person.permissionId}`);
  beforeEach(async () => {
    ref = await seedVault(w.google, ann, { name: HOME, pages: PAGES });
    v = await w.open(ann, ref);
  });

  it('leaves somebody who was given more time since this device last looked', async () => {
    await invite(v, to(bob, { expiresAt: soon() }));
    await v.docs.flush();
    const behind = await w.open(ann, ref);
    await changeMember(v, bob.permissionId, { role: 'full', scope: [], expiresAt: null });
    await v.docs.flush();
    await w.clock.advance(2 * MINUTE);
    expect(rosterOf(behind)[bob.permissionId]?.expiresAt).not.toBeNull();
    await endExpired(behind);
    expect(await reaches(bob, ref.id)).toBe(true);
    expect(rosterOf(behind)).toHaveProperty(bob.permissionId);
  });

  it('reports what failed, after it has ended the access of the others', async () => {
    const cleo = w.person('cleo');
    const expiresAt = soon();
    await invite(v, to(bob, { expiresAt }));
    await invite(v, to(cleo, { expiresAt }));
    await w.clock.advance(2 * MINUTE);
    w.google.fail(isRemovalOf(bob), new Response('{}', { status: 500 }), 30);
    const work = endExpired(v).catch((error: unknown) => error);
    await w.clock.advance(10 * MINUTE);
    expect(await work).toMatchObject({ status: 500 });
    expect(await reaches(bob, ref.id)).toBe(true);
    expect(await reaches(cleo, ref.id)).toBe(false);
    expect(Object.keys(rosterOf(v))).toEqual([ann.permissionId, bob.permissionId]);
  });

  it('does not take what it cannot reach for something that has ended', async () => {
    await invite(v, to(bob));
    await w.pickAll(bob);
    const theirs = await w.open(bob, { ...ref, role: 'full' });
    const { folderId } = v.model.pages.peek().get('will') ?? {};
    await invite(v, to(w.person('cleo'), partial));
    const id = w.person('cleo').permissionId;
    await v.docs.flush();
    // Bob's app has heard of a document that Google does not let it see.
    const lost = 'lost-document';
    const [list] = theirs.model.items('manifest');
    await theirs.docs.edit({ fileId: list?.id ?? '' }, (e) =>
      e.set(['items', lost], { kind: 'file', pageId: 'will' }),
    );
    const grants = [{ itemId: lost, permissionId: id }];
    await theirs.feed.poll();
    await putMember(theirs, id, {
      grants: [...grants, { itemId: folderId ?? '', permissionId: id }],
    });
    await expect(removeMember(theirs, id)).rejects.toMatchObject({ status: 404 });
    expect(rosterOf(theirs)).toHaveProperty(id);
  });

  it('says that an access from a folder around the household has not ended', async () => {
    const { drive } = v.app;
    const { id: outer } = await drive.createFolder({ name: 'Papers', parents: ['root'] });
    await shareInDrive(ann, outer, { type: 'user', role: 'reader', emailAddress: bob.email });
    await drive.update(ref.id, { addParents: [outer], removeParents: ['root'] });
    const finding = outside(await one(v));
    await expect(endOutside(v, finding)).rejects.toMatchObject({ kind: 'no-access' });
    expect(driftOf(v).peek()).toEqual([finding]);
  });

  it('makes files for a member only on a device of the owner', async () => {
    await invite(v, to(bob));
    await w.pickAll(bob);
    const theirs = await w.open(bob, { ...ref, role: 'full' });
    const cleo = w.person('cleo');
    await shareInDrive(ann, ref.id, { type: 'user', role: 'writer', emailAddress: cleo.email });
    const { email } = cleo;
    await putMember(theirs, cleo.permissionId, { role: 'full', email, name: 'Cleo' });
    await theirs.docs.flush();
    // Opening a household saves the preferences in its own time.
    const made = () =>
      [...w.google.files.values()].filter(({ name }) => name !== 'prefs.json').length;
    const before = made();
    await checkDrift(theirs);
    await theirs.docs.flush();
    expect(made()).toBe(before);
    await v.feed.poll();
    await checkDrift(v);
    await v.docs.flush();
    expect(made()).toBeGreaterThan(before);
  });
});

describe('in a shared drive', () => {
  let boss: FakeUser;
  let drive: SharedDrive;
  let v: OpenVault;
  beforeEach(async () => {
    boss = w.person('boss', { name: 'Bea Rivers', canCreateDrives: true });
    drive = await sharedDrive(w.google, boss);
    const app = await w.app(boss);
    v = await w.open(boss, await createVault(app, { name: HOME, parentId: drive.folderId }));
    await createPage(v, { type: 'legal.will', title: 'Will', id: 'will' });
    await v.docs.flush();
  });

  it('finds who was added to the drive, and leaves it to Google Drive to end that', async () => {
    expect(await check(v)).toEqual([]);
    await drive.add(bob.email);
    const finding = outside(await one(v));
    expect(finding).toMatchObject({ itemId: v.id, who: { emailAddress: bob.email } });
    // Google does not let Deedbox change who is in the drive before it was picked.
    await expect(endOutside(v, finding)).rejects.toMatchObject({ name: 'GoogleError' });
    expect(driftOf(v).peek()).toHaveLength(1);

    w.google.grant(boss, [drive.id]);
    await endOutside(v, finding);
    expect(driftOf(v).peek()).toEqual([]);
    expect(await reaches(bob, v.id)).toBe(false);
  });

  it('lets somebody in who was refused before, once they are in the drive', async () => {
    const { joinUrl } = await invite(v, to(bob));
    expect(await check(v)).toEqual([]);
    await drive.add(bob.email);
    expect(await check(v)).toEqual([]);
    const member = rosterOf(v)[bob.permissionId];
    expect(member).toMatchObject({ role: 'full', name: 'Bob Reed' });
    expect(Object.keys(rosterOf(v))).toHaveLength(2);
    expect(joinUrl).toContain(member?.manifestId);
    expect(w.google.files.get(member?.manifestId ?? '')?.name).toBe(`${bob.permissionId}.json`);
  });

  it('keeps the name that a designee was given', async () => {
    const legacy = { waitMonths: null, confirmedAt: null, kitPrintedAt: null };
    await putMember(v, 'legacy:1', { name: 'Bobby', email: bob.email, role: 'legacy', legacy });
    await invite(v, to(bob));
    await drive.add(bob.email);
    expect(await check(v)).toEqual([]);
    expect(rosterOf(v)[bob.permissionId]).toMatchObject({ role: 'full', name: 'Bobby', legacy });
  });

  it('finds a folder in it that was shared with somebody else', async () => {
    const id = folderOf(v, 'will');
    await shareInDrive(boss, id, { type: 'user', role: 'reader', emailAddress: bob.email });
    const finding = outside(await one(v));
    expect(finding).toMatchObject({ itemId: id });
    await endOutside(v, finding);
    expect(await reaches(bob, id)).toBe(false);
  });
});
