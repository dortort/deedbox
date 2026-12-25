import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeviceOptions } from '../../test/device.ts';
import { seedVault } from '../../test/seed.ts';
import { sharedDrive } from '../../test/sharedDrive.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { leftCalendars, turnOnCalendar } from '../reminders/calendar.ts';
import { GoogleError } from '../google/http.ts';
import { createLink, linksOf } from '../sharing/links.ts';
import { changeMember, invite, removeMember } from '../sharing/members.ts';
import type { NewInvitation } from '../sharing/members.ts';
import { isFromAround } from '../sharing/members/access.ts';
import { putMember } from '../sharing/roster.ts';
import type { ScopeItem } from '../vault/formats.ts';
import { createVault, openVault } from '../vault/open.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { createPage } from '../vault/ops/pages.ts';
import { uploadTo } from '../vault/ops/files.ts';
import { CalendarStays, deleteHousehold, linksOutOfReach, ownedByOthers } from './delete.ts';
import type { DeleteStep } from './delete.ts';

const PAGES = [
  { type: 'taxes.year', title: '2026', id: 'y26', files: [{ name: 'w2.pdf' }] },
  { type: 'legal.will', title: 'Will', id: 'will', files: [{ name: 'will.pdf' }] },
];
const TAXES: ScopeItem = { kind: 'category', id: 'taxes', access: 'view' };
type Access = Pick<NewInvitation, 'role' | 'scope' | 'expiresAt'>;
const PARTIAL: Access = { role: 'partial', scope: [TAXES], expiresAt: null };
const FULL: Access = { role: 'full', scope: [], expiresAt: null };
const ALL: DeleteStep[] = ['links', 'people', 'calendar', 'trash', 'forget'];

let w: World;
let ann: FakeUser;
let bob: FakeUser;
let carol: FakeUser;
let ref: VaultRef;
beforeEach(() => {
  vi.stubGlobal('document', { baseURI: 'https://deedbox.test/app/' });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  w = world();
  ann = w.person('ann', { name: 'Ann Moss' });
  bob = w.person('bob', { name: 'Bob Reed' });
  carol = w.person('carol', { name: 'Carol Shaw' });
});
afterEach(() => void vi.unstubAllGlobals());

const idOf = (name: string) =>
  [...w.google.files.values()].find((file) => file.name === name)?.id ?? name;

async function opened(user: FakeUser, role: VaultRef['role'], o: Partial<DeviceOptions> = {}) {
  const v = await w.open(user, { ...ref, role }, o);
  v.app.vault.value = v;
  await v.app.auth.requestScope('calendar');
  return v;
}

const invited = (v: OpenVault, person: FakeUser, access: Access) =>
  invite(v, { ...access, email: person.email, pageId: null });

/** What an invited person can open once they have picked everything. */
async function joined(user: FakeUser, role: VaultRef['role']): Promise<OpenVault> {
  await w.pickAll(user);
  return opened(user, role);
}

const linkTo = (v: OpenVault, name: string) =>
  createLink(v, {
    fileId: idOf(name),
    recipient: null,
    lasts: 'week',
    locked: false,
    message: () => '',
  });

/** With a link, a full and a partial member, and a reminder calendar. */
async function shared(o: Partial<DeviceOptions> = {}) {
  ref = await seedVault(w.google, ann, { name: 'Moss household', pages: PAGES });
  const v = await opened(ann, 'owner', o);
  await invited(v, bob, FULL);
  await invited(v, carol, PARTIAL);
  const { link } = await linkTo(v, 'w2.pdf');
  await turnOnCalendar(v);
  await w.clock.advance(60_000);
  return { v, copyId: link.copyFileId };
}

