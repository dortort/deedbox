import { FakeGoogle } from '@deedbox/fake-google';
import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDevice } from '../../test/device.ts';
import type { DeviceOptions } from '../../test/device.ts';
import type { Json } from '../core/json.ts';
import { testClock } from '../core/testing.ts';
import { openDb } from '../store/db.ts';
import type { PrefsDoc } from './formats.ts';
import { createPrivateStore } from './privateStore.ts';
import type { PrivateStore } from './privateStore.ts';

const MINUTE = 60_000;

let clock = testClock();
let google: FakeGoogle;
let ann: FakeUser;
let bob: FakeUser;
beforeEach(() => {
  clock = testClock();
  google = new FakeGoogle({ now: () => clock.now() });
  ann = google.user('ann@example.com');
  bob = google.user('bob@example.com');
});

async function open(user: FakeUser, o: Partial<DeviceOptions> = {}) {
  const device = await openDevice(google, user, { clock, ...o });
  return { ...device, store: createPrivateStore(device) };
}

const prefs = (store: PrivateStore) => store.doc<PrefsDoc>('prefs.json');
const theme = (store: PrivateStore) => prefs(store).value.value?.ui?.['theme']?.v;
const setTheme = (store: PrivateStore, v: Json, key = 'theme') =>
  prefs(store).edit((e) => e.set(['ui', key], v));
const stored = () => [...google.files.values()].filter(({ space }) => space === 'appDataFolder');

describe('documents', () => {
  it('are made on the first edit and follow the person to another device', async () => {
    const phone = await open(ann);
    expect(await prefs(phone.store).load()).toBeUndefined();
    await setTheme(phone.store, 'dark');
    expect(theme(phone.store)).toBe('dark');
    await clock.advance(0);
    expect(stored().map(({ name }) => name)).toEqual(['prefs.json']);
    const laptop = await open(ann);
    expect(theme(laptop.store)).toBeUndefined();
    expect(await prefs(laptop.store).load()).toMatchObject({ schema: 1, kind: 'prefs' });
    expect(theme(laptop.store)).toBe('dark');
    await setTheme(laptop.store, 'light');
    await clock.advance(0);
    await prefs(phone.store).load();
    expect(theme(phone.store)).toBe('light');
    expect(stored()).toHaveLength(1);
  });

  it('two first edits at once make one file', async () => {
    const { store } = await open(ann);
    await Promise.all([setTheme(store, 'dark'), setTheme(store, 'de', 'locale')]);
    await clock.advance(0);
    expect(stored()).toHaveLength(1);
    expect(prefs(store).value.value?.ui).toMatchObject({
      theme: { v: 'dark' },
      locale: { v: 'de' },
    });
  });

  it('two devices that both made the first copy read as one', async () => {
    const [phone, laptop] = [await open(ann), await open(ann)];
    await prefs(phone.store).load();
    // Neither sees the file of the other in time.
    google.fail(
      (r) => r.method === 'GET' && r.url.includes('spaces=appDataFolder'),
      Response.json({ files: [] }),
      2,
    );
    await setTheme(phone.store, 'dark');
    await setTheme(laptop.store, 'de', 'locale');
    await clock.advance(0);
    expect(stored()).toHaveLength(2);
    for (const { store } of [phone, laptop]) {
      expect((await prefs(store).load())?.ui).toMatchObject({
        theme: { v: 'dark' },
        locale: { v: 'de' },
      });
    }
    await clock.advance(1000);
    await setTheme(laptop.store, 'light');
    await clock.advance(0);
    await prefs(phone.store).load();
    expect(theme(phone.store)).toBe('light');
  });

  it('a setting can be put back to what the older of two copies holds', async () => {
    const [phone, laptop] = [await open(ann), await open(ann)];
    google.fail(
      (r) => r.method === 'GET' && r.url.includes('spaces=appDataFolder'),
      Response.json({ files: [] }),
      2,
    );
    await setTheme(phone.store, 'dark');
    await clock.advance(1000);
    await setTheme(laptop.store, 'light');
    await clock.advance(0);
    expect(stored()).toHaveLength(2);
    expect((await prefs(phone.store).load())?.ui?.['theme']?.v).toBe('light');
    await setTheme(phone.store, 'dark');
    expect(theme(phone.store)).toBe('dark');
    await clock.advance(5 * MINUTE);
    for (const { store } of [phone, laptop, await open(ann)]) {
      expect((await prefs(store).load())?.ui?.['theme']?.v).toBe('dark');
    }
  });

  it('an edit that an earlier tab could not send is sent by the next one', async () => {
    const o = { name: 'left-behind' };
    let isOnline = true;
    const first = await open(ann, {
      ...o,
      before() {
        if (!isOnline) throw new TypeError('fetch failed');
      },
    });
    const title = (store: PrivateStore, v: string) =>
      store.doc('chat-1.json').edit((e) => e.set(['title'], v));
    await title(first.store, 'one');
    await first.store.log('views.jsonl').append({ id: 'a', t: '2027', by: 'ann', type: 'view' });
    await clock.advance(2 * MINUTE);
    isOnline = false;
    await title(first.store, 'two');
    await first.store.log('views.jsonl').append({ id: 'b', t: '2027', by: 'ann', type: 'view' });
    await clock.advance(MINUTE);
    const next = await open(ann, o);
    await clock.advance(0);
    const texts = stored().map(({ content }) => new TextDecoder().decode(content));
    expect(texts).toEqual([expect.stringContaining('two'), expect.stringContaining('"id":"b"')]);
    await clock.advance(2 * MINUTE);
    expect(await next.cache.outbox('private')).toEqual([]);
    expect(await next.cache.events('private/views.jsonl')).toEqual([]);
  });

  it('open from the cache without a sign-in, and keep an edit until there is one', async () => {
    const name = 'expired';
    const first = await open(ann, { name });
    await setTheme(first.store, 'dark');
    await clock.advance(2 * MINUTE);
    const next = await open(ann, { name });
    await clock.advance(60 * MINUTE);
    expect(next.auth.state.value.status).toBe('expired');
    expect((await prefs(next.store).load())?.ui?.['theme']?.v).toBe('dark');
    await setTheme(next.store, 'light');
    expect(theme(next.store)).toBe('light');
    await next.auth.renew();
    await clock.advance(0);
    const other = await open(ann);
    await prefs(other.store).load();
    expect(theme(other.store)).toBe('light');
  });

  it('load falls back to the cache without a network, and reports it without a cache', async () => {
    const { store } = await open(ann);
    await setTheme(store, 'dark');
    await clock.advance(0);
    const lost = (r: Request) => r.url.includes('/drive/v3/files');
    google.fail(lost, 'network', 2);
    expect((await prefs(store).load())?.ui?.['theme']?.v).toBe('dark');
    await expect((await open(ann)).store.doc('ai.json').load()).rejects.toMatchObject({
      kind: 'offline',
    });
  });

  it('drops a file that another device removed', async () => {
    const [phone, laptop] = [await open(ann), await open(ann)];
    await setTheme(phone.store, 'dark');
    await clock.advance(2 * MINUTE);
    await prefs(laptop.store).load();
    await laptop.store.remove('prefs.json');
    expect(theme(laptop.store)).toBeUndefined();
    expect(await prefs(phone.store).load()).toBeUndefined();
  });
});

