import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import { sharedDrive } from '../../test/sharedDrive.ts';
import type { SharedDrive } from '../../test/sharedDrive.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { AccessDoc, ActivityEvent, ManifestDoc, ScopeItem } from '../vault/formats.ts';
import { createVault, openVault } from '../vault/open.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { uploadTo } from '../vault/ops/files.ts';
import { createPage } from '../vault/ops/pages.ts';
import { checkDrift, endExpired } from './drift.ts';
import { createLink, expireLinks, linksOf } from './links.ts';
import { listed, missingGrants, missingOf, reconcileManifests } from './manifests.ts';
import { isFromAround } from './members/access.ts';
import { changeMember, invite, removeMember } from './members.ts';
import type { NewInvitation } from './members.ts';
import { putMember, rosterOf } from './roster.ts';

const MINUTE = 60_000;
const HOME = 'Moss household';
const PAGES = [
  { type: 'taxes.year', title: '2026', id: 'y26', files: [{ name: 'w2.pdf' }] },
  { type: 'legal.will', title: 'Will', id: 'will', files: [{ name: 'will.pdf' }] },
];
const scope = (kind: ScopeItem['kind'], id: string, access: ScopeItem['access'] = 'view') => ({
  kind,
  id,
  access,
});
const to = (person: FakeUser, i: Partial<NewInvitation> = {}): NewInvitation => ({
  email: person.email,
  role: 'full',
  scope: [],
  expiresAt: null,
  pageId: null,
  ...i,
});
const partial = (...parts: ScopeItem[]) => ({ role: 'partial' as const, scope: parts });
const until = (parts: ReturnType<typeof partial>, expiresAt: string | null = null) => ({
  ...parts,
  expiresAt,
});

let w: World;
let ann: FakeUser;
let bob: FakeUser;
beforeEach(() => {
  vi.stubGlobal('document', { baseURI: 'https://deedbox.test/app/' });
  w = world();
  ann = w.person('ann', { name: 'Ann Moss' });
  bob = w.person('bob', { name: 'Bob Reed' });
});
afterEach(() => void vi.unstubAllGlobals());

const idOf = (name: string) =>
  [...w.google.files.values()].find((file) => file.name === name && !file.trashed)?.id ?? name;

/** What Google itself lets a person do with an item, whatever Deedbox believes. */
async function rights(person: FakeUser, name: string): Promise<'none' | 'view' | 'edit'> {
  const url = `https://www.googleapis.com/drive/v3/files/${idOf(name)}?supportsAllDrives=true&fields=capabilities`;
  const answer = await w.google.fetchFor(person, ['drive'])(url);
  if (answer.status === 404) return 'none';
  const { capabilities } = (await answer.json()) as { capabilities: { canEdit: boolean } };
  return capabilities.canEdit ? 'edit' : 'view';
}
const rightsOf = async (person: FakeUser) => ({
  home: await rights(person, 'vault.json'),
  tax: await rights(person, 'w2.pdf'),
  will: await rights(person, 'will.pdf'),
});
const NONE = { home: 'none', tax: 'none', will: 'none' };

const saved = (path = HOME) => {
  const doc = w.json<AccessDoc>(`${path}/_system/access.json`);
  return Object.fromEntries(Object.entries(doc.members).map(([id, { v }]) => [id, v]));
};
const manifest = (person: FakeUser) =>
  w.json<ManifestDoc>(`${HOME}/_system/access/${person.permissionId}.json`);
const listedNames = (person: FakeUser) =>
  listed(manifest(person)).map(([id]) => w.google.files.get(id)?.name);

