import { expect, it } from 'vitest';
import { sharedDrive } from '../../test/sharedDrive.ts';
import { world } from '../../test/world.ts';
import { createChecks } from '../checks/runner.ts';
import probes from './sharedDrive.probe.ts';

const CHANGES = 'shared-drive-changes';
const MEMBERS = 'shared-drive-members';

async function start(o: { drive?: boolean } = {}) {
  const w = world();
  const boss = w.person('boss', { canCreateDrives: true });
  const drive = await sharedDrive(w.google, boss);
  // Not known of the real Google, which is what the second probe asks.
  if (o.drive) w.google.grant(boss, [drive.id]);
  const app = await w.app(boss);
  let picked = [drive.folderId];
  const checks = createChecks({ ...app, picker: { pick: async () => picked } }, probes);
  await checks.load();
  return {
    w,
    app,
    drive,
    checks,
    pick: (ids: string[]) => void (picked = ids),
    row: (id: string) => checks.state.value.rows[id],
    members: async () => (await app.drive.permissions.list(drive.id)).map((p) => p.emailAddress),
  };
}
const refusal = (reason: string) =>
  Response.json({ error: { errors: [{ reason }] } }, { status: 403 });

it('sees a new file in the changes of the drive, and trashes it afterwards', async () => {
  const { w, checks, row } = await start();
  await checks.run(CHANGES);
  expect(row(CHANGES)).toMatchObject({
    outcome: 'confirmed',
    data: { isListed: true },
    left: true,
  });
  expect(w.tree()).toContain('Papers/Deedbox check.txt');
  await checks.run(CHANGES);
  expect(w.tree().filter((path) => path.startsWith('Papers/'))).toHaveLength(1);
  await checks.cleanUp(CHANGES);
  expect(w.tree()).not.toContain('Papers/Deedbox check.txt');
  expect(row(CHANGES)?.left).toBe(false);
});

it('is refused when Google does not give the changes of the drive', async () => {
  const { w, checks, row } = await start();
  w.google.fail((r) => r.url.includes('/changes'), refusal('domainPolicy'));
  await checks.run(CHANGES);
  expect(row(CHANGES)).toMatchObject({ outcome: 'refused', data: { reason: 'domainPolicy' } });
});

it('makes an address a Content manager of the drive, and removes it afterwards', async () => {
  const { w, checks, row, members } = await start({ drive: true });
  w.person('bob');
  await checks.run(MEMBERS, 'Bob@example.com');
  expect(row(MEMBERS)).toMatchObject({ outcome: 'confirmed', data: { role: 'fileOrganizer' } });
  expect(await members()).toContain('bob@example.com');
  await checks.cleanUp(MEMBERS);
  expect(await members()).toEqual(['boss@example.com']);
});

it('is refused when the members cannot be read, or none can be added', async () => {
  const hidden = await start();
  await hidden.checks.run(MEMBERS, 'bob@example.com');
  expect(hidden.row(MEMBERS)).toMatchObject({ outcome: 'refused', data: { status: 404 } });

  const { w, checks, row } = await start({ drive: true });
  w.person('bob');
  const isAdding = (r: Request) => r.method === 'POST' && r.url.includes('/permissions');
  w.google.fail(isAdding, refusal('domainPolicy'));
  await checks.run(MEMBERS, 'bob@example.com');
  expect(row(MEMBERS)).toMatchObject({ outcome: 'refused', data: { reason: 'domainPolicy' } });
  await checks.cleanUp(MEMBERS);
  expect(row(MEMBERS)?.left).toBe(false);
});

it('leaves somebody alone who is in the drive already', async () => {
  const { w, drive, checks, row, members } = await start({ drive: true });
  await drive.add(w.person('bob').email);
  await checks.run(MEMBERS, 'bob@example.com');
  expect(row(MEMBERS)).toMatchObject({ outcome: 'failed', left: false });
  await checks.cleanUp(MEMBERS);
  expect(await members()).toContain('bob@example.com');
});

it.each([CHANGES, MEMBERS])('%s needs a folder in a shared drive', async (id) => {
  const { app, checks, pick, row } = await start();
  const mine = await app.drive.createFolder({ name: 'Mine', parents: ['root'] });
  for (const ids of [[], [mine.id]]) {
    pick(ids);
    await checks.run(id, 'bob@example.com');
    expect(row(id)).toMatchObject({ outcome: 'failed', left: false });
  }
});
