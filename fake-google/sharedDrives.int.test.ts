import { describe, expect, it } from 'vitest';
import {
  DRIVE,
  changesSince,
  createFile,
  createFolder,
  getFile,
  listFiles,
  listedNames,
  permissions,
  send,
  share,
  startToken,
  unshare,
  updateFile,
} from './contract/client.ts';
import { sharedDrive, world, type Someone } from './test/world.ts';

const add = (p: Someone, id: string, who: Someone, role: string) =>
  share(p, id, { type: 'user', role, emailAddress: who.email });

const createDrive = (p: { fetch: typeof fetch }) =>
  send(p, 'POST', `${DRIVE}/drives`, { query: { requestId: 'r1' }, json: { name: 'D' } });

async function household(restrictions: Record<string, boolean> = {}) {
  const w = world();
  const olga = w.person('olga@example.com', { canCreateDrives: true });
  const max = w.person('max@gmail.com');
  const eve = w.person('eve@gmail.com');
  const drive = await sharedDrive(olga, { fileOrganizer: max }, restrictions);
  w.google.grant(olga.user, [drive]);
  const root = (await createFolder(olga, 'Vault', drive)).body.id as string;
  const file = (await createFile(olga, { name: 'deed', parents: [root] })).body.id as string;
  w.google.grant(max.user, [root, file]);
  return { w, olga, max, eve, drive, root, file };
}