describe('in My Drive', () => {
  let ref: VaultRef;
  let v: OpenVault;
  beforeEach(async () => {
    ref = await seedVault(w.google, ann, { name: HOME, pages: PAGES });
    v = await w.open(ann, ref);
  });
  const events = async () => {
    await w.clock.advance(MINUTE);
    const file = w.file(`${HOME}/_system/activity/${ann.permissionId}.jsonl`);
    const lines = new TextDecoder().decode(file?.content).split('\n').filter(Boolean);
    return lines
      .map((line) => JSON.parse(line) as ActivityEvent)
      .filter(({ type }) => type.startsWith('member.'))
      .map(({ type, data }) => [type, data?.['name'], data?.['role']]);
  };
  const directFor = async (person: FakeUser) => {
    const ids = [...w.google.files.values()]
      .filter(({ space, trashed }) => space === 'drive' && !trashed)
      .map(({ id }) => id)
      .filter((id) => v.model.item(id));
    const lists = await Promise.all(ids.map((id) => v.app.drive.permissions.list(id)));
    return lists.flat().filter(({ id, inherited }) => id === person.permissionId && !inherited);
  };

  it('invites somebody to all of it, with one email that leads to their list', async () => {
    expect(await rightsOf(bob)).toEqual(NONE);
    const { joinUrl, emailFailed } = await invite(v, to(bob));
    expect(emailFailed).toBe(false);
    expect(await rightsOf(bob)).toEqual({ home: 'edit', tax: 'edit', will: 'edit' });

    const member = saved()[bob.permissionId];
    expect(member).toMatchObject({
      role: 'full',
      name: 'Bob Reed',
      email: bob.email,
      expiresAt: null,
      enforcedBy: null,
      grants: [{ itemId: ref.id, permissionId: bob.permissionId }],
    });
    expect(w.google.files.get(member?.manifestId ?? '')?.name).toBe(`${bob.permissionId}.json`);
    expect(joinUrl).toBe(
      `https://deedbox.test/#/join/${member?.manifestId}?for=${encodeURIComponent(bob.email)}`,
    );
    expect(w.google.outbox).toHaveLength(1);
    expect(w.google.outbox[0]).toMatchObject({ to: bob.email, fileId: ref.id });
    expect(w.google.outbox[0]?.message).toContain(joinUrl);
    expect(w.google.outbox[0]?.message).toContain('Ann Moss');
    expect(w.tree(`${HOME}/_system/activity`)).toContain(
      `${HOME}/_system/activity/${bob.permissionId}.jsonl`,
    );
    expect(listedNames(bob)).toContain('will.pdf');
    expect(await events()).toEqual([['member.invite', 'Bob Reed', 'full']]);
  });

  it('narrows, widens and ends access, and each time Google agrees', async () => {
    const taxes = scope('category', 'taxes');
    await invite(v, to(bob, partial(taxes, scope('page', 'will', 'edit'))));
    const { permissionId: id } = bob;
    expect(await rightsOf(bob)).toEqual({ home: 'none', tax: 'view', will: 'edit' });
    expect(w.google.outbox).toHaveLength(1);
    expect(listedNames(bob)).toEqual(expect.arrayContaining(['w2.pdf', 'will.pdf']));
    expect(await rights(bob, `${id}.json`)).toBe('edit');

    await changeMember(v, id, until(partial(taxes)));
    expect(await rightsOf(bob)).toEqual({ home: 'none', tax: 'view', will: 'none' });
    expect(listedNames(bob)).toContain('w2.pdf');
    expect(listedNames(bob)).not.toContain('will.pdf');

    await changeMember(v, id, until(partial(scope('category', 'taxes', 'edit'))));
    expect(await rightsOf(bob)).toEqual({ home: 'none', tax: 'edit', will: 'none' });

    await changeMember(v, id, { role: 'full', scope: [], expiresAt: null });
    expect(await rightsOf(bob)).toEqual({ home: 'edit', tax: 'edit', will: 'edit' });
    expect(await directFor(bob)).toHaveLength(1);
    expect(w.tree(`${HOME}/_system/activity`)).toHaveLength(3);

    await changeMember(v, id, until(partial(scope('file', idOf('will.pdf')))));
    expect(await rightsOf(bob)).toEqual({ home: 'none', tax: 'none', will: 'view' });
    expect(await rights(bob, 'page.json')).toBe('none');

    expect(await removeMember(v, id)).toEqual({ stillOwns: [] });
    expect(await rightsOf(bob)).toEqual(NONE);
    expect(await directFor(bob)).toEqual([]);
    expect(Object.keys(rosterOf(v))).toEqual([ann.permissionId]);
    expect(w.tree(`${HOME}/_system/access`)).toHaveLength(1);
    // Only the invitation sends an email.
    expect(w.google.outbox).toHaveLength(1);
    expect((await events()).map(([type]) => type)).toEqual([
      'member.invite',
      ...Array(4).fill('member.change'),
      'member.remove',
    ]);
  });

  it('takes away what was shared by hand besides, when it narrows or removes', async () => {
    await invite(v, to(bob));
    await w.share(v.app, idOf('w2.pdf'), 'writer', bob);
    await changeMember(v, bob.permissionId, until(partial(scope('page', 'will'))));
    expect(await rightsOf(bob)).toEqual({ home: 'none', tax: 'none', will: 'view' });
    await w.share(v.app, idOf('w2.pdf'), 'reader', bob);
    await removeMember(v, bob.permissionId);
    expect(await rightsOf(bob)).toEqual(NONE);
  });

  it('ends a link that was made for somebody, together with their access', async () => {
    const link = (recipient: string) =>
      createLink(v, {
        fileId: idOf('w2.pdf'),
        recipient,
        lasts: 'month',
        locked: false,
        message: () => '',
      });
    const { id, link: made } = await link(bob.email);
    const other = await link(w.person('cleo').email);
    await invite(v, to(bob, partial(scope('page', 'will'))));
    expect(await rights(bob, made.copyFileId)).toBe('view');
    await removeMember(v, bob.permissionId);
    expect(await rightsOf(bob)).toEqual(NONE);
    expect(w.google.files.has(made.copyFileId)).toBe(false);
    const states = Object.fromEntries(linksOf(v).map(([key, { status }]) => [key, status]));
    expect(states).toEqual({ [id]: 'ended', [other.id]: 'active' });
  });

  it('leaves what somebody added, and names what still belongs to their account', async () => {
    await invite(v, to(bob));
    w.google.grant(
      bob,
      [...w.google.files.values()].filter(({ space }) => space === 'drive').map(({ id }) => id),
    );
    const theirs = await w.open(bob, { ...ref, role: 'full' });
    const file = new File(['x'], 'by-bob.pdf', { type: 'application/pdf' });
    const fileId = await uploadTo(theirs, { to: 'page', pageId: 'will' }, file, {
      source: 'upload',
    });
    await theirs.docs.flush();
    w.google.grant(ann, [fileId]);
    await v.feed.poll();
    expect(await removeMember(v, bob.permissionId)).toEqual({ stillOwns: [fileId] });
    expect(await rightsOf(bob)).toEqual(NONE);
    expect(await rights(bob, 'by-bob.pdf')).toBe('edit');
    expect(await rights(ann, 'by-bob.pdf')).toBe('edit');
  });

  const PARTS = {
    full: { role: 'full' as const, scope: [], expiresAt: null },
    partial: until(partial(scope('page', 'will', 'edit'))),
  };
  /** Bob on a device of his own, with what this person has not heard of yet. */
  async function bobAt(role: 'full' | 'partial', o: Partial<NewInvitation> = {}) {
    await invite(v, to(bob, { ...PARTS[role], ...o }));
    await w.pickAll(bob);
    return w.open(bob, { ...ref, role });
  }
  const upload = async (theirs: OpenVault) => {
    const file = new File(['x'], 'by-bob.pdf', { type: 'application/pdf' });
    const dest = { to: 'page', pageId: 'will' } as const;
    const id = await uploadTo(theirs, dest, file, { source: 'upload' });
    await reconcileManifests(theirs);
    await theirs.docs.flush();
    return id;
  };

  it.each([
    ['full', 'removed'],
    ['full', 'over'],
    ['partial', 'removed'],
    ['partial', 'over'],
  ] as const)('still leads to what they added and nobody has picked: %s, %s', async (role, how) => {
    const expiresAt = how === 'over' ? new Date(w.clock.now() + MINUTE).toISOString() : null;
    const theirs = await bobAt(role, { expiresAt });
    const fileId = await upload(theirs);
    await v.feed.poll();
    expect(missingOf(v, bob.permissionId)).toEqual([fileId]);
    await w.clock.advance(2 * MINUTE);
    if (how === 'over') await endExpired(v);
    else await removeMember(v, bob.permissionId);
    await v.docs.flush();
    expect(await rights(bob, 'will.pdf')).toBe('none');

    const later = await w.open(ann, ref);
    expect(missingGrants(later).peek()).toEqual([fileId]);
    // Neither of these forgets it.
    await reconcileManifests(later);
    await checkDrift(later);
    expect(missingGrants(await w.open(ann, ref)).peek()).toEqual([fileId]);

    w.google.grant(ann, [fileId]);
    await later.feed.ingest([fileId]);
    expect(later.model.files.peek().get(fileId)?.pageId).toBe('will');
    await checkDrift(later);
    expect(w.tree(`${HOME}/_system/access`)).toEqual([`${HOME}/_system/access`]);
    expect(missingGrants(await w.open(ann, ref)).peek()).toEqual([]);
  });

  describe.each(['removed', 'narrowed'])('the links of somebody who was %s', (how) => {
    const link = (by: OpenVault) =>
      createLink(by, {
        fileId: idOf('w2.pdf'),
        recipient: null,
        lasts: 'month',
        locked: false,
        message: () => '',
      });
    const end = () =>
      how === 'removed'
        ? removeMember(v, bob.permissionId)
        : changeMember(v, bob.permissionId, PARTS.partial);
    const eve = () => w.person('eve');

    it('end with their access', async () => {
      const { link: made } = await link(await bobAt('full'));
      w.google.grant(ann, [made.copyFileId]);
      await v.feed.poll();
      await end();
      expect(await w.canOpen(eve(), made.copyFileId)).toBe(false);
      // The copy belongs to his account, and his app does not come back for it.
      expect(linksOf(v)[0]?.[1].status).toBe('pendingDelete');
      await expireLinks(v, new AbortController().signal);
      expect(linksOf(v)[0]?.[1].status).toBe('ended');
    });

    it('stay on the list while nobody here can reach them, and end after that', async () => {
      const { link: made } = await link(await bobAt('full'));
      await v.feed.poll();
      await end();
      await v.docs.flush();
      expect(await w.canOpen(eve(), made.copyFileId)).toBe(true);
      const later = await w.open(ann, ref);
      expect(missingGrants(later).peek()).toContain(made.copyFileId);
      w.google.grant(ann, [made.copyFileId]);
      await later.feed.ingest([made.copyFileId]);
      await expireLinks(later, new AbortController().signal);
      expect(await w.canOpen(eve(), made.copyFileId)).toBe(false);
    });
  });

  it('sets, moves and drops the end, and says who enforces it', async () => {
    const start = w.clock.now();
    const at = (minutes: number) => new Date(start + minutes * MINUTE).toISOString();
    ann.workspace = true;
    await invite(v, to(bob, until(partial(scope('page', 'will')), at(10))));
    const id = bob.permissionId;
    const entry = () => rosterOf(v)[id];
    // The list can be written, which Google does end for a file.
    expect(entry()).toMatchObject({ expiresAt: at(10), enforcedBy: 'drive' });
    await changeMember(v, id, until(partial(scope('page', 'will')), at(20)));
    await w.clock.advance(11 * MINUTE);
    expect(await rightsOf(bob)).toMatchObject({ will: 'view' });
    await changeMember(v, id, until(partial(scope('page', 'will'))));
    expect(entry()).toMatchObject({ expiresAt: null, enforcedBy: null });
    await w.clock.advance(20 * MINUTE);
    expect(await rightsOf(bob)).toMatchObject({ will: 'view' });
    // Google ends no edit access to a folder.
    await changeMember(v, id, until(partial(scope('page', 'will', 'edit')), at(60)));
    expect(entry()).toMatchObject({ enforcedBy: 'app' });
  });

  it('ends no access later than now asked for, whoever was to end it before', async () => {
    const at = (days: number) => new Date(w.clock.now() + days * 86_400_000).toISOString();
    ann.workspace = true;
    const parts = partial(scope('page', 'will', 'edit'), scope('category', 'taxes'));
    await invite(v, to(bob, until(parts, at(10))));
    const id = bob.permissionId;
    // Google ends the one to view and the one to the list, and Deedbox the one to edit.
    expect(rosterOf(v)[id]?.enforcedBy).toBe('app');
    const ends = async () => {
      const items = [idOf('Taxes'), idOf('Will'), rosterOf(v)[id]?.manifestId ?? ''];
      const all = await Promise.all(items.map((item) => v.app.drive.permissions.list(item)));
      return all.map((list) => list.find((one) => one.id === id)?.expirationTime);
    };
    const first = at(10);
    expect(await ends()).toEqual([first, undefined, first]);
    // Longer than Google takes.
    await changeMember(v, id, until(parts, at(500)));
    expect(await ends()).toEqual([undefined, undefined, undefined]);
    await changeMember(v, id, until(parts, at(20)));
    expect(await ends()).toEqual([at(20), undefined, at(20)]);
    await changeMember(v, id, until(parts));
    expect(await ends()).toEqual([undefined, undefined, undefined]);
    expect(rosterOf(v)[id]).toMatchObject({ expiresAt: null, enforcedBy: null });
  });

  it('keeps somebody listed as they are who has access from a folder around it', async () => {
    const { drive } = v.app;
    const { id: outer } = await drive.createFolder({ name: 'Papers', parents: ['root'] });
    const { email: emailAddress, permissionId } = bob;
    const all = { type: 'user', role: 'writer', emailAddress, notify: false } as const;
    await drive.permissions.create(outer, all);
    await drive.update(ref.id, { addParents: [outer], removeParents: ['root'] });
    await invite(v, to(bob));
    const narrow = changeMember(v, permissionId, until(partial(scope('page', 'will'))));
    await expect(narrow).rejects.toSatisfy(isFromAround);
    expect(rosterOf(v)[permissionId]).toMatchObject({ role: 'full', scope: [] });
    await expect(removeMember(v, permissionId)).rejects.toSatisfy(isFromAround);
    expect(rosterOf(v)).toHaveProperty(permissionId);

    await drive.permissions.delete(outer, permissionId);
    await removeMember(v, permissionId);
    expect(rosterOf(v)).not.toHaveProperty(permissionId);
    expect(await rightsOf(bob)).toEqual(NONE);
  });

  it('gives somebody on the roster as a designee the key and access of an account', async () => {
    const legacy = { waitMonths: 6, confirmedAt: null, kitPrintedAt: null };
    const entry = { name: 'Bob', email: 'Bob@example.com', role: 'legacy' as const, legacy };
    await putMember(v, 'legacy:1', { ...entry, pageId: 'will' });
    await invite(v, to(bob));
    expect(Object.keys(rosterOf(v)).toSorted()).toEqual(
      [ann.permissionId, bob.permissionId].toSorted(),
    );
    expect(rosterOf(v)[bob.permissionId]).toMatchObject({ role: 'full', legacy, pageId: 'will' });
    // The kit is made out to them by the name that the owner chose.
    expect(rosterOf(v)[bob.permissionId]?.name).toBe('Bob');

    // They remain the designee when their access ends, and can be invited again.
    await removeMember(v, bob.permissionId);
    const [key = ''] = Object.keys(rosterOf(v)).filter((id) => id !== ann.permissionId);
    expect(key).toMatch(/^legacy:/);
    expect(rosterOf(v)[key]).toMatchObject({ role: 'legacy', legacy, grants: [] });
    expect(await rightsOf(bob)).toEqual(NONE);
    await invite(v, to(bob));
    expect(rosterOf(v)[bob.permissionId]).toMatchObject({ role: 'full', legacy });
    const { manifestId } = rosterOf(v)[bob.permissionId] ?? {};
    expect(w.google.files.get(manifestId ?? '')?.trashed).toBe(false);
  });

  it('keeps a designee once who has access under another address already', async () => {
    const legacy = { waitMonths: 6, confirmedAt: null, kitPrintedAt: null };
    await invite(v, to(bob, partial(scope('page', 'will'))));
    await putMember(v, bob.permissionId, { email: 'robert@example.com' });
    await putMember(v, 'legacy:1', { name: 'Bob', email: bob.email, role: 'legacy', legacy });
    await invite(v, to(bob, partial(scope('page', 'will'))));
    expect(Object.keys(rosterOf(v)).toSorted()).toEqual(
      [ann.permissionId, bob.permissionId].toSorted(),
    );
    expect(rosterOf(v)[bob.permissionId]).toMatchObject({ role: 'partial', legacy });
  });

  it('says when the email did not arrive, and undoes everything when Google refuses', async () => {
    const nobody = { ...bob, email: 'nobody@example.invalid' };
    expect(await invite(v, to(nobody))).toMatchObject({ emailFailed: true });
    expect(Object.values(rosterOf(v)).map(({ email }) => email)).toContain(nobody.email);

    const files = w.tree();
    const roster = saved();
    const stranger = { ...bob, email: 'no-account@example.com' };
    const parts = partial(scope('page', 'will'), scope('page', 'y26'));
    await expect(invite(v, to(stranger, parts))).rejects.toMatchObject({
      reason: 'invalidSharingRequest',
    });
    await expect(invite(v, to(stranger, partial(scope('page', 'will'))))).rejects.toMatchObject({
      reason: 'invalidSharingRequest',
    });
    await v.docs.flush();
    expect(Object.values(rosterOf(v)).map(({ email }) => email)).not.toContain(stranger.email);
    expect(Object.keys(saved()).filter((id) => saved()[id])).toEqual(Object.keys(roster));
    expect(w.tree()).toEqual(files);
    const [will] = v.model.items('page');
    expect(will?.permissionIds).toHaveLength(2);
  });

  it('leaves the owner and oneself alone, and needs something to share', async () => {
    await expect(removeMember(v, ann.permissionId)).rejects.toThrow(RangeError);
    await expect(changeMember(v, 'nobody', until(partial()))).rejects.toThrow(RangeError);
    await expect(invite(v, to(ann))).rejects.toThrow(RangeError);
    await expect(invite(v, to(bob, partial()))).rejects.toThrow(RangeError);
    expect(Object.keys(rosterOf(v))).toEqual([ann.permissionId]);
    expect(w.google.outbox).toEqual([]);
  });

  it('lets another full member invite and remove', async () => {
    const cleo = w.person('cleo');
    await invite(v, to(bob));
    w.google.grant(
      bob,
      [...w.google.files.values()].filter(({ space }) => space === 'drive').map(({ id }) => id),
    );
    const theirs = await w.open(bob, { ...ref, role: 'full' });
    await invite(theirs, to(cleo, partial(scope('category', 'taxes'))));
    expect(await rightsOf(cleo)).toEqual({ home: 'none', tax: 'view', will: 'none' });
    await removeMember(theirs, cleo.permissionId);
    expect(await rightsOf(cleo)).toEqual(NONE);
  });
});