describe('delete a household with links, people and a calendar', () => {
  it('ends each of them before the folder goes to the trash', async () => {
    const { v, copyId } = await shared();
    const open = async () => ({
      link: await w.canOpen(w.person('eve'), copyId),
      bob: await w.canOpen(bob, idOf('will.pdf')),
      carol: await w.canOpen(carol, idOf('w2.pdf')),
      calendars: w.google.calendars(ann).length,
    });
    const from = w.google.requests.length;
    const steps: DeleteStep[] = [];
    const before: Promise<unknown>[] = [];
    await deleteHousehold(v, (step) => {
      steps.push(step);
      before.push(open());
    });
    expect(steps).toEqual(ALL);
    const none = { link: false, bob: false, carol: false, calendars: 0 };
    expect(await open()).toEqual(none);

    const sent = w.google.requests.slice(from).map(({ method, url }) => `${method} ${url}`);
    const at = (method: string, part: string) =>
      sent.findIndex((line) => line.startsWith(method) && line.includes(part));
    const order = [
      at('DELETE', `/files/${copyId}/permissions/`),
      at('DELETE', `/files/${ref.id}/permissions/${bob.permissionId}`),
      at('DELETE', '/calendar/v3/calendars/'),
      at('PATCH', `/files/${ref.id}?`),
    ];
    expect(order).not.toContain(-1);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    // Nobody but the owner is in it by the time it is trashed.
    const trashed = sent.findLastIndex(
      (line) => line.startsWith('DELETE') && line.includes('/permissions/'),
    );
    expect(trashed).toBeLessThan(at('PATCH', `/files/${ref.id}?`));
    expect(w.google.files.get(ref.id)?.trashed).toBe(true);
    expect(v.app.vault.value).toBeNull();
  });

  it.each(
    ALL.slice(0, -1).flatMap((step) => [false, true].map((answered) => [step, answered] as const)),
  )('goes on after the connection died at "%s" (answered: %s)', async (at, answered) => {
    const line = w.dying(1, answered);
    line.state.armed = false;
    const { v, copyId } = await shared(line);
    const work = deleteHousehold(v, (step) => {
      if (step === at) line.state.armed = true;
    }).catch((error: unknown) => error);
    await w.clock.advance(120_000);
    expect(await work).toBeInstanceOf(Error);
    expect(w.google.files.get(ref.id)?.trashed).toBe(at === 'trash' && answered);
    Object.assign(line.state, { armed: false, dead: false });
    await v.app.auth.renew();
    expect(await v.app.cache.cursor(ref.id)).not.toBeNull();

    await deleteHousehold(v);
    expect(w.google.files.get(ref.id)?.trashed).toBe(true);
    expect(await w.canOpen(w.person('eve'), copyId)).toBe(false);
    expect(await w.canOpen(bob, idOf('will.pdf'))).toBe(false);
    expect(await w.canOpen(carol, idOf('w2.pdf'))).toBe(false);
    expect(w.google.calendars(ann)).toEqual([]);
    expect(v.app.vault.value).toBeNull();
  });

  it('ends what was given in Google Drive itself, to anybody', async () => {
    const { v } = await shared();
    const eve = w.person('eve');
    const google = await w.app(ann);
    const { permissions } = google.drive;
    const notify = false;
    const role = 'reader';
    const [root, will, w2] = [ref.id, idOf('will.pdf'), idOf('w2.pdf')];
    await permissions.create(will, { type: 'anyone', role });
    await permissions.create(root, { type: 'user', role, emailAddress: eve.email, notify });
    await permissions.create(w2, { type: 'user', role, emailAddress: eve.email, notify });
    expect(await w.canOpen(eve, w2)).toBe(true);
    await deleteHousehold(v);
    expect(w.google.files.get(ref.id)?.trashed).toBe(true);
    for (const id of [root, will, w2]) {
      expect(await w.canOpen(eve, id)).toBe(false);
      expect((await permissions.list(id)).map(({ role: is }) => is)).toEqual(['owner']);
    }
  });

  it('stays while somebody has access from a folder around it', async () => {
    const { v } = await shared();
    const outer = await v.app.drive.createFolder({ name: 'Papers', parents: ['root'] });
    await v.app.drive.permissions.create(outer.id, {
      type: 'user',
      role: 'reader',
      emailAddress: w.person('eve').email,
      notify: false,
    });
    await v.app.drive.update(ref.id, { addParents: [outer.id], removeParents: ['root'] });
    await expect(deleteHousehold(v)).rejects.toSatisfy(isFromAround);
    expect(w.google.files.get(ref.id)?.trashed).toBe(false);
  });

  it.each([
    ['a link', (id: string) => id],
    ['a person', () => bob.permissionId],
  ])('stays while Google fails to end the access of %s', async (_, whose) => {
    const { v, copyId } = await shared();
    const part = whose(copyId);
    const isIt = (r: Request) => r.method === 'DELETE' && r.url.includes(part);
    w.google.fail(isIt, new Response('{}', { status: 500 }), 30);
    const work = deleteHousehold(v).catch((error: unknown) => error);
    await w.clock.advance(5 * 60_000);
    expect(await work).toBeInstanceOf(GoogleError);
    expect(w.google.files.get(ref.id)?.trashed).toBe(false);
    expect(v.app.vault.value).toBe(v);
  });

  it('stops while the calendar of this person cannot be deleted', async () => {
    const { v } = await shared();
    w.google.fail((r) => r.url.includes('/calendar/v3/'), new Response('', { status: 403 }), 9);
    await expect(deleteHousehold(v)).rejects.toBeInstanceOf(CalendarStays);
    expect(w.google.files.get(ref.id)?.trashed).toBe(false);
    expect(v.app.vault.value).toBe(v);
  });

  it('ends what others have shared since this device last looked', async () => {
    const { v } = await shared();
    const his = await joined(bob, 'full');
    const { link } = await linkTo(his, 'will.pdf');
    await w.clock.advance(60_000);
    w.google.grant(ann, [link.copyFileId]);
    expect(linksOf(v)).toHaveLength(1);
    await deleteHousehold(v);
    expect(await w.canOpen(w.person('eve'), link.copyFileId)).toBe(false);
  });

  it('says which links and files of others stay, and goes on without them', async () => {
    const { v } = await shared();
    const his = await joined(bob, 'full');
    const { link } = await linkTo(his, 'will.pdf');
    const dest = { to: 'page', pageId: 'will' } as const;
    const file = new File(['x'], 'codicil.pdf');
    const id = await uploadTo(his, dest, file, { source: 'upload' });
    await w.clock.advance(60_000);
    w.google.grant(ann, [id]);
    await v.feed.ingest([id]);
    await v.feed.poll();
    expect(linksOutOfReach(v).map(({ name }) => name)).toEqual(['will.pdf']);
    expect(ownedByOthers(v)).toEqual([{ id, name: 'codicil.pdf', owner: 'Bob Reed' }]);
    await deleteHousehold(v);
    expect(w.google.files.get(ref.id)?.trashed).toBe(true);
    expect(await w.canOpen(w.person('eve'), link.copyFileId)).toBe(true);
  });

  it('leaves the members of a shared drive in it when Google does not let Deedbox end that', async () => {
    const drive = await sharedDrive(w.google, (ann = w.person('boss', { canCreateDrives: true })));
    const app = await w.app(ann);
    ref = await createVault(app, { name: 'Moss household', parentId: drive.folderId });
    const v = await openVault(app, ref);
    await createPage(v, { type: 'legal.will', title: 'Will' });
    await drive.add(bob.email);
    await putMember(v, bob.permissionId, { role: 'full', email: bob.email, name: 'Bob Reed' });
    await deleteHousehold(v);
    expect(w.google.files.get(ref.id)?.trashed).toBe(true);
  });
});

describe('the calendar of another person', () => {
  it.each<[string, (v: OpenVault) => Promise<unknown>]>([
    ['removed', (v) => removeMember(v, bob.permissionId)],
    ['narrowed', (v) => changeMember(v, bob.permissionId, PARTIAL)],
    ['deleted the household', (v) => deleteHousehold(v)],
  ])('is offered for deletion at their next start: %s', async (_, end) => {
    const { v } = await shared();
    const his = await joined(bob, 'full');
    await turnOnCalendar(his);
    await w.clock.advance(60_000);
    expect(await leftCalendars(await w.app(bob))).toEqual([]);
    await end(v);
    await w.clock.advance(60_000);
    // Nobody else can delete it.
    expect(w.google.calendars(bob)).toHaveLength(1);
    expect(await leftCalendars(await w.app(bob))).toEqual([
      { vaultId: ref.id, name: 'Moss household' },
    ]);
  });
});
