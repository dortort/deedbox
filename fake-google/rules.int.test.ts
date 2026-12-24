import { describe, expect, it } from 'vitest';
import {
  CALENDAR,
  DRIVE,
  changesSince,
  createFile,
  createFolder,
  deleteFile,
  getFile,
  listFiles,
  putText,
  readText,
  send,
  share,
  startToken,
  updateFile,
} from './contract/client.ts';
import type { JsonObject } from './schema.ts';
import { sharedDrive, world } from './test/world.ts';

// Rules that the contract suite does not need, because the app meets them only by mistake or late.

async function vault() {
  const w = world();
  const ann = w.person('ann@gmail.com');
  const root = (await createFolder(ann, 'Vault')).body.id as string;
  const file = (await putText(ann, { create: { name: 'deed', parents: [root] } }, 'x')).body
    .id as string;
  return { w, ann, root, file };
}

it('takes no more than 5 MB without an upload session', async () => {
  const { ann, root, file } = await vault();
  const large = 'x'.repeat(5_000_001);
  const refused = [
    await putText(ann, { create: { name: 'large', parents: [root] } }, large),
    await putText(ann, { id: file }, large),
    await send(ann, 'PATCH', `https://www.googleapis.com/upload/drive/v3/files/${file}`, {
      query: { uploadType: 'media' },
      headers: { 'content-type': 'text/plain' },
      body: large,
    }),
  ];
  expect(refused.map(({ status }) => status)).toEqual([413, 413, 413]);
  expect(await readText(ann, file)).toBe('x');
  expect((await putText(ann, { id: file }, 'x'.repeat(4_900_000))).status).toBe(200);
});

const tags = (from: number, count: number) => ({
  appProperties: Object.fromEntries(Array.from({ length: count }, (_, i) => [`k${from + i}`, 'v'])),
});

const user = (emailAddress: string, extra: JsonObject = {}) => ({
  type: 'user',
  role: 'reader',
  emailAddress,
  ...extra,
});

const history = (id: string) => `${DRIVE}/files/${id}/revisions`;

async function calendar() {
  const w = world();
  const ann = w.person('ann@gmail.com');
  const app = { fetch: w.google.fetchFor(ann.user, ['calendar.app.created']) };
  const json = { summary: 'Deedbox', timeZone: 'Europe/Berlin' };
  const { id } = (await send(app, 'POST', `${CALENDAR}/calendars`, { json })).body;
  const url = `${CALENDAR}/calendars/${id}`;
  const insert = (event: JsonObject) =>
    send(app, 'POST', `${url}/events`, { json: { summary: 'x', ...event } });
  const list = async (query: Record<string, string | boolean>) =>
    send(app, 'GET', `${url}/events`, { query });
  return { w, ann, app, url, insert, list };
}

const allDay = (id: string, date: string, end: string, extra: JsonObject = {}) => ({
  id,
  start: { date },
  end: { date: end },
  ...extra,
});

const time = (hour: number) => ({
  dateTime: `2027-01-04T0${hour}:00:00+01:00`,
  timeZone: 'Europe/Berlin',
});

describe('files', () => {
  it('take 30 tags from an app and no more', async () => {
    const { ann, file } = await vault();
    expect((await updateFile(ann, file, tags(0, 30))).status).toBe(200);
    expect((await updateFile(ann, file, tags(30, 1))).status).toBe(400);
  });

  it('go home without a parent, and never move into themselves', async () => {
    const { ann, root, file } = await vault();
    const inner = (await createFolder(ann, 'inner', root)).body.id;
    const own = await updateFile(ann, root, {}, { addParents: inner, removeParents: 'root' });
    expect(own.status).toBe(400);
    expect((await updateFile(ann, file, {}, { addParents: root })).reason).toBe('badRequest');
    expect((await updateFile(ann, file, {}, { removeParents: inner })).status).toBe(404);
    const home = (await updateFile(ann, file, {}, { removeParents: root })).body.parents;
    expect(home).toEqual((await getFile(ann, root)).body.parents);
  });

  it('keep their type unless new content comes', async () => {
    const { ann, root, file } = await vault();
    expect((await updateFile(ann, file, { mimeType: 'image/png' })).reason).toBe(
      'fieldNotWritable',
    );
    expect((await putText(ann, { id: root }, 'x')).status).toBe(400);
    const pointer = { mimeType: 'application/vnd.google-apps.shortcut', name: 's' };
    expect((await createFile(ann, pointer)).status).toBe(400);
    const { body } = await createFile(ann, { ...pointer, shortcutDetails: { targetId: file } });
    const twice = { ...pointer, shortcutDetails: { targetId: body.id } };
    expect((await createFile(ann, twice)).status).toBe(400);
  });

  it('answer 416 for a range behind the end', async () => {
    const { ann, file } = await vault();
    const reply = await send(ann, 'GET', `${DRIVE}/files/${file}`, {
      query: { alt: 'media' },
      headers: { range: 'bytes=5-' },
    });
    expect(reply.status).toBe(416);
    expect(reply.headers.get('content-range')).toBe('bytes */1');
  });

  it('give app data only to the app and person that wrote it, with its scope', async () => {
    const { w, ann } = await vault();
    const parents = ['appDataFolder'];
    const { id } = (await putText(ann, { create: { name: 'prefs.json', parents } }, '{}')).body;
    const elsewhere = { fetch: w.google.fetchFor(ann.user, undefined, 'elsewhere') };
    expect((await getFile(elsewhere, id)).status).toBe(404);
    expect((await getFile(ann.all, id)).status).toBe(404);
    const without = { fetch: w.google.fetchFor(ann.user, ['drive.file']) };
    expect((await createFile(without, { name: 'x', parents })).status).toBe(403);
    expect(await readText(ann, id)).toBe('{}');
  });
});

