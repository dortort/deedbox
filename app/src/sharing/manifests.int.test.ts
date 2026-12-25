import type { FakeUser } from '@deedbox/fake-google';
import { describe, expect, it } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import type { VaultSpec } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { readConfig } from '../config.ts';
import type { Json } from '../core/json.ts';
import type { ManifestDoc, Member, ScopeItem, VaultDoc } from '../vault/formats.ts';
import { openVault } from '../vault/open.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { moveFile, trashFile, uploadTo } from '../vault/ops/files.ts';
import { createPage, trashPage } from '../vault/ops/pages.ts';
import {
  createManifest,
  endManifest,
  invitationPath,
  listed,
  manifestsOf,
  missingGrants,
  reconcileManifests,
  requestGrants,
} from './manifests.ts';
import { putMember, rosterOf } from './roster.ts';

const ACCESS = 'Moss household/_system/access';
const SPEC: VaultSpec = {
  name: 'Moss household',
  pages: [
    { type: 'legal.will', title: 'Will', id: 'will', files: [{ name: 'will.pdf' }] },
    { type: 'family.person', title: 'Pat', id: 'pat', files: [{ name: 'passport.pdf' }] },
  ],
};
const partial = (...scope: ScopeItem[]) => ({ role: 'partial' as const, scope });
const page = (id: string): ScopeItem => ({ kind: 'page', id, access: 'edit' });

/** As the real Picker: it gives what is asked for, or what `choose` leaves, and remembers it. */
function withPicker(w: World, v: OpenVault, user: FakeUser, choose = (ids: string[]) => ids) {
  const asked: string[][] = [];
  const pick: OpenVault['app']['picker']['pick'] = async (r) => {
    const ids = r.kind === 'grant' ? r.fileIds : [];
    asked.push(ids);
    const picked = choose(ids);
    w.google.grant(user, picked);
    return picked;
  };
  // Its app is a copy that only this household uses.
  v.app.picker = { pick };
  return asked;
}

async function setup(spec = SPEC) {
  const w = world();
  const [ann, bob] = [w.person('ann'), w.person('bob')];
  const ref = await seedVault(w.google, ann, spec);
  const owner = await w.open(ann, ref);
  const nameOf = (id: string) => w.google.files.get(id)?.name ?? id;

  /** What an invitation does. */
  const invite = async (user: FakeUser, what: Pick<Member, 'role' | 'scope'>) => {
    const given = { ...what, email: user.email, name: user.email };
    await putMember(owner, user.permissionId, given);
    const member = { expiresAt: null, ...given } as Member;
    const manifestId = await createManifest(owner, user.permissionId, member);
    await putMember(owner, user.permissionId, { manifestId });
    const { pages } = owner.model;
    const folders =
      what.role === 'full'
        ? [ref.id]
        : what.scope.flatMap(({ kind, id }) =>
            kind === 'file' ? [id] : (pages.peek().get(id)?.folderId ?? []),
          );
    for (const id of folders) {
      const p = { type: 'user', role: 'writer', emailAddress: user.email, notify: false } as const;
      await owner.app.drive.permissions.create(id, p);
    }
    await owner.docs.flush();
    return manifestId;
  };
  /** The device of somebody who has picked their manifest and nothing else. */
  const join = async (user: FakeUser, manifestId: string, role: VaultRef['role'] = 'partial') => {
    w.google.grant(user, [manifestId]);
    return w.open(user, { ...ref, role });
  };
  const manifestOf = (user: FakeUser) => w.json<ManifestDoc>(`${ACCESS}/${user.permissionId}.json`);
  const names = (user: FakeUser) => listed(manifestOf(user)).map(([id]) => nameOf(id));
  const reconcile = async (v: OpenVault) => {
    await v.feed.poll();
    await reconcileManifests(v);
    await v.docs.flush();
  };
  return { w, ann, bob, ref, owner, invite, join, manifestOf, names, nameOf, reconcile };
}