describe('a shared drive', () => {
  it('is made by accounts that may, and only with the drive scope', async () => {
    const { max, olga } = await household();
    expect((await createDrive(max.all)).status).toBe(403);
    expect((await createDrive(olga)).reason).toBe('insufficientPermissions');
    expect((await createDrive(olga.all)).status).toBe(200);
    const { body } = await send(max, 'GET', `${DRIVE}/about`, { query: { fields: '*' } });
    expect(body.canCreateDrives).toBe(false);
  });

  it('hides its items from calls without supportsAllDrives', async () => {
    const { olga, file } = await household();
    expect((await send(olga, 'GET', `${DRIVE}/files/${file}`)).status).toBe(404);
    const { body } = await getFile(olga, file);
    expect(body.driveId).toEqual(expect.any(String));
    expect(body).not.toHaveProperty('ownedByMe');
  });

  it('lets only organizers trash for good and add members', async () => {
    const { w, olga, max, eve, drive, file } = await household();
    expect((await getFile(max, file)).body.capabilities).toMatchObject({
      canEdit: true,
      canTrash: true,
      canDelete: false,
      canShare: true,
    });
    expect((await getFile(olga, file)).body.capabilities.canDelete).toBe(true);
    w.google.grant(max.user, [drive]);
    expect((await add(max, drive, eve, 'reader')).reason).toBe('insufficientFilePermissions');
    expect((await add(olga, drive, eve, 'fileOrganizer')).status).toBe(200);
    const list = (await permissions(olga, file)).body.permissions;
    expect(list.map((p: { id: string }) => p.id).toSorted()).toEqual(
      [olga.id, max.id, eve.id].toSorted(),
    );
    expect(list[0].permissionDetails).toEqual([
      { permissionType: 'member', role: 'organizer', inherited: true, inheritedFrom: drive },
    ]);
  });

  it('gives a writer no right to trash or move', async () => {
    const { w, olga, eve, drive, root, file } = await household();
    await add(olga, drive, eve, 'writer');
    w.google.grant(eve.user, [root, file]);
    const { capabilities } = (await getFile(eve, file)).body;
    expect(capabilities).toMatchObject({ canEdit: true, canTrash: false });
    const move = { addParents: drive, removeParents: root };
    w.google.grant(eve.user, [drive]);
    expect((await updateFile(eve, file, {}, move)).status).toBe(403);
  });

  it('shares one item with somebody who is not a member', async () => {
    const { w, olga, max, eve, root, file } = await household();
    expect((await add(max, file, eve, 'reader')).status).toBe(200);
    w.google.grant(eve.user, [file]);
    expect((await getFile(eve, file)).status).toBe(200);
    expect((await getFile(olga, file)).body.hasAugmentedPermissions).toBe(true);
    expect((await getFile(olga, root)).body.hasAugmentedPermissions).toBe(false);
    expect((await getFile(eve, root)).status).toBe(404);
    expect(await listedNames(eve, `name='deed'`)).toEqual(['deed']);
  });

  it('can refuse people who are not members', async () => {
    const { max, eve, file } = await household({ driveMembersOnly: true });
    const reply = await add(max, file, eve, 'reader');
    expect(reply.reason).toBe('invalidSharingRequest');
    expect(reply.body.error.message).toContain('ACL change not allowed');
    expect((await share(max, file, { type: 'anyone', role: 'reader' })).status).toBe(400);
  });

  it('can refuse people outside the domain', async () => {
    const { olga, eve, drive } = await household({ domainUsersOnly: true });
    expect((await add(olga, drive, eve, 'reader')).reason).toBe('invalidSharingRequest');
  });

  it('can keep content managers from sharing folders', async () => {
    const open = await household();
    expect((await getFile(open.max, open.root)).body.capabilities.canShare).toBe(true);
    const strict = await household({ sharingFoldersRequiresOrganizerPermission: true });
    expect((await getFile(strict.max, strict.root)).body.capabilities.canShare).toBe(false);
    expect((await getFile(strict.max, strict.file)).body.capabilities.canShare).toBe(true);
    const reply = await add(strict.max, strict.root, strict.eve, 'reader');
    expect(reply.status).toBe(403);
  });

  it('takes direct shares away along with a membership', async () => {
    const { olga, max, drive, file } = await household();
    await add(olga, file, max, 'reader');
    expect((await unshare(olga, file, max.id)).status).toBe(204);
    expect((await unshare(olga, file, max.id)).reason).toBe(
      'cannotModifyInheritedTeamDrivePermission',
    );
    await add(olga, file, max, 'reader');
    await unshare(olga, drive, max.id);
    expect((await getFile(max, file)).status).toBe(404);
  });

  it('is listed with corpora=drive by members only', async () => {
    const { max, eve, drive, root } = await household();
    const query = { corpora: 'drive', driveId: drive };
    expect(await listedNames(max, `'${root}' in parents`, query)).toEqual(['deed']);
    const outside = await listFiles(eve, `'${root}' in parents`, query);
    expect(outside.reason).toBe('teamDriveMembershipRequired');
    expect((await listFiles(max, `trashed=false`, { driveId: drive })).status).toBe(400);
    const without = { includeItemsFromAllDrives: false };
    expect(await listedNames(max, `name='deed'`, without)).toEqual([]);
  });

  it('puts in the own collection only what a member has opened', async () => {
    const { w, max, olga, file, root } = await household();
    const { id } = (await createFile(olga, { name: 'new', parents: [root] })).body;
    const own = () => listedNames(max.all, `'${root}' in parents`, { orderBy: 'name' });
    expect(await own()).toEqual(['deed']);
    w.google.grant(max.user, [id, file]);
    expect(await own()).toEqual(['deed', 'new']);
  });

  it('keeps a change log of its own, apart from that of a person', async () => {
    const { w, olga, max, eve, drive, file } = await household();
    await add(olga, file, eve, 'reader');
    w.google.grant(eve.user, [file]);
    const [ofDrive, ofMax, ofEve] = [
      await startToken(max, { driveId: drive }),
      await startToken(max),
      await startToken(eve),
    ];
    await updateFile(olga, file, { name: 'deed 2' });
    const entry = { changeType: 'file', removed: false, fileId: file };
    expect((await changesSince(max, ofDrive, { driveId: drive })).changes).toMatchObject([entry]);
    expect((await changesSince(max, ofMax)).changes).toEqual([]);
    expect((await changesSince(eve, ofEve)).changes).toMatchObject([entry]);
    const query = { supportsAllDrives: true, driveId: drive };
    const refused = await send(eve, 'GET', `${DRIVE}/changes/startPageToken`, { query });
    expect(refused.reason).toBe('teamDriveMembershipRequired');
  });

  it('tells a person in their own log that a drive came or went', async () => {
    const { olga, eve, drive } = await household();
    const token = await startToken(eve);
    await add(olga, drive, eve, 'reader');
    expect((await changesSince(eve, token)).changes).toEqual([
      { changeType: 'drive', removed: false, driveId: drive },
    ]);
  });

  it('takes files but not folders from My Drive', async () => {
    const { w, max, root } = await household();
    const { id } = (await createFile(max, { name: 'mine' })).body;
    const home = w.google.files.get(id)!.parents[0]!;
    const move = { addParents: root, removeParents: home };
    const { body } = await updateFile(max, id, {}, move);
    expect(body).toMatchObject({ parents: [root], driveId: expect.any(String) });
    expect(w.google.files.get(id)?.owner).toBeNull();
    const folder = (await createFolder(max, 'mine too')).body.id;
    expect((await updateFile(max, folder, {}, move)).reason).toBe(
      'teamDrivesFolderMoveInNotSupported',
    );
  });

  it('allows expiry for a reader who is not a member', async () => {
    const { w, max, eve, file } = await household();
    const grant = { type: 'user', role: 'reader', emailAddress: eve.email };
    const { body } = await share(max, file, { ...grant, expirationTime: w.in(3_600_000) });
    expect(body.expirationTime).toBe(w.in(3_600_000));
  });
});