describe('cache: false', () => {
  it('leaves nothing on the device, and resolves once Drive has it', async () => {
    const { cache, store } = await open(ann);
    const ai = () => store.doc<{ key: { v: string } }>('ai.json', { cache: false });
    await ai().edit((e) => e.set(['key'], 'sk-secret'));
    expect(new TextDecoder().decode(stored()[0]?.content)).toContain('sk-secret');
    expect(ai().value.value?.key.v).toBe('sk-secret');
    expect(await cache.outbox('private')).toEqual([]);
    expect(await cache.loadVault('private')).toEqual([]);
    const db = await openDb(cache.name);
    for (const name of ['items', 'outbox'] as const) expect(await db.count(name)).toBe(0);
    db.close();
    const other = (await open(ann)).store.doc<{ key: { v: string } }>('ai.json', { cache: false });
    expect((await other.load())?.key.v).toBe('sk-secret');
  });

  it('an edit that did not reach Drive is reported', async () => {
    const { store } = await open(ann);
    google.fail((r) => r.url.includes('/upload/'), 'network', 9);
    const ai = store.doc('ai.json', { cache: false });
    await expect(ai.edit((e) => e.set(['key'], 'x'))).rejects.toMatchObject({ kind: 'offline' });
  });
});

describe('people', () => {
  it('see only their own files', async () => {
    const [one, two] = [await open(ann), await open(bob)];
    await setTheme(one.store, 'dark');
    await clock.advance(0);
    expect(await prefs(two.store).load()).toBeUndefined();
    expect(await two.store.names('')).toEqual([]);
    await two.store.removeAll();
    expect(await one.store.names('')).toEqual(['prefs.json']);
  });

  it('who sign in one after the other in one tab do not see what the last one left', async () => {
    const accounts = [ann, bob];
    const device = await open(ann, { account: () => accounts[0] ?? ann });
    await setTheme(device.store, 'dark');
    await clock.advance(0);
    await device.auth.signOut();
    expect(theme(device.store)).toBeUndefined();
    accounts.shift();
    await device.auth.signIn();
    expect(await prefs(device.store).load()).toBeUndefined();
    await setTheme(device.store, 'light');
    await clock.advance(2 * MINUTE);
    const texts = stored().map(({ owner, content }) => [owner, new TextDecoder().decode(content)]);
    expect(texts).toEqual([
      [ann.permissionId, expect.stringContaining('dark')],
      [bob.permissionId, expect.stringContaining('light')],
    ]);
  });
});