const upload = (v: OpenVault, pageId: string, name: string) =>
  uploadTo(v, { to: 'page', pageId }, new File([name], name, { type: 'application/pdf' }), {
    source: 'upload',
  });

function entryOf(v: OpenVault, { permissionId }: FakeUser): Member {
  const member = rosterOf(v)[permissionId];
  if (!member) throw new Error('not on the roster');
  return member;
}

describe('createManifest', () => {
  it('lists what the member may see and lets only them write it', async () => {
    const { w, bob, owner, invite, manifestOf, names } = await setup();
    const id = await invite(bob, partial(page('will')));
    expect(manifestOf(bob)).toMatchObject({
      kind: 'manifest',
      vaultId: owner.id,
      memberId: bob.permissionId,
      vaultName: { v: 'Moss household' },
      role: { v: 'partial' },
      locked: { v: false },
    });
    expect(names(bob)).toEqual(['Will', 'page.json', 'will.pdf']);
    const shared = await owner.app.drive.permissions.list(id);
    expect(shared.map(({ emailAddress, role }) => [emailAddress, role])).toEqual(
      expect.arrayContaining([['bob@example.com', 'writer']]),
    );
    expect(w.google.outbox).toEqual([]);
  });

  it('gives a full member everything, the household first', async () => {
    const { w, bob, owner, invite, names } = await setup();
    const id = await invite(bob, { role: 'full', scope: [] });
    const all = names(bob);
    expect(all.slice(0, 3)).toEqual(['Moss household', 'vault.json', 'access.json']);
    const others = [...w.google.files.values()].filter(
      ({ space, id: other }) => space === 'drive' && other !== id,
    );
    expect(all.toSorted()).toEqual(others.map(({ name }) => name).toSorted());
    // They get at it through the folder of the household.
    const shared = await owner.app.drive.permissions.list(id);
    expect(shared.filter(({ inherited }) => !inherited).map(({ role }) => role)).toEqual(['owner']);
  });

  it('gets the ID that the invitation already leads to', async () => {
    const { bob, owner } = await setup();
    const [manifestId = ''] = await owner.app.drive.ids(1);
    await putMember(owner, bob.permissionId, { email: bob.email, role: 'full', manifestId });
    const member = entryOf(owner, bob);
    expect(await createManifest(owner, bob.permissionId, member)).toBe(manifestId);
    expect((await owner.app.drive.get(manifestId)).name).toBe(`${bob.permissionId}.json`);
  });

  it('uses the manifest again when an invitation is repeated', async () => {
    const { w, bob, invite, names } = await setup();
    const first = await invite(bob, partial(page('will')));
    expect(await invite(bob, partial(page('pat')))).toBe(first);
    expect(names(bob)).toEqual(['Pat', 'page.json', 'passport.pdf']);
    expect(w.tree(ACCESS).filter((path) => path.endsWith('.json'))).toHaveLength(1);
  });
});

describe('endManifest', () => {
  it('trashes the list for its owner, and empties it for anybody else', async () => {
    const { w, ann, bob, owner, invite, join, manifestOf } = await setup();
    const cleo = w.person('cleo');
    const forBob = await invite(bob, { role: 'full', scope: [] });
    const forCleo = await invite(cleo, partial(page('will')));
    const everything = [...w.google.files.values()].filter(({ space }) => space === 'drive');
    w.google.grant(
      bob,
      everything.map(({ id }) => id),
    );
    const theirs = await join(bob, forBob, 'full');
    await endManifest(theirs, forCleo);
    await theirs.docs.flush();
    expect(listed(manifestOf(cleo))).toEqual([]);
    expect(manifestOf(cleo).role).toMatchObject({ v: null, del: true });
    expect(manifestsOf(theirs, null).map(({ id }) => id)).toEqual([forCleo]);

    // Somebody who is invited again gets a list of their own.
    const member = entryOf(theirs, cleo);
    const next = await createManifest(theirs, cleo.permissionId, { ...member, manifestId: null });
    expect(next).not.toBe(forCleo);

    await owner.feed.poll();
    await endManifest(owner, forCleo);
    expect(w.google.files.get(forCleo)?.trashed).toBe(true);
    expect(manifestsOf(owner, null)).toEqual([]);
    expect(manifestsOf(owner, bob.permissionId).map(({ id }) => id)).toEqual([forBob]);
    expect(w.google.files.get(forBob)?.owner).toBe(ann.permissionId);
  });
});

