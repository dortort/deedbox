import { FakeGoogle } from '@deedbox/fake-google';
import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDevice } from '../../test/device.ts';
import type { Device, DeviceOptions } from '../../test/device.ts';
import type { Json } from '../core/json.ts';
import { deferred, testClock, testLocks } from '../core/testing.ts';
import type { NewItem } from '../google/drive.ts';
import { createDocs } from './docs.ts';
import { createFeed } from './feed.ts';
import { createLog } from './log.ts';
import { itemsSignal } from './testing.ts';

const MINUTE = 60_000;
const MIME = 'application/vnd.deedbox.page+json';

let clock = testClock();
let google = new FakeGoogle({ now: () => clock.now() });
let ann: FakeUser;
let bob: FakeUser;
let vault = '';
let page = '';
beforeEach(async () => {
  clock = testClock();
  google = new FakeGoogle({ now: () => clock.now() });
  ann = google.user('ann@example.com');
  bob = google.user('bob@example.com');
  const { drive } = await openDevice(google, ann, { clock });
  [vault = '', page = ''] = await drive.ids(2);
  await drive.createFolder({ id: vault, name: 'Home', parents: ['root'], ...tags('vault') });
  await drive.createText({ id: page, ...record() }, '{"schema":1}');
  await share(vault);
  google.grant(bob, [vault, page]);
});

const tags = (kind: string) => ({ appProperties: { 'vf.kind': kind, 'vf.vault': vault } });
const record = (): NewItem => ({
  name: 'page.json',
  parents: [vault],
  mimeType: MIME,
  ...tags('record'),
});

async function share(id: string): Promise<void> {
  const { drive } = await openDevice(google, ann, { clock });
  const permission = { type: 'user', role: 'writer', emailAddress: bob.email } as const;
  await drive.permissions.create(id, permission);
}

async function tab(user: FakeUser, o: Partial<DeviceOptions> = {}) {
  const device = await openDevice(google, user, { clock, ...o });
  const items = itemsSignal();
  const role = user === ann ? ('owner' as const) : ('full' as const);
  const feed = createFeed(device, { id: vault, name: 'Home', driveId: null, role }, items);
  const docs = createDocs(device, vault, items);
  const set = (key: string, v: Json) =>
    docs.edit({ fileId: page }, (e) => e.set(['fields', key], v));
  return { ...device, items, feed, docs, set };
}

async function stored(
  device: Device,
  id = page,
): Promise<{ fields?: Record<string, { v: Json }> }> {
  return JSON.parse(await (await device.drive.content(id)).text());
}

function valuesOf(doc: { fields?: Record<string, { v: Json }> } = {}): Record<string, Json> {
  return Object.fromEntries(Object.entries(doc.fields ?? {}).map(([key, { v }]) => [key, v]));
}

