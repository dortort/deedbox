import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, expect, it } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import type { SeedRole } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { live } from '../sync/registers.ts';
import { trashRemoved } from './cleanup.ts';
import type { PageDoc } from './formats.ts';
import type { OpenVault, VaultRef } from './open.ts';
import { createFolder, trashFile, trashFolder, uploadTo } from './ops/files.ts';
import { editPage, trashPage } from './ops/pages.ts';

const SPEC = {
  name: 'Home',
  pages: [
    { type: 'insurance.home', title: 'House', id: 'house', files: [{ name: 'policy.pdf' }] },
    { type: 'family.pet', title: 'Rex', id: 'rex', files: [{ name: 'chip.pdf' }] },
  ],
  inbox: [{ name: 'scan.pdf' }],
};
const signal = new AbortController().signal;

let w: World;
let bob: FakeUser;
let olive: FakeUser;
let ref: VaultRef;
let own: OpenVault;
let his: OpenVault;

async function setup(as: SeedRole = 'full') {
  w = world();
  bob = w.person('bob');
  ref = await seedVault(w.google, bob, SPEC, { as });
  olive = w.google.user('owner@example.com');
  own = await w.open(olive, { ...ref, role: 'owner' });
  his = await w.open(bob, ref);
  await sync();
}
beforeEach(() => setup());

async function sync(...all: OpenVault[]): Promise<void> {
  await w.clock.advance(60_000);
  for (const v of all) await v.feed.poll();
}
const idOf = (path: string) => w.file(`Home/${path}`)?.id ?? '';
const isTrashed = (id: string) => w.google.files.get(id)?.trashed;
const marks = (path: string) => Object.keys(live(w.json<PageDoc>(`Home/${path}`).removed ?? {}));

it('trashes what a member has marked, in the app of its owner only', async () => {
  const folder = await createFolder(own, 'house', 'Old');
  const inside = await uploadTo(
    own,
    { to: 'page', pageId: 'house', folderId: folder },
    new File(['x'], 'old.pdf'),
    { source: 'upload' },
  );
  await sync(his);
  w.google.grant(bob, [folder, inside]);
  await his.feed.ingest([folder, inside]);
  const [policy, scan] = [idOf('Insurance/House/policy.pdf'), idOf('Inbox/scan.pdf')];
  await trashFile(his, policy);
  await trashFile(his, scan);
  await trashFolder(his, folder);
  await sync(own);

  await trashRemoved(his, signal);
  expect([policy, scan, folder].map(isTrashed)).toEqual([false, false, false]);
  await trashRemoved(own, signal);
  await sync(own, his);
  expect([policy, scan, folder].map(isTrashed)).toEqual([true, true, true]);
  expect(w.google.files.get(inside)?.trashed).toBe(true);
  expect(own.model.item(inside)).toBeUndefined();
  expect(marks('Insurance/House/page.json')).toEqual([]);

  const from = w.google.requests.length;
  await trashRemoved(own, signal);
  await sync();
  expect(w.google.requests.slice(from).filter(({ method }) => method !== 'GET')).toEqual([]);
});

it('trashes what a former member owns once they open the household again', async () => {
  const dest = { to: 'page', pageId: 'house' } as const;
  const theirs = await uploadTo(his, dest, new File(['x'], 'bill.pdf'), { source: 'upload' });
  await sync();
  w.google.grant(olive, [theirs]);
  await own.feed.ingest([theirs]);
  expect(own.model.files.value.get(theirs)?.can.canTrash).toBe(false);
  await trashFile(own, theirs);
  await sync(his);
  await trashRemoved(his, signal);
  expect(isTrashed(theirs)).toBe(true);
});

it('a record goes with its folder, and is there again once somebody restores it in Drive', async () => {
  const folder = idOf('Family/Rex');
  await trashPage(his, 'rex');
  await sync(own);
  await trashRemoved(own, signal);
  expect(isTrashed(folder)).toBe(true);
  expect(own.model.pages.value.has('rex')).toBe(false);
  await sync(own, his);
  expect(own.model.pages.value.has('rex')).toBe(false);

  await own.app.drive.update(folder, { trashed: false });
  await sync(own);
  expect(own.model.pages.value.get('rex')?.title).toBe('Rex');
  await trashRemoved(own, signal);
  expect(isTrashed(folder)).toBe(false);
});

it('a file of the Inbox that is restored in Drive stays', async () => {
  const scan = idOf('Inbox/scan.pdf');
  await trashFile(his, scan);
  await sync(own);
  await trashRemoved(own, signal);
  await own.app.drive.update(scan, { trashed: false });
  await sync(own);
  await trashRemoved(own, signal);
  expect(own.model.files.value.get(scan)?.status).toBe('inbox');
});

it('leaves everything alone that a record marks outside of itself', async () => {
  await setup('partial-edit');
  const category = own.model.vault.value?.folders['insurance']?.v ?? '';
  const others = [ref.id, category, idOf('Family/Rex'), idOf('Family/Rex/chip.pdf')];
  await editPage(his, 'house', (e) => {
    for (const id of others) e.removed(id);
  });
  await sync(own);
  await trashRemoved(own, signal);
  expect(others.map(isTrashed)).toEqual([false, false, false, false]);
});

it('goes on after one that fails, and tries that again', async () => {
  const [policy, chip] = [idOf('Insurance/House/policy.pdf'), idOf('Family/Rex/chip.pdf')];
  await trashFile(his, policy);
  await trashFile(his, chip);
  await sync(own);
  const refuse = () => new Response('', { status: 403 });
  w.google.fail((r) => r.method === 'PATCH' && r.url.includes(policy), refuse());
  await expect(trashRemoved(own, signal)).rejects.toMatchObject({ status: 403 });
  expect([policy, chip].map(isTrashed)).toEqual([false, true]);
  await trashRemoved(own, signal);
  expect(isTrashed(policy)).toBe(true);
});
