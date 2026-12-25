import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it } from 'vitest';
import { sharedDrive } from '../../test/sharedDrive.ts';
import type { SharedDrive } from '../../test/sharedDrive.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { AccessDoc } from './formats.ts';
import { createVault, findVaults, openVault } from './open.ts';
import type { OpenVault, VaultRef } from './open.ts';
import { createPage } from './ops/pages.ts';
import { lookAtFolder, membersOf } from './sharedDrive.ts';
import { writeTags } from './tags.ts';

const MINUTE = 60_000;

let w: World;
let boss: FakeUser;
let bob: FakeUser;
let drive: SharedDrive;
beforeEach(async () => {
  w = world();
  boss = w.person('boss', { name: 'Bea Rivers', canCreateDrives: true });
  bob = w.person('bob', { name: 'Bob Reed' });
  drive = await sharedDrive(w.google, boss);
});

const inDrive = () => [...w.google.files.values()].filter(({ driveId }) => driveId === drive.id);
const grantAll = (user: FakeUser) =>
  w.google.grant(
    user,
    inDrive().map(({ id }) => id),
  );
const titles = (v: OpenVault) => [...v.model.pages.value.values()].map(({ title }) => title);
const make = async (): Promise<VaultRef> => {
  const app = await w.app(boss);
  const { others } = await lookAtFolder(app, drive.folderId);
  const members = membersOf(others ?? [], w.clock.now());
  return createVault(app, { name: 'Home', parentId: drive.folderId, members });
};

describe('a folder for a household', () => {
  it('is shown with everybody else who is in the drive, and they are put on the roster', async () => {
    await drive.add(bob.email);
    const place = await lookAtFolder(await w.app(boss), drive.folderId);
    expect(place).toMatchObject({
      id: drive.folderId,
      name: 'Papers',
      driveId: drive.id,
      problem: null,
      others: [{ id: bob.permissionId, emailAddress: bob.email, displayName: 'Bob Reed' }],
    });
    await make();
    const { members } = w.json<AccessDoc>('Papers/Home/_system/access.json');
    expect(members[boss.permissionId]?.v?.role).toBe('owner');
    expect(members[bob.permissionId]?.v).toMatchObject({ role: 'full', name: 'Bob Reed' });
  });

  it('asks the drive first, and the folder when that is refused', async () => {
    const app = await w.app(boss);
    const asked: string[] = [];
    const real = { ...app.drive.permissions };
    app.drive.permissions.list = (id) => (asked.push(id), real.list(id));
    const place = await lookAtFolder(app, drive.folderId);
    expect(asked).toEqual([drive.id, drive.folderId]);
    expect(place.others).toEqual([]);

    w.google.grant(boss, [drive.id]);
    asked.length = 0;
    await lookAtFolder(app, drive.folderId);
    expect(asked).toEqual([drive.id]);
  });

  it('says when Google does not tell who has access, but not when it only failed', async () => {
    const isList = (r: Request) => r.url.includes('/permissions');
    const app = await w.app(boss);
    const refusal = () => Response.json({ error: { errors: [{ reason: 'x' }] } }, { status: 403 });
    w.google.fail(isList, refusal(), 1);
    w.google.fail(isList, refusal(), 1);
    expect(await lookAtFolder(app, drive.folderId)).toMatchObject({ problem: null, others: null });

    app.drive.permissions.list = () => Promise.reject(new TypeError('no network'));
    await expect(lookAtFolder(app, drive.folderId)).rejects.toThrow('no network');
  });

  it('cannot be a household, one that can only be read, or one in the trash', async () => {
    const app = await w.app(boss);
    const { id } = await make();
    expect(await lookAtFolder(app, id)).toMatchObject({ problem: 'household', others: null });

    await drive.add(bob.email, 'reader');
    w.google.grant(bob, [drive.folderId]);
    const seenByBob = await lookAtFolder(await w.app(bob), drive.folderId);
    expect(seenByBob).toMatchObject({ problem: 'read-only' });

    await app.drive.update(drive.folderId, { trashed: true });
    expect(await lookAtFolder(app, drive.folderId)).toMatchObject({ problem: 'trashed' });
  });
});