/** At least as many requests to Drive as an invitation to one record makes. */
const STEPS = 20;

describe.each([true, false])('a connection that dies (after the answer: %s)', (answered) => {
  const parts = partial(scope('page', 'will'));
  const dieAt = async (n: number) => {
    const ref = await seedVault(w.google, ann, { name: HOME, pages: PAGES });
    const line = w.dying(n, answered);
    line.state.armed = false;
    const broken = await w.open(ann, ref, line);
    line.state.armed = true;
    await invite(broken, to(bob, parts)).catch(() => {});
    return { ref, isDead: line.state.dead };
  };

  it.each(Array.from({ length: STEPS }, (_, i) => i + 1))(
    'at request %i: inviting again finishes it',
    async (n) => {
      const { ref } = await dieAt(n);
      const again = await w.open(ann, ref);
      await invite(again, to(bob, parts));
      const list = w.google.files.get(rosterOf(again)[bob.permissionId]?.manifestId ?? '');
      expect(list?.name).toBe(`${bob.permissionId}.json`);
      const folder = again.model.pages.peek().get('will')?.folderId ?? '';
      for (const id of [list?.id ?? '', folder]) {
        expect(again.model.item(id)?.permissionIds).toContain(bob.permissionId);
      }
      expect(w.tree(`${HOME}/_system/access`)).toHaveLength(2);
    },
  );

  it('has been tried at every request', async () => {
    expect((await dieAt(STEPS + 1)).isDead).toBe(false);
  });
});