describe('files.list', () => {
  it.each([
    [{ supportsAllDrives: false }, 'supportsAllDrives'],
    [{ corpora: 'allDrives', includeItemsFromAllDrives: false }, 'includeItemsFromAllDrives'],
    [{ corpora: 'drive' }, 'corpora'],
    [{ corpora: 'elsewhere' }, 'corpora'],
    [{ orderBy: 'colour' }, 'orderBy'],
  ])('refuses %j', async (query, location) => {
    const { ann } = await vault();
    const { status, body } = await listFiles(ann, `name='deed'`, query);
    expect(status).toBe(400);
    expect(body.error.errors[0].location).toBe(location);
  });

  it('sorts by folder and by natural name', async () => {
    const { ann, root } = await vault();
    for (const name of ['Scan 10', 'Scan 9']) await createFile(ann, { name, parents: [root] });
    await createFolder(ann, 'Z', root);
    const query = { orderBy: 'folder,name_natural desc', fields: 'files/name' };
    const { files } = (await listFiles(ann, `'${root}' in parents`, query)).body;
    expect(files.map((f: { name: string }) => f.name)).toEqual(['Z', 'Scan 10', 'Scan 9', 'deed']);
  });
});

describe('permissions', () => {
  it('refuse grants that make no sense', async () => {
    const { w, ann, file } = await vault();
    w.person('bob@gmail.com');
    expect((await share(ann, file, { type: 'user', role: 'reader' })).status).toBe(400);
    expect((await share(ann, file, user('bob@gmail.com', { role: 'boss' }))).status).toBe(400);
    expect((await share(ann, file, user(ann.email))).reason).toBe('invalidSharingRequest');
  });

  it('are read and changed one by one', async () => {
    const { w, ann, file } = await vault();
    const bob = w.person('bob@gmail.com', { name: 'Bob' });
    await share(ann, file, user(bob.email));
    const url = `${DRIVE}/files/${file}/permissions/${bob.id}`;
    const query = { fields: 'id,role,displayName' };
    expect((await send(ann, 'GET', url, { query })).body).toEqual({
      id: bob.id,
      role: 'reader',
      displayName: 'Bob',
    });
    const patch = (json: JsonObject) => send(ann, 'PATCH', url, { json });
    expect((await patch({ role: 'writer' })).body.role).toBe('writer');
    expect((await patch({ role: 'writer', expirationTime: null })).status).toBe(400);
    expect((await patch({ role: 'owner' })).status).toBe(403);
    const missing = `${DRIVE}/files/${file}/permissions/1`;
    expect((await send(ann, 'GET', missing)).status).toBe(404);
  });
});

describe('revisions', () => {
  it('exist for files with content only', async () => {
    const { ann, root, file } = await vault();
    expect((await send(ann, 'GET', history(root))).reason).toBe('revisionsNotSupported');
    const head = await send(ann, 'GET', `${history(file)}/head`, { query: { fields: 'id,size' } });
    expect(head.body).toEqual({ id: (await getFile(ann, file)).body.headRevisionId, size: '1' });
    expect((await send(ann, 'GET', `${history(file)}/none`)).status).toBe(404);
  });
});