describe('a partial member', () => {
  it('needs access to everything on the list, and gets it by picking', async () => {
    const { w, bob, invite, join, nameOf } = await setup();
    const joined = await join(bob, await invite(bob, partial(page('will'))));
    const missing = missingGrants(joined);
    expect(missing.value.map(nameOf)).toEqual(['Will', 'page.json', 'will.pdf']);
    const asked = withPicker(w, joined, bob, (ids) => ids.slice(0, 2));
    const [first = '', second = '', last = ''] = missing.value;
    expect(await requestGrants(joined, missing.value)).toEqual({
      granted: [first, second],
      missing: [last],
    });
    expect(asked).toEqual([[first, second, last]]);
    expect(missing.value).toEqual([last]);
    expect(joined.model.pages.value.get('will')?.title).toBe('Will');
  });

  it('gets nothing when the picker is closed', async () => {
    const { w, bob, invite, join } = await setup();
    const joined = await join(bob, await invite(bob, partial(page('will'))));
    withPicker(w, joined, bob, () => []);
    const ids = missingGrants(joined).value;
    expect(await requestGrants(joined, ids)).toEqual({ granted: [], missing: ids });
  });

  it('uploads a file that the owner sees only after granting', async () => {
    const { w, ann, bob, owner, invite, join, names, reconcile } = await setup();
    const joined = await join(bob, await invite(bob, partial(page('will'))));
    withPicker(w, joined, bob);
    await requestGrants(joined, missingGrants(joined).value);
    expect(missingGrants(owner).value).toEqual([]);

    const fileId = await upload(joined, 'will', 'codicil.pdf');
    await reconcile(joined);
    expect(names(bob)).toContain('codicil.pdf');

    await reconcile(owner);
    expect(owner.model.files.value.has(fileId)).toBe(false);
    expect(missingGrants(owner).value).toEqual([fileId]);
    // Nobody has taken it off the list only because the owner cannot see it yet.
    expect(names(bob)).toContain('codicil.pdf');

    withPicker(w, owner, ann);
    await requestGrants(owner, [fileId]);
    expect(owner.model.files.value.get(fileId)).toMatchObject({ pageId: 'will', status: 'filed' });
    expect(missingGrants(owner).value).toEqual([]);
  });

  it('gets what the owner adds, and a third person gets what the second one adds', async () => {
    const { w, ann, bob, owner, invite, join, names, reconcile } = await setup();
    const cleo = w.person('cleo');
    const bobs = await join(bob, await invite(bob, partial(page('will'))));
    const cleos = await join(cleo, await invite(cleo, partial(page('will'), page('pat'))));
    for (const [v, user] of [
      [bobs, bob],
      [cleos, cleo],
    ] as const) {
      withPicker(w, v, user);
      await requestGrants(v, missingGrants(v).value);
    }
    const added = await upload(owner, 'will', 'letter.pdf');
    await reconcile(owner);
    await bobs.feed.poll();
    await cleos.feed.poll();
    expect(missingGrants(bobs).value).toEqual([added]);
    expect(missingGrants(cleos).value).toEqual([added]);

    const fileId = await upload(bobs, 'will', 'codicil.pdf');
    await reconcile(bobs);
    await reconcile(owner);
    withPicker(w, owner, ann);
    await requestGrants(owner, missingGrants(owner).value);
    await reconcile(owner);
    expect(names(cleo)).toContain('codicil.pdf');
    await cleos.feed.poll();
    expect(missingGrants(cleos).value).toEqual(expect.arrayContaining([fileId]));
  });

  it('does not list again what is no longer shared with them', async () => {
    const { w, ann, bob, owner, invite, join, names, reconcile } = await setup();
    const joined = await join(bob, await invite(bob, partial(page('will'))));
    withPicker(w, joined, bob);
    await requestGrants(joined, missingGrants(joined).value);
    const fileId = await upload(joined, 'will', 'codicil.pdf');
    await reconcile(joined);
    await reconcile(owner);
    withPicker(w, owner, ann);
    await requestGrants(owner, [fileId]);

    await moveFile(owner, fileId, { to: 'page', pageId: 'pat' });
    await reconcile(owner);
    expect(names(bob)).not.toContain('codicil.pdf');
    // Bob owns the file, so his app still sees it.
    await reconcile(joined);
    expect(joined.model.item(fileId)).toBeDefined();
    expect(names(bob)).not.toContain('codicil.pdf');
  });

  it('takes off the list what has been deleted, whoever is there', async () => {
    const { w, ann, bob, owner, invite, join, names, reconcile } = await setup();
    const joined = await join(bob, await invite(bob, partial(page('will'))));
    withPicker(w, joined, bob);
    await requestGrants(joined, missingGrants(joined).value);
    const [first, second] = [
      await upload(joined, 'will', 'codicil.pdf'),
      await upload(joined, 'will', 'letter.pdf'),
    ];
    await reconcile(joined);
    await reconcile(owner);
    withPicker(w, owner, ann);
    await requestGrants(owner, [first]);

    // The owner had this one, so it is known to be gone and not just out of reach.
    await trashFile(joined, first);
    await reconcile(owner);
    expect(names(bob)).not.toContain('codicil.pdf');
    expect(missingGrants(owner).value).toEqual([second]);

    await trashFile(joined, second);
    await reconcile(joined);
    await owner.feed.poll();
    expect(names(bob)).not.toContain('letter.pdf');
    expect(missingGrants(owner).value).toEqual([]);
  });

  it('is not asked for what the owner has removed but cannot trash', async () => {
    const { w, ann, bob, owner, invite, join, reconcile } = await setup();
    const cleo = w.person('cleo');
    const joined = await join(bob, await invite(bob, partial(page('will'))));
    withPicker(w, joined, bob);
    await requestGrants(joined, missingGrants(joined).value);
    const cleos = await join(cleo, await invite(cleo, partial(page('will'))));
    withPicker(w, cleos, cleo);
    await requestGrants(cleos, missingGrants(cleos).value);
    const fileId = await upload(joined, 'will', 'codicil.pdf');
    await reconcile(joined);
    await reconcile(owner);
    withPicker(w, owner, ann);
    await requestGrants(owner, [fileId]);
    await reconcile(owner);
    await cleos.feed.poll();
    expect(missingGrants(cleos).value).toEqual([fileId]);

    await trashFile(owner, fileId);
    await owner.docs.flush();
    await cleos.feed.poll();
    expect(w.google.files.get(fileId)?.trashed).toBe(false);
    expect(missingGrants(cleos).value).toEqual([]);
  });
});