describe('docs', () => {
  it('three clients that write over each other lose nothing', async () => {
    let quiet = false;
    const racer = await tab(bob);
    const mine = await tab(ann, {
      async before(r) {
        // Bob saves between our read and our upload, every time.
        if (quiet || r.method !== 'PATCH') return;
        await racer.set(`bob-${clock.now()}`, 1);
        await racer.docs.flush();
      },
    });
    const third = await tab(ann);
    await Promise.all([mine.set('a', 1), third.set('b', 2)]);
    await clock.advance(MINUTE);
    quiet = true;
    await clock.advance(4 * MINUTE);
    expect(valuesOf(await stored(mine))).toMatchObject({ a: 1, b: 2 });
    for (const { cache } of [racer, mine, third]) expect(await cache.outbox(vault)).toEqual([]);
  });

  it('an upload that had to wait for a sign-in does not bring old content back', async () => {
    const [theirs, mine] = [await tab(bob), await tab(ann)];
    google.fail((r) => r.method === 'PATCH', new Response('{}', { status: 401 }));
    await theirs.set('notes', 'bob');
    await clock.advance(0);
    expect(theirs.auth.state.value.status).toBe('expired');
    expect(await theirs.locks.run(`doc:${page}`, async () => 'free', { ifAvailable: true })).toBe(
      'free',
    );
    await mine.set('colour', 'red');
    await clock.advance(70_000);
    expect(await mine.cache.outbox(vault)).toEqual([]);
    await theirs.auth.renew();
    await clock.advance(3 * MINUTE);
    expect(valuesOf(await stored(mine))).toEqual({ notes: 'bob', colour: 'red' });
  });

  it('an upload that Drive asks to repeat is merged again first', async () => {
    const [theirs, mine] = [await tab(bob), await tab(ann)];
    google.fail((r) => r.method === 'PATCH', new Response('{}', { status: 503 }));
    await theirs.set('notes', 'bob');
    await clock.advance(0);
    await mine.set('colour', 'red');
    await clock.advance(5000);
    expect(valuesOf(await stored(mine))).toEqual({ notes: 'bob', colour: 'red' });
  });

  it('an upload is given up before anybody stops looking out for it', async () => {
    let isHeld = true;
    const theirs = await tab(bob, {
      async before(r) {
        if (!isHeld || r.method !== 'PATCH') return;
        isHeld = false;
        await clock.sleep(80_000);
        r.signal.throwIfAborted();
      },
    });
    const mine = await tab(ann);
    await theirs.set('notes', 'bob');
    await clock.advance(0);
    await mine.set('colour', 'red');
    await clock.advance(5 * MINUTE);
    expect(valuesOf(await stored(mine))).toEqual({ notes: 'bob', colour: 'red' });
    expect(await theirs.cache.outbox(vault)).toEqual([]);
  });

  it('the outbox survives a restart', async () => {
    const name = 'restart';
    let online = true;
    const first = await tab(ann, {
      name,
      before() {
        if (!online) throw new TypeError('fetch failed');
      },
    });
    online = false;
    await first.set('a', 1);
    await clock.advance(0);
    expect(first.docs.state(page).value).toBe('waiting');
    expect(valuesOf(await stored(await tab(bob)))).toEqual({});
    const next = await tab(ann, { name });
    await next.docs.flush();
    expect(valuesOf(await stored(next))).toEqual({ a: 1 });
  });

  it('settled resolves a minute after the upload, with the winning value in place', async () => {
    const [mine, theirs] = [await tab(ann), await tab(bob)];
    await mine.set('folder', 'ann');
    await clock.advance(1000);
    await theirs.set('folder', 'bob');
    let done = false;
    void mine.docs.settled(page).then(() => (done = true));
    await clock.advance(30_000);
    expect(done).toBe(false);
    await clock.advance(2 * MINUTE);
    expect(done).toBe(true);
    await mine.feed.poll();
    expect(valuesOf(mine.docs.get(page))).toEqual({ folder: 'bob' });
  });

  it('two people who create one ID share one file', async () => {
    const [mine, again] = [await tab(ann), await tab(ann)];
    const [id = ''] = await mine.drive.ids(1);
    const ref = { fileId: id, create: record(), base: { kind: 'page' } };
    await Promise.all([
      mine.docs.edit(ref, (e) => e.set(['fields', 'a'], 1)),
      again.docs.edit(ref, (e) => e.set(['fields', 'b'], 2)),
    ]);
    await clock.advance(3 * MINUTE);
    expect(valuesOf(await stored(mine, id))).toEqual({ a: 1, b: 2 });
  });
});

describe('feed', () => {
  it('rebuilds, follows changes of others and evicts what they trash or unshare', async () => {
    const [mine, theirs] = [await tab(ann), await tab(bob)];
    await Promise.all([mine.feed.rebuild(), theirs.feed.rebuild()]);
    expect([...theirs.items.value.keys()].toSorted()).toEqual([page, vault].toSorted());
    await mine.set('a', 1);
    await clock.advance(0);
    await theirs.feed.poll();
    expect(valuesOf(theirs.docs.get(page))).toEqual({ a: 1 });

    await mine.drive.update(page, { trashed: true });
    await theirs.feed.poll();
    expect(theirs.items.value.has(page)).toBe(false);
    await mine.drive.permissions.delete(vault, bob.permissionId);
    await theirs.feed.poll();
    expect(theirs.items.value.size).toBe(0);
    expect(await theirs.cache.loadVault(vault)).toEqual([]);
  });

  it('a file made between the token and the listing is there once', async () => {
    const other = await openDevice(google, ann, { clock });
    let made = '';
    const mine = await tab(ann, {
      async before(r) {
        if (made || !new URL(r.url).searchParams.has('q')) return;
        made = 'soon';
        made = (await other.drive.createText(record(), '{"schema":1}')).id;
      },
    });
    await mine.feed.rebuild();
    expect(mine.items.value.has(made)).toBe(true);
  });

  it('rebuilds when Drive refuses the cursor', async () => {
    const mine = await tab(ann);
    await mine.cache.apply(vault, {
      put: [],
      remove: [],
      cursor: 'not-a-token',
      rebuiltAt: new Date(clock.now()).toISOString(),
    });
    await mine.feed.poll();
    expect(mine.items.value.has(page)).toBe(true);
    expect((await mine.cache.cursor(vault))?.token).not.toBe('not-a-token');
  });

  it('a file of another person appears once it is granted and ingested', async () => {
    const [mine, theirs] = [await tab(ann), await tab(bob)];
    const { id } = await mine.drive.createText(record(), '{"schema":1}');
    await theirs.feed.rebuild();
    expect(await theirs.feed.ingest([id])).toEqual({ found: [], missing: [id] });
    google.grant(bob, [id]);
    expect(await theirs.feed.ingest([id])).toEqual({ found: [id], missing: [] });
    expect(theirs.items.value.has(id)).toBe(true);
  });

  it('two tabs share one fetch', async () => {
    const shared = { name: 'two-tabs', locks: testLocks() };
    const [one, two] = [await tab(ann, shared), await tab(ann, shared)];
    await Promise.all([one.feed.poll(), two.feed.poll()]);
    await clock.advance(0);
    expect(one.items.value.has(page)).toBe(true);
    expect(two.items.value.has(page)).toBe(true);
  });
});

