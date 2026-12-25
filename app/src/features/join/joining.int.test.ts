import { expect, it } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import { sharedDrive } from '../../../test/sharedDrive.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import { createManifest, missingGrants } from '../../sharing/manifests.ts';
import { putMember, rosterOf } from '../../sharing/roster.ts';
import type { Member, ScopeItem } from '../../vault/formats.ts';
import { createVault, findVaults, markLeft, openVault } from '../../vault/open.ts';
import { lookAtFolder, membersOf } from '../../vault/sharedDrive.ts';
import { addPicked, lookAt, prepare } from './joining.ts';
import type { Invitation, Look } from './joining.ts';

const SCOPE: ScopeItem[] = [{ kind: 'page', id: 'will', access: 'view' }];

async function setup(role: 'full' | 'partial' = 'partial') {
  const w = world();
  const [ann, bob] = [w.person('ann'), w.person('bob')];
  const pages = [{ type: 'legal.will', title: 'Will', id: 'will', files: [{ name: 'will.pdf' }] }];
  const ref = await seedVault(w.google, ann, { name: 'Moss household', pages });
  const owner = await w.open(ann, ref);
  const scope = role === 'full' ? [] : SCOPE;
  const member = {
    role,
    scope,
    email: bob.email,
    name: 'Bob',
    expiresAt: null,
  } as unknown as Member;
  await putMember(owner, bob.permissionId, member);
  const manifestId = await createManifest(owner, bob.permissionId, member);
  const top = role === 'full' ? ref.id : (owner.model.pages.peek().get('will')?.folderId ?? '');
  await owner.app.drive.permissions.create(top, {
    type: 'user',
    role: role === 'full' ? 'writer' : 'reader',
    emailAddress: bob.email,
    notify: false,
  });
  await owner.docs.flush();
  return { w, ann, bob, owner, ref, manifestId };
}

function invited(look: Look): Invitation {
  if (look.kind !== 'invited') throw new Error(look.kind);
  return look.invitation;
}
const nameOf = (w: World) => (id: string) => w.google.files.get(id)?.name;

it('goes on where an interrupted join stopped, on whatever device', async () => {
  const { w, bob, ref, manifestId } = await setup();
  const app = await w.app(bob);
  expect(await lookAt(app, manifestId)).toEqual({ kind: 'out-of-reach' });

  w.google.grant(bob, [manifestId]);
  const first = invited(await lookAt(app, manifestId));
  expect(first.ref).toEqual({ ...ref, role: 'partial' });
  expect(first.missing.map(nameOf(w))).toEqual(['Will', 'page.json', 'will.pdf']);

  const [folder = '', record = '', file = ''] = first.missing;
  w.google.grant(bob, [folder, record]);
  const second = await addPicked(app, first, [folder, record, 'unknown']);
  expect(second.missing).toEqual([file]);

  // The tab is closed here, and the link opened on another device.
  const other = await w.app(bob);
  const third = invited(await lookAt(other, manifestId));
  expect(third.missing).toEqual([file]);
  w.google.grant(bob, [file]);
  const last = await addPicked(other, third, [file]);
  expect(last.missing).toEqual([]);

  await prepare(other, last);
  const v = await openVault(other, last.ref);
  expect(v.role).toBe('partial');
  expect(v.model.pages.value.get('will')?.title).toBe('Will');
  expect(v.model.files.value.has(file)).toBe(true);
  expect(missingGrants(v).value).toEqual([]);
});

it('opens the household before everything is picked', async () => {
  const { w, bob, manifestId } = await setup();
  const app = await w.app(bob);
  w.google.grant(bob, [manifestId]);
  const invitation = invited(await lookAt(app, manifestId));
  await prepare(app, invitation);
  const v = await openVault(app, invitation.ref);
  expect(missingGrants(v).value).toEqual(invitation.missing);
});