describe('drives', () => {
  it('are listed, renamed and deleted once empty', async () => {
    const w = world();
    const olga = w.person('olga@example.com', { canCreateDrives: true });
    const id = await sharedDrive(olga);
    const { drives } = (await send(olga.all, 'GET', `${DRIVE}/drives`)).body;
    expect(drives).toMatchObject([{ id, name: 'Household' }]);
    const url = `${DRIVE}/drives/${id}`;
    await send(olga.all, 'PATCH', url, { json: { name: 'Home' } });
    expect((await send(olga.all, 'GET', url)).body.name).toBe('Home');
    const file = (await createFile(olga.all, { name: 'a', parents: [id] })).body.id;
    expect((await send(olga.all, 'DELETE', url)).reason).toBe('cannotDeleteTeamDriveWithItems');
    await deleteFile(olga.all, file);
    const token = await startToken(olga.all);
    expect((await send(olga.all, 'DELETE', url)).status).toBe(204);
    expect((await send(olga.all, 'GET', url)).status).toBe(404);
    expect((await changesSince(olga.all, token)).changes).toEqual([
      { changeType: 'drive', removed: true, driveId: id },
    ]);
  });

  it('are created once for each request ID', async () => {
    const w = world();
    const olga = w.person('olga@example.com', { canCreateDrives: true });
    const o = { query: { requestId: 'r' }, json: { name: 'D' } };
    expect((await send(olga.all, 'POST', `${DRIVE}/drives`, o)).status).toBe(200);
    expect((await send(olga.all, 'POST', `${DRIVE}/drives`, o)).status).toBe(409);
  });
});

describe('Calendar', () => {
  it('lists calendars for a token that may see them all', async () => {
    const { w, ann, app, url } = await calendar();
    await send(app, 'PATCH', url, { json: { summary: 'Papers' } });
    const full = { fetch: w.google.fetchFor(ann.user, ['calendar']) };
    const { items } = (await send(full, 'GET', `${CALENDAR}/users/me/calendarList`)).body;
    expect(items.map((c: { summary: string }) => c.summary)).toEqual([ann.email, 'Papers']);
    const primary = `${CALENDAR}/calendars/primary`;
    expect((await send(full, 'DELETE', primary)).reason).toBe('cannotDeletePrimaryCalendar');
  });

  it('lists the instances of a series inside a window, in order', async () => {
    const { insert, list } = await calendar();
    const recurrence = ['RRULE:FREQ=WEEKLY'];
    await insert(allDay('series', '2027-01-04', '2027-01-05', { recurrence }));
    await insert(allDay('single', '2027-01-20', '2027-01-21'));
    const window = { timeMin: '2027-01-11T12:00:00Z', timeMax: '2027-01-26T00:00:00Z' };
    const flat = await list({ ...window, singleEvents: true, orderBy: 'startTime' });
    expect(flat.body.items.map((e: { id: string }) => e.id)).toEqual([
      'series_20270111',
      'series_20270118',
      'single',
      'series_20270125',
    ]);
    expect((await list(window)).body.items).toHaveLength(2);
    expect((await list({ orderBy: 'startTime' })).status).toBe(400);
    expect((await list({ timeMin: '2027-01-11' })).status).toBe(400);
  });

  it('shows cancelled events only on request', async () => {
    const { app, url, insert, list } = await calendar();
    await insert(allDay('gone1', '2027-01-04', '2027-01-05'));
    await send(app, 'DELETE', `${url}/events/gone1`);
    expect((await list({})).body.items).toEqual([]);
    expect((await list({ showDeleted: true })).body.items).toMatchObject([
      { id: 'gone1', status: 'cancelled' },
    ]);
  });

  it('keeps the time of day of a timed series', async () => {
    const { app, url, insert } = await calendar();
    const event = { id: 'timed', start: time(8), end: time(9), recurrence: ['RRULE:FREQ=DAILY'] };
    expect((await insert(event)).status).toBe(200);
    const { items } = (await send(app, 'GET', `${url}/events/timed/instances`)).body;
    expect(items[1]).toMatchObject({
      id: 'timed_20270105T070000Z',
      start: { dateTime: '2027-01-05T08:00:00+01:00' },
      recurringEventId: 'timed',
    });
  });

  it.each<[string, JsonObject]>([
    ['a time without a date', { start: {}, end: { date: '2027-01-01' } }],
    [
      'an all-day start with a timed end',
      { start: { date: '2027-01-01' }, end: { dateTime: '2027-01-02T00:00:00Z' } },
    ],
    [
      'default and own reminders together',
      {
        start: { date: '2027-01-01' },
        end: { date: '2027-01-02' },
        reminders: { useDefault: true, overrides: [{ method: 'popup', minutes: 1 }] },
      },
    ],
  ])('refuses %s', async (_, event) => {
    const { insert } = await calendar();
    expect((await insert(event)).status).toBe(400);
  });

  it('refuses an unknown time zone', async () => {
    const { app } = await calendar();
    const json = { summary: 'x', timeZone: 'Mars/Base' };
    expect((await send(app, 'POST', `${CALENDAR}/calendars`, { json })).status).toBe(400);
  });
});