const event = (id: string, title = '') => ({
  id,
  t: new Date(clock.now()).toISOString(),
  by: ann.permissionId,
  type: 'page.update',
  title,
});
const activityFile = (): NewItem => ({
  name: 'ann.jsonl',
  parents: [vault],
  mimeType: 'application/x-ndjson',
  ...tags('activity'),
});

describe('log', () => {
  it('two devices of one person make one history', async () => {
    const [phone, laptop] = [await tab(ann), await tab(ann)];
    const [fileId = ''] = await phone.drive.ids(1);
    const options = { fileId, create: activityFile(), vaultId: vault, space: 'drive' } as const;
    const logs = [createLog(phone, options), createLog(laptop, options)];
    await logs[0]?.append(event('1'));
    await logs[1]?.append(event('2'));
    await clock.advance(5 * MINUTE);
    const found = await logs[0]?.read();
    expect(found?.map(({ id }) => id)).toEqual(['1', '2']);
    expect(await laptop.cache.events(vault)).toEqual([]);
  });

  it('keeps what another device adds while the older half is archived', async () => {
    const laptop = await tab(ann);
    let isArchiving = false;
    const held = deferred();
    const phone = await tab(ann, {
      async before(r) {
        if (!isArchiving || r.method !== 'POST') return;
        isArchiving = false;
        await createLog(laptop, options).append(event('late'));
        held.resolve();
        await clock.sleep(11_000);
      },
    });
    const [fileId = ''] = await phone.drive.ids(1);
    await phone.drive.createText({ id: fileId, ...activityFile() }, '');
    const options = { fileId, vaultId: vault, space: 'drive' } as const;
    const events = Array.from({ length: 30 }, (_, i) => event(`0${i}`, 'x'.repeat(20_000)));
    await phone.cache.apply(vault, { put: [], remove: [], events });
    isArchiving = true;
    const flushed = createLog(phone, options).flush();
    await held.promise;
    await clock.advance(12_000);
    await flushed;
    const read = (file?: { content?: Uint8Array | null }) =>
      new TextDecoder().decode(file?.content ?? undefined);
    expect(read(google.files.get(fileId))).toContain('"late"');
    const files = [...google.files.values()].filter(({ name }) => name.endsWith('ann.jsonl'));
    const ids = files.flatMap((file) => read(file).match(/"id":"[^"]*"/g) ?? []);
    expect(new Set(ids).size).toBe(31);
  });

  it('archives the older half at 512 KB', async () => {
    const mine = await tab(ann);
    const [fileId = ''] = await mine.drive.ids(1);
    const log = createLog(mine, { fileId, create: activityFile(), vaultId: vault, space: 'drive' });
    const events = Array.from({ length: 30 }, (_, i) =>
      event(String(i).padStart(2, '0'), 'x'.repeat(20_000)),
    );
    await mine.cache.apply(vault, { put: [], remove: [], events });
    await log.flush();
    const names = [...google.files.values()].map(({ name }) => name);
    expect(names).toContain('2027-01.ann.jsonl');
    await clock.advance(MINUTE);
    expect(await mine.cache.events(vault)).toEqual([]);
    expect(await log.read()).toHaveLength(15);
  });
});