describe('in a shared drive', () => {
  let boss: FakeUser;
  let v: OpenVault;
  let driveId: string;
  let drive: SharedDrive;
  beforeEach(async () => {
    boss = w.person('boss', { name: 'Bea Rivers', canCreateDrives: true });
    drive = await sharedDrive(w.google, boss);
    driveId = drive.id;
    const app = await w.app(boss);
    const ref = await createVault(app, { name: HOME, parentId: drive.folderId });
    v = await openVault(app, ref);
    for (const { type, title, id, files } of PAGES) {
      await createPage(v, { type, title, id });
      for (const { name } of files) {
        const file = new File([name], name, { type: 'application/pdf' });
        await uploadTo(v, { to: 'page', pageId: id }, file, { source: 'upload' });
      }
    }
    await v.docs.flush();
  });

  it('full access is membership of the drive, and a part needs none', async () => {
    w.google.grant(boss, [driveId]);
    await invite(v, to(bob));
    const members = async () =>
      (await v.app.drive.permissions.list(driveId)).map(({ id, role }) => [id, role]);
    expect(await members()).toContainEqual([bob.permissionId, 'fileOrganizer']);
    expect(await rightsOf(bob)).toEqual({ home: 'edit', tax: 'edit', will: 'edit' });

    await changeMember(v, bob.permissionId, until(partial(scope('page', 'will'))));
    expect(await members()).toHaveLength(1);
    expect(await rightsOf(bob)).toEqual({ home: 'none', tax: 'none', will: 'view' });
    await removeMember(v, bob.permissionId);
    expect(await rightsOf(bob)).toEqual(NONE);
  });

  it('records the person when Google refuses, and tells where to let them in', async () => {
    const { manageUrl, joinUrl } = await invite(v, to(bob));
    expect(manageUrl).toBe(`https://drive.google.com/drive/folders/${driveId}`);
    const [key, member] = Object.entries(rosterOf(v)).find(([id]) => id !== boss.permissionId)!;
    expect(key).toMatch(/^pending:/);
    expect(member).toMatchObject({ role: 'full', email: bob.email });
    expect(joinUrl).toContain(member.manifestId);
    // Asking again does not list them twice.
    await invite(v, to(bob));
    expect(Object.keys(rosterOf(v))).toHaveLength(2);
    await removeMember(v, key);
    expect(Object.keys(rosterOf(v))).toHaveLength(1);
  });

  it('lists nobody whom the rules of the drive keep out', async () => {
    const reason = 'cannotShareTeamDriveOutsideOrganization';
    const body = { error: { code: 403, message: '', errors: [{ reason }] } };
    const isShare = (r: Request) => r.method === 'POST' && r.url.includes('/permissions');
    w.google.fail(isShare, new Response(JSON.stringify(body), { status: 403 }));
    await expect(invite(v, to(bob))).rejects.toMatchObject({ kind: 'policy', reason });
    expect(Object.keys(rosterOf(v))).toEqual([boss.permissionId]);
  });

  it('keeps somebody listed whose membership only Google Drive can end', async () => {
    await drive.add(bob.email);
    await putMember(v, bob.permissionId, { email: bob.email, name: 'Bob Reed', role: 'full' });
    await expect(removeMember(v, bob.permissionId)).rejects.toMatchObject({
      kind: 'no-access',
    });
    expect(rosterOf(v)).toHaveProperty(bob.permissionId);
    // Somebody who has only a part does not need the drive for it.
    const cleo = w.person('cleo');
    await invite(v, to(cleo, partial(scope('page', 'will'))));
    await removeMember(v, cleo.permissionId);
    expect(await rightsOf(cleo)).toEqual(NONE);
  });
});