describe('a vault in a shared drive', () => {
  it('shows a member what another changes, from the log of the drive', async () => {
    await drive.add(bob.email);
    const ref = await make();
    grantAll(bob);
    const asked: string[] = [];
    const bobs = await w.app(bob, {
      before(r) {
        if (r.url.includes('/changes')) asked.push(r.url);
      },
    });
    const [found] = await findVaults(bobs);
    if (!found) throw new Error('no household');
    const v = await openVault(bobs, found);
    expect(v.role).toBe('full');
    const hers = await w.open(boss, ref);
    await createPage(hers, { type: 'property.vehicle', title: 'Van' });
    await hers.docs.flush();
    grantAll(bob);
    await w.clock.advance(MINUTE);
    await v.feed.poll();
    expect(titles(v)).toEqual(['Van']);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.filter((url) => !url.includes(`driveId=${drive.id}`))).toEqual([]);
  });

  it('shows somebody who is not in the drive the part they were given, without its log', async () => {
    const ref = await make();
    const app = await w.app(boss);
    const cleo = w.person('cleo');
    expect(await findVaults(await w.app(cleo))).toEqual([]);

    const reg = <T>(v: T) => ({ v, t: '2027', by: boss.permissionId });
    const category = w.file('Papers/Home/Property')?.id ?? '';
    const manifest = {
      schema: 1,
      kind: 'manifest',
      vaultId: ref.id,
      vaultName: reg('Home'),
      memberId: cleo.permissionId,
      role: reg('partial'),
      locked: reg(false),
      items: { [category]: reg({ kind: 'category', pageId: null }) },
    };
    const { id } = await app.drive.createText(
      {
        name: `${cleo.permissionId}.json`,
        parents: [w.file('Papers/Home/_system/access')?.id ?? ''],
        mimeType: 'application/json',
        appProperties: writeTags({ kind: 'manifest', vault: ref.id }),
      },
      JSON.stringify(manifest),
    );
    await w.share(app, id, 'writer', cleo);
    await w.share(app, category, 'reader', cleo);

    const asked: string[] = [];
    const cleos = await w.app(cleo, {
      before(r) {
        asked.push(r.url);
      },
    });
    const [found] = await findVaults(cleos);
    expect(found).toEqual({ ...ref, role: 'partial' });
    const v = await openVault(cleos, found ?? ref);
    expect(v.role).toBe('partial');
    const owners = await openVault(app, ref);
    await createPage(owners, { type: 'property.vehicle', title: 'Van' });
    await owners.docs.flush();
    await w.share(app, category, 'reader', cleo);
    await w.clock.advance(MINUTE);
    await v.feed.poll();
    expect(titles(v)).toEqual(['Van']);
    expect(asked.filter((url) => url.includes('driveId='))).toEqual([]);
  });

  it('is created and followed without the log of the drive', async () => {
    await drive.add(bob.email);
    const isLog = (r: Request) => r.url.includes('/changes') && r.url.includes('driveId=');
    const refusal = { error: { errors: [{ reason: 'teamDriveMembershipRequired' }] } };
    w.google.fail(isLog, Response.json(refusal, { status: 403 }), Infinity);
    const ref = await make();
    const v = await w.open(boss, ref);
    await v.feed.poll();
    grantAll(bob);
    const other = await w.open(bob, { ...ref, role: 'full' });
    await other.feed.poll();
    await w.clock.advance(MINUTE);
    await createPage(v, { type: 'property.vehicle', title: 'Van' });
    await v.docs.flush();
    grantAll(bob);
    await other.feed.poll();
    expect(titles(other)).toEqual(['Van']);
    expect(other.feed.status.value).toBe('idle');
  });
});