describe('reconcileManifests', () => {
  it('follows the owner: new records, deleted ones and another scope', async () => {
    const { bob, owner, invite, names, reconcile } = await setup();
    await invite(bob, partial({ kind: 'category', id: 'legal', access: 'view' }));
    await createPage(owner, { type: 'legal.will', title: 'Trust' });
    await reconcile(owner);
    expect(names(bob)).toEqual(expect.arrayContaining(['Legal', 'Trust', 'Will']));

    await trashPage(owner, 'will');
    await reconcile(owner);
    expect(names(bob)).not.toContain('Will');
    expect(names(bob)).not.toContain('will.pdf');

    await putMember(owner, bob.permissionId, partial(page('pat')));
    await reconcile(owner);
    expect(names(bob)).toEqual(['Pat', 'page.json', 'passport.pdf']);
  });

  it('writes nothing when nothing has changed', async () => {
    const { w, bob, owner, invite, join, reconcile } = await setup();
    const joined = await join(bob, await invite(bob, partial(page('will'))));
    withPicker(w, joined, bob);
    await requestGrants(joined, missingGrants(joined).value);
    await reconcile(owner);
    await reconcile(joined);
    // Each person's list of households is saved in the background after opening one.
    const saved = () => [...w.google.files.values()].filter(({ name }) => name === 'prefs.json');
    await expect.poll(() => saved().length).toBe(2);
    const before = w.google.requests.length;
    await reconcile(owner);
    await reconcile(joined);
    const writes = w.google.requests.slice(before).filter(({ method }) => method !== 'GET');
    expect(writes).toEqual([]);
  });

  it('copies whether fields are locked, both ways', async () => {
    const { w, ref, bob, owner, invite, join, manifestOf, reconcile } = await setup();
    const joined = await join(bob, await invite(bob, partial(page('will'))));
    expect(joined.model.locked.value).toBe(false);
    const [vaultDoc] = owner.model.items('vaultdoc');
    const setLocks = async (locks: Json | null) => {
      await owner.docs.edit<VaultDoc>({ fileId: vaultDoc?.id ?? '' }, (e) =>
        locks ? e.set(['locks'], locks) : e.del(['locks']),
      );
      await reconcile(owner);
    };
    await setLocks({ v: 1, kid: 'k1' });
    expect(manifestOf(bob).locked.v).toBe(true);
    await joined.feed.poll();
    expect(joined.model.locked.value).toBe(true);
    await setLocks({ v: 1, kid: 'k1', off: true });
    expect(manifestOf(bob).locked.v).toBe(false);
    await setLocks({ v: 1, kid: 'k1' });
    expect(manifestOf(bob).locked.v).toBe(true);
    await setLocks(null);
    expect(manifestOf(bob).locked.v).toBe(false);
    expect(w.google.files.has(ref.id)).toBe(true);
  });

  it('keeps what a full member cannot place yet', async () => {
    const { w, bob, owner, invite, join, names, reconcile } = await setup();
    const cleo = w.person('cleo');
    await invite(cleo, partial({ kind: 'category', id: 'legal', access: 'view' }));
    const manifestId = await invite(bob, { role: 'full', scope: [] });
    await reconcile(owner);
    const before = names(cleo);
    // Bob has picked the documents of the household and one file, but not the record it is in.
    const documents = [...w.google.files.values()].filter(({ name }) =>
      /^(Moss household|vault|access|\d+|will\.)/.test(name),
    );
    w.google.grant(
      bob,
      documents.map(({ id }) => id),
    );
    const full = await join(bob, manifestId, 'full');
    expect(full.role).toBe('full');
    await reconcile(full);
    expect(names(cleo)).toEqual(before);
  });
});

it('asks for nothing when Deedbox may see the whole Drive', async () => {
  const { bob, ref, w, invite } = await setup();
  const manifestId = await invite(bob, partial(page('will')));
  w.google.grant(bob, [manifestId]);
  const app = { ...(await w.app(bob)), config: readConfig({ VITE_DRIVE_SCOPE: 'drive' }) };
  const v = await openVault(app, { ...ref, role: 'partial' });
  expect(v.model.system('manifest').value).not.toBeNull();
  expect(missingGrants(v).value).toEqual([]);
});

it('makes a link that says who was invited', () => {
  const path = invitationPath('m1', 'ann+home@example.com');
  const url = new URL(path, 'https://deedbox.example');
  expect(url.pathname).toBe('/join/m1');
  expect(url.searchParams.get('for')).toBe('ann+home@example.com');
});