describe('files', () => {
  it('are listed by prefix and removed by name, also before they were saved', async () => {
    const { store } = await open(ann);
    for (const name of ['chat-b.json', 'chat-a.json', 'prefs.json']) {
      await store.doc(name).edit((e) => e.set(['title'], name));
    }
    await clock.advance(0);
    expect(await store.names('chat-')).toEqual(['chat-a.json', 'chat-b.json']);
    await store.remove('chat-a.json');
    google.fail((r) => r.url.includes('/upload/'), 'network', 1);
    await store.doc('chat-c.json').edit((e) => e.set(['title'], 'c'));
    await store.remove('chat-c.json');
    await clock.advance(2 * MINUTE);
    expect(await store.names('')).toEqual(['chat-b.json', 'prefs.json']);
    await store.removeAll();
    await clock.advance(2 * MINUTE);
    expect(stored()).toEqual([]);
    expect(prefs(store).value.value).toBeUndefined();
  });
});

describe('documents of one kind', () => {
  type Titled = { title: { v: string } };
  const titles = (store: PrivateStore) =>
    Array.from(store.docs<Titled>('chat-').value.value, ([name, { title }]) => [name, title.v]);
  const setTitle = (store: PrivateStore, name: string, title: string) =>
    store.doc(name).edit((e) => e.set(['title'], title));

  it('are read together, and again only where another device has changed them', async () => {
    const phone = await open(ann);
    await setTitle(phone.store, 'chat-a.json', 'A');
    await setTitle(phone.store, 'chat-b.json', 'B');
    await setTheme(phone.store, 'dark');
    await clock.advance(0);
    const laptop = await open(ann);
    await laptop.store.docs('chat-').load();
    expect(Object.fromEntries(titles(laptop.store))).toEqual({
      'chat-a.json': 'A',
      'chat-b.json': 'B',
    });
    expect(theme(laptop.store)).toBeUndefined();

    await setTitle(phone.store, 'chat-a.json', 'A2');
    await phone.store.remove('chat-b.json');
    await clock.advance(0);
    google.requests.length = 0;
    await laptop.store.docs('chat-').load();
    expect(titles(laptop.store)).toEqual([['chat-a.json', 'A2']]);
    expect(google.requests.filter(({ url }) => url.includes('alt=media'))).toHaveLength(1);
  });

  it('come from this device without a connection, and fail only when there are none', async () => {
    const name = 'laptop';
    const first = await open(ann, { name });
    await setTitle(first.store, 'chat-a.json', 'A');
    await clock.advance(2 * MINUTE);
    const isList = (r: Request) => r.url.includes('spaces=appDataFolder');
    google.fail(isList, 'network', 1);
    const again = await open(ann, { name });
    await again.store.docs('chat-').load();
    expect(titles(again.store)).toEqual([['chat-a.json', 'A']]);
    google.fail(isList, 'network', 1);
    const fresh = (await open(ann)).store.docs('chat-').load();
    await expect(fresh).rejects.toMatchObject({ kind: 'offline' });
  });
});

describe('logs', () => {
  const view = (id: string) => ({ id, t: '2027-01-01T00:00:00.000Z', by: 'ann', type: 'view' });
  const ids = async (store: PrivateStore, name = 'views.jsonl') =>
    (await store.log(name).read()).map(({ id }) => id);

  it('are shared by the devices of one person', async () => {
    const [phone, laptop] = [await open(ann), await open(ann)];
    expect(await ids(phone.store)).toEqual([]);
    await phone.store.log('views.jsonl').append(view('a'));
    await phone.store.log('views.jsonl').flush();
    await laptop.store.log('views.jsonl').append(view('b'));
    await laptop.store.log('views.jsonl').flush();
    expect(await ids(phone.store)).toEqual(['a', 'b']);
    expect(stored()).toHaveLength(1);
  });

  it('do not mix, and keep unsent events over a restart', async () => {
    const name = 'logs';
    const { store } = await open(ann, { name });
    await store.log('views.jsonl').append(view('a'));
    await store.log('other.jsonl').append(view('b'));
    const next = (await open(ann, { name })).store;
    await next.log('views.jsonl').flush();
    expect(await ids(next)).toEqual(['a']);
    expect(await ids(next, 'other.jsonl')).toEqual(['b']);
  });

  it('can be cleared, also of what is unsent', async () => {
    const { store } = await open(ann);
    await store.log('views.jsonl').append(view('a'));
    await store.log('views.jsonl').flush();
    await store.log('views.jsonl').append(view('b'));
    await store.log('views.jsonl').clear();
    expect(await ids(store)).toEqual([]);
    expect(stored()[0]?.content).toHaveLength(0);
  });

  it('start again after an attempt that failed', async () => {
    const { store } = await open(ann);
    google.fail((r) => r.url.includes('/drive/v3/files'), 'network');
    await expect(store.log('views.jsonl').read()).rejects.toMatchObject({ kind: 'offline' });
    expect(await ids(store)).toEqual([]);
    await store.log('views.jsonl').append(view('a'));
    await store.remove('views.jsonl');
    await clock.advance(MINUTE);
    expect(stored()).toEqual([]);
  });
});
