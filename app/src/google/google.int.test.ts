import { FakeGoogle } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDevice } from '../../test/device.ts';
import { testClock } from '../core/testing.ts';
import { replaceFile, uploadFile } from './upload.ts';

let clock = testClock();
let google = new FakeGoogle({ now: () => clock.now() });
beforeEach(() => {
  clock = testClock();
  google = new FakeGoogle({ now: () => clock.now() });
});

const person = (email: string) => openDevice(google, google.user(email), { clock });
const FILE = new File(['0123456789'], 'scan.pdf', { type: 'application/pdf' });

async function idsOf(items: AsyncIterable<{ id: string }>): Promise<string[]> {
  const ids: string[] = [];
  for await (const { id } of items) ids.push(id);
  return ids.toSorted();
}

describe('drive', () => {
  it('creates, reads, replaces, moves and lists', async () => {
    const { drive } = await person('ann@example.com');
    const [folder = '', other = '', doc = ''] = await drive.ids(3);
    await drive.createFolder({ id: folder, name: 'Folder', parents: ['root'] });
    await drive.createFolder({ id: other, name: 'Other', parents: ['root'] });
    const made = await drive.createText(
      {
        id: doc,
        name: 'page.json',
        parents: [folder],
        mimeType: 'application/vnd.deedbox.page+json',
        appProperties: { 'vf.vault': folder },
      },
      '{"a":"é"}',
    );
    expect(made).toMatchObject({ id: doc, parents: [folder], trashed: false });
    expect(await (await drive.content(doc)).text()).toBe('{"a":"é"}');

    const replaced = await drive.replaceText(doc, '{}', made.mimeType);
    expect(replaced.headRevisionId).not.toBe(made.headRevisionId);
    expect(replaced).toMatchObject({ mimeType: made.mimeType, name: 'page.json' });
    expect(await drive.revisions(doc)).toHaveLength(2);

    await drive.update(doc, { addParents: [other], removeParents: [folder] });
    expect((await drive.get(doc)).parents).toEqual([other]);
    const tagged = `appProperties has { key='vf.vault' and value='${folder}' }`;
    expect(await idsOf(drive.list(tagged))).toEqual([doc]);
    await drive.update(doc, { trashed: true });
    expect(await idsOf(drive.list(tagged))).toEqual([]);
  });

  it('a repeated create returns the first file unchanged', async () => {
    const { drive } = await person('ann@example.com');
    const [id = ''] = await drive.ids(1);
    const item = { id, name: 'a', parents: ['root'], mimeType: 'text/plain' };
    await drive.createText(item, 'first');
    expect(await drive.createText(item, 'second')).toMatchObject({ id });
    expect(await (await drive.content(id)).text()).toBe('first');
    expect(google.files.size).toBe(1);
  });

  it('documents of any size are saved', async () => {
    const { drive } = await person('ann@example.com');
    const [id = ''] = await drive.ids(1);
    const text = (letter: string) => JSON.stringify({ notes: letter.repeat(3_000_000) });
    const mimeType = 'application/json';
    const inTime = { deadline: clock.now() + 30_000 };
    const create = { id, name: 'page.json', parents: ['root'], mimeType };
    expect(await drive.createText(create, text('é'), inTime)).toMatchObject({ id, mimeType });
    expect(await (await drive.content(id)).text()).toBe(text('é'));
    const rest = await drive.read(id, { from: 6_000_008 });
    expect(rest.status).toBe(206);
    expect(await rest.text()).toBe('é"}');
    await drive.replaceText(id, text('ü'), mimeType, inTime);
    expect(await (await drive.content(id)).text()).toBe(text('ü'));
  });

  it('a file of somebody else is out of reach until it is shared and granted', async () => {
    const ann = await person('ann@example.com');
    const bobUser = google.user('bob@example.com');
    const bob = await openDevice(google, bobUser, { clock });
    const { id } = await ann.drive.createText({ name: 'a', parents: ['root'] }, 'x');
    await expect(bob.drive.get(id)).rejects.toMatchObject({ kind: 'no-access' });
    const permission = await ann.drive.permissions.create(id, {
      type: 'user',
      role: 'reader',
      emailAddress: 'bob@example.com',
      emailMessage: 'hello',
    });
    expect(permission).toMatchObject({
      id: bobUser.permissionId,
      role: 'reader',
      inherited: false,
    });
    expect(google.outbox).toMatchObject([{ to: 'bob@example.com', fileId: id, message: 'hello' }]);
    google.grant(bobUser, [id]);
    expect((await bob.drive.get(id)).capabilities.canEdit).toBe(false);
    await ann.drive.permissions.delete(id, permission.id);
    await expect(bob.drive.get(id)).rejects.toMatchObject({ kind: 'no-access' });
  });

  it('sets and clears an expiry for a work account', async () => {
    const user = google.user('ann@work.example', { workspace: true });
    google.user('bob@example.com');
    const { drive } = await openDevice(google, user, { clock });
    const { id } = await drive.createText({ name: 'a', parents: ['root'] }, 'x');
    const expirationTime = new Date(clock.now() + 86_400_000).toISOString();
    const made = await drive.permissions.create(id, {
      type: 'user',
      role: 'reader',
      emailAddress: 'bob@example.com',
      expirationTime,
    });
    expect(made.expirationTime).toBe(expirationTime);
    await drive.permissions.update(id, made.id, { role: 'reader', expirationTime: null });
    const found = await drive.permissions.list(id);
    expect(found.find((p) => p.id === made.id)).not.toHaveProperty('expirationTime');
  });

  it('app data stays with its person and out of ordinary lists', async () => {
    const [ann, bob] = [await person('ann@example.com'), await person('bob@example.com')];
    const [id = ''] = await ann.drive.ids(1, 'appDataFolder');
    await ann.drive.createText({ id, name: 'prefs.json', parents: ['appDataFolder'] }, '{}');
    expect(await idsOf(ann.drive.list('', { space: 'appDataFolder' }))).toEqual([id]);
    expect(await idsOf(ann.drive.list(''))).toEqual([]);
    expect(await idsOf(bob.drive.list('', { space: 'appDataFolder' }))).toEqual([]);
    await ann.drive.delete(id);
    await expect(ann.drive.get(id)).rejects.toMatchObject({ kind: 'no-access' });
  });
});