it('opens for a full member as such', async () => {
  const { w, bob, manifestId } = await setup('full');
  const app = await w.app(bob);
  w.google.grant(bob, [manifestId]);
  const invitation = invited(await lookAt(app, manifestId));
  expect(invitation.ref.role).toBe('full');
  w.google.grant(bob, invitation.missing);
  const all = await addPicked(app, invitation, invitation.missing);
  expect(all.missing).toEqual([]);
  await prepare(app, all);
  expect((await openVault(app, all.ref)).role).toBe('full');
});

it('brings somebody back who has left, on a device that still has the household too', async () => {
  const { w, bob, manifestId, owner } = await setup('full');
  w.google.grant(bob, [manifestId]);
  const phone = await w.app(bob);
  const first = invited(await lookAt(phone, manifestId));
  w.google.grant(bob, first.missing);
  const invitation = await addPicked(phone, first, first.missing);
  await prepare(phone, invitation);
  phone.vault.value = await openVault(phone, invitation.ref);
  await phone.vault.value.feed.poll();

  await markLeft(await w.app(bob), owner.id);
  expect(await findVaults(phone)).toMatchObject([{ id: owner.id, left: true }]);
  await prepare(phone, invited(await lookAt(phone, manifestId)));
  expect(await findVaults(phone)).toEqual([invitation.ref]);
  expect(await findVaults(await w.app(bob))).toEqual([invitation.ref]);
});

it('opens a household in a shared drive to somebody who was in the drive already', async () => {
  const w = world();
  const [ann, bob] = [w.person('ann', { canCreateDrives: true }), w.person('bob')];
  const drive = await sharedDrive(w.google, ann);
  await drive.add(bob.email);
  const annsApp = await w.app(ann);
  const { others } = await lookAtFolder(annsApp, drive.folderId);
  const members = membersOf(others ?? [], w.clock.now());
  const ref = await createVault(annsApp, { name: 'Home', parentId: drive.folderId, members });
  const owner = await openVault(annsApp, ref);
  const member = rosterOf(owner)[bob.permissionId];
  if (!member) throw new Error('not in the roster');
  const manifestId = await createManifest(owner, bob.permissionId, member);

  w.google.grant(bob, [manifestId]);
  const app = await w.app(bob);
  const first = invited(await lookAt(app, manifestId));
  expect(first.ref).toEqual({ ...ref, role: 'full' });
  expect(first.missing).toContain(ref.id);
  w.google.grant(bob, first.missing);
  const last = await addPicked(app, first, first.missing);
  expect(last.missing).toEqual([]);
  await prepare(app, last);
  const v = await openVault(app, last.ref);
  expect(v.role).toBe('full');
  expect(v.driveId).toBe(drive.id);
  expect(missingGrants(v).value).toEqual([]);
});

it('is only for the person it was made for', async () => {
  const { w, ann, manifestId } = await setup();
  expect(await lookAt(await w.app(ann), manifestId)).toEqual({ kind: 'other-person' });
});

it.each(['another document', 'a document of another kind', 'a withdrawn invitation'])(
  'knows that a link to %s is none',
  async (what) => {
    const { w, ann, owner, manifestId } = await setup();
    const paths: Record<string, string> = {
      'another document': 'Moss household/_system/access.json',
      'a document of another kind': 'Moss household/Legal/Will/will.pdf',
    };
    const id = paths[what] ? w.file(paths[what])?.id : manifestId;
    if (id === manifestId) await owner.app.drive.update(id, { trashed: true });
    expect(await lookAt(await w.app(ann), id ?? '')).toEqual({ kind: 'no-invitation' });
  },
);

it('does not hide a failure', async () => {
  const { w, bob, manifestId } = await setup();
  w.google.grant(bob, [manifestId]);
  const app = await w.app(bob);
  const invitation = invited(await lookAt(app, manifestId));
  w.google.fail(() => true, 'network', 100);
  await expect(lookAt(app, manifestId)).rejects.toMatchObject({ kind: 'offline' });
  await expect(addPicked(app, invitation, ['x'])).rejects.toMatchObject({ kind: 'offline' });
});