describe('uploads', () => {
  it('stores the bytes, and new content under the same ID', async () => {
    const { drive, upload } = await person('ann@example.com');
    const item = await uploadFile(upload, { name: 'Passport.pdf', parents: ['root'] }, FILE, {});
    expect(item).toMatchObject({ size: '10', originalFilename: 'scan.pdf', name: 'Passport.pdf' });
    expect(await (await drive.content(item.id)).text()).toBe('0123456789');
    const next = new File(['new'], 'v2.pdf', { type: 'application/pdf' });
    const replaced = await replaceFile(upload, item.id, next, {});
    expect(replaced).toMatchObject({ id: item.id, name: 'Passport.pdf', size: '3' });
    expect(replaced.headRevisionId).not.toBe(item.headRevisionId);
  });

  it('survives a lost connection without a second file', async () => {
    const { drive, upload } = await person('ann@example.com');
    const [id = ''] = await drive.ids(1);
    google.fail((r) => r.method === 'PUT', 'network', 1);
    const done = uploadFile(upload, { id, name: 'a.pdf', parents: ['root'] }, FILE, {});
    await clock.advance(60_000);
    expect(await done).toMatchObject({ id, size: '10' });
    expect(google.files.size).toBe(1);
  });
});

describe('tokens', () => {
  it('requests that meet an expired token wait for the renewal and run once each', async () => {
    const user = google.user('ann@example.com');
    const { drive, auth } = await openDevice(google, user, { clock });
    google.expireTokens(user);
    const made = Array.from({ length: 8 }, (_, i) =>
      drive.createText({ name: `f${i}`, parents: ['root'] }, 'x'),
    );
    await clock.advance(0);
    expect(auth.state.value.status).toBe('expired');
    await auth.renew();
    await Promise.all(made);
    expect(google.files.size).toBe(8);
  });

  it('disconnect is confirmed by a refused token', async () => {
    const device = await person('ann@example.com');
    expect(await device.auth.disconnect()).toBe('revoked');
    expect(await device.cache.session.get()).toBeNull();
  });

  it('disconnect stays unconfirmed when the revoke request was blocked, and still wipes', async () => {
    const user = google.user('ann@example.com');
    const device = await openDevice(google, user, { clock, blockRevoke: true });
    const done = device.auth.disconnect();
    await clock.advance(10_000);
    expect(await done).toBe('unconfirmed');
    expect(await device.cache.session.get()).toBeNull();
    expect(device.auth.state.value.status).toBe('signed-out');
  });
});
