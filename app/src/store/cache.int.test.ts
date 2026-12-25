import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import type { DriveItem } from '../google/drive.ts';
import type { ActivityEvent } from '../vault/formats.ts';
import { openCache } from './cache.ts';
import type { BlobMeta, Cache, Draft } from './cache.ts';
import { newKey } from './cacheKey.ts';
import type { KeyRecord } from './cacheKey.ts';
import { openDb, openIncoming } from './db.ts';

let count = 0;
const freshName = () => `cache-${(count += 1)}`;

const ANN = { memberId: 'ann', email: 'ann@example.com', name: 'Ann', photoUrl: null };
const item = (id: string, name = id) => ({ id, name }) as DriveItem;
const event = (id: string): ActivityEvent => ({ id, t: '2027-01-01', by: 'ann', type: 'view' });
const patch = (fileId: string) => ({ fileId, patch: { a: 1 }, createdAt: '2027-01-01' });
const none = { put: [], remove: [] };
const meta: BlobMeta = {
  vaultId: 'v',
  md5: 'm',
  size: 3,
  usedAt: '2027-01-01',
  critical: false,
};
const draft = (id: string, createdAt: string, kind: Draft['kind'] = 'scan'): Draft => ({
  id,
  kind,
  createdAt,
  meta: { page: 'secret' },
  parts: [new Blob(['secret'], { type: 'image/jpeg' })],
});

/** The cache of a tab in which somebody is signed in. */
async function signedIn(name = freshName()): Promise<Cache> {
  const cache = await openCache(name);
  await cache.session.start({ account: ANN, vaultId: 'v' });
  return cache;
}

async function hold(name: string, held: Draft): Promise<void> {
  const db = await openIncoming(name);
  await db.put('files', held);
  db.close();
}

async function fill(cache: Cache, vaultId: string): Promise<void> {
  await cache.apply(vaultId, {
    put: [{ item: item(`${vaultId}-1`, 'secret'), doc: { note: 'secret' } }],
    remove: [],
    cursor: '7',
    rebuiltAt: '2027-01-01',
    outbox: { ...patch('f'), patch: { note: 'secret' } },
    events: [{ ...event('e'), title: 'secret' }],
  });
  await cache.sealBlob(`${vaultId}-blob`, new Blob(['secret']), { ...meta, vaultId });
}

async function contents(cache: Cache, vaultId: string) {
  return {
    items: (await cache.loadVault(vaultId)).length,
    cursor: (await cache.cursor(vaultId))?.token,
    outbox: (await cache.outbox(vaultId)).length,
    events: (await cache.events(vaultId)).length,
    blob: await (await cache.blob(`${vaultId}-blob`))?.text(),
  };
}

const FULL = { items: 1, cursor: '7', outbox: 1, events: 1, blob: 'secret' };
const EMPTY = { items: 0, cursor: undefined, outbox: 0, events: 0, blob: undefined };

it('remembers the last session across a reopening', async () => {
  const name = freshName();
  const cache = await openCache(name);
  expect(await cache.session.get()).toBeNull();
  await cache.session.start({ account: ANN, vaultId: 'v' });
  expect(await (await openCache(name)).session.get()).toEqual({ account: ANN, vaultId: 'v' });
});

describe('apply', () => {
  it('puts and removes items of one vault only', async () => {
    const cache = await signedIn();
    await cache.apply('v', { put: [{ item: item('a') }, { item: item('b') }], remove: [] });
    await cache.apply('w', { put: [{ item: item('a') }], remove: [] });
    await cache.apply('v', { put: [{ item: item('b', 'new'), doc: [1] }], remove: ['a'] });
    expect(await cache.loadVault('v')).toEqual([{ item: item('b', 'new'), doc: [1] }]);
    expect(await cache.loadVault('w')).toHaveLength(1);
  });

  it('keeps the time of the last rebuild when only the cursor moves', async () => {
    const cache = await signedIn();
    expect(await cache.cursor('v')).toBeNull();
    await cache.apply('v', { ...none, cursor: '1', rebuiltAt: 'then' });
    await cache.apply('v', { ...none, cursor: '2' });
    expect(await cache.cursor('v')).toEqual({ token: '2', rebuiltAt: 'then' });
  });

  it('queues, replaces and drops outbox entries, and never revives one', async () => {
    const cache = await signedIn();
    await cache.apply('v', { ...none, outbox: patch('a') });
    await cache.apply('v', { ...none, outbox: patch('b') });
    const [a, b] = await cache.outbox('v');
    expect([a?.fileId, b?.fileId]).toEqual(['a', 'b']);
    if (!a || !b) return;
    await cache.apply('v', { ...none, outbox: { ...a, uploadedAt: 'now' } });
    expect((await cache.outbox('v'))[0]).toEqual({ ...a, uploadedAt: 'now' });
    await cache.dropOutbox(a.key);
    await cache.apply('v', { ...none, outbox: a });
    expect(await cache.outbox('v')).toEqual([b]);
  });

  it('counts what Drive does not have yet, in one vault or in all', async () => {
    const cache = await signedIn();
    expect(await cache.unsent()).toBe(0);
    await cache.apply('v', { ...none, outbox: patch('a') });
    await cache.apply('v', { ...none, outbox: { ...patch('b'), uploadedAt: 'now' } });
    await cache.apply('private', { ...none, outbox: patch('c') });
    expect(await cache.unsent('v')).toBe(1);
    expect(await cache.unsent()).toBe(2);
  });

  it('keeps events until they are dropped', async () => {
    const cache = await signedIn();
    await cache.apply('v', { ...none, events: [event('1'), event('2'), event('3')] });
    const [first, second] = await cache.events('v');
    await cache.dropEvents([first?.key ?? 0, second?.key ?? 0]);
    expect(await cache.events('v')).toMatchObject([event('3')]);
    expect(await cache.events('w')).toEqual([]);
  });
});

it('keeps the bytes and the type of a file, and its plain facts for eviction', async () => {
  const cache = await signedIn();
  await cache.sealBlob('f', new Blob(['abc'], { type: 'application/pdf' }), meta);
  const blob = await cache.blob('f');
  expect([await blob?.text(), blob?.type]).toEqual(['abc', 'application/pdf']);
  expect(await cache.blobs()).toEqual([{ ...meta, fileId: 'f' }]);
  await cache.dropBlob('f');
  expect(await cache.blob('f')).toBeNull();
});

it('stores no content in the clear', async () => {
  const name = freshName();
  const cache = await signedIn(name);
  await fill(cache, 'v');
  await cache.putDraft(draft('d', '2027-01-01'));
  const db = await openDb(name);
  const text = new TextDecoder();
  const seen: unknown[] = [];
  const show = (_key: string, value: unknown) =>
    value instanceof ArrayBuffer ? text.decode(value) : value;
  for (const store of db.objectStoreNames) seen.push(await db.getAll(store));
  const dump = JSON.stringify(seen, show);
  expect(dump).toContain('"md5":"m"');
  expect(dump).not.toContain('secret');
  expect(dump).not.toContain('ann@example.com');
  expect(await db.get('session', 'key')).toMatchObject({
    key: { extractable: false },
    copy: { by: { extractable: false } },
  });
});

it('under another key everything reads as absent, and the cursor goes too', async () => {
  const name = freshName();
  const cache = await signedIn(name);
  await fill(cache, 'v');
  const db = await openDb(name);
  const { id } = (await db.get('session', 'key')) as KeyRecord;
  await db.put('session', { ...(await newKey()), id }, 'key');
  expect(await contents(cache, 'v')).toEqual(EMPTY);
});

it('two tabs that start together agree on one key', async () => {
  const name = freshName();
  const [one, two] = await Promise.all([signedIn(name), signedIn(name)]);
  await Promise.all([
    one.apply('v', { put: [{ item: item('a') }], remove: [] }),
    two.apply('v', { put: [{ item: item('b') }], remove: [] }),
  ]);
  expect(await one.loadVault('v')).toHaveLength(2);
});

describe('drafts', () => {
  it('come back by kind, oldest first, and stay until dropped', async () => {
    const cache = await signedIn();
    await cache.putDraft(draft('new', '2027-02-01'));
    await cache.putDraft(draft('old', '2027-01-01'));
    await cache.putDraft(draft('other', '2027-01-01', 'shared'));
    const found = await cache.drafts('scan');
    expect(found.map(({ id }) => id)).toEqual(['old', 'new']);
    expect(found[0]?.meta).toEqual({ page: 'secret' });
    expect(found[0]?.parts[0]?.type).toBe('image/jpeg');
    expect(await found[0]?.parts[0]?.text()).toBe('secret');
    await cache.dropDraft('old');
    expect(await cache.drafts('scan')).toHaveLength(1);
  });

  it('survive the removal of a vault', async () => {
    const cache = await signedIn();
    await cache.putDraft(draft('d', '2027-01-01'));
    await cache.wipe('v');
    expect(await cache.drafts('scan')).toHaveLength(1);
  });

  it('adopt a held file once, also when an earlier run stopped halfway', async () => {
    const name = freshName();
    await hold(name, draft('a', '2027-01-01', 'shared'));
    const cache = await signedIn(name);
    expect(await cache.incomingCount()).toBe(1);
    await cache.putDraft(draft('a', '2027-01-01', 'shared'));
    await cache.adoptIncoming();
    await cache.adoptIncoming();
    expect(await cache.incomingCount()).toBe(0);
    expect(await cache.drafts('shared')).toHaveLength(1);
  });
});

describe('wipe', () => {
  it('of one vault leaves the others and the session', async () => {
    const cache = await signedIn();
    await fill(cache, 'v');
    await fill(cache, 'w');
    await cache.wipe('v');
    expect(await contents(cache, 'v')).toEqual(EMPTY);
    expect(await contents(cache, 'w')).toEqual(FULL);
    expect(await cache.session.get()).not.toBeNull();
  });

  it('of everything empties both databases, and the cache works again after a sign-in', async () => {
    const name = freshName();
    const cache = await signedIn(name);
    await fill(cache, 'v');
    await cache.putDraft(draft('d', '2027-01-01'));
    await hold(name, draft('h', '2027-01-01', 'shared'));
    await cache.wipe();
    const db = await openDb(name);
    const isEmpty = async () => {
      for (const store of db.objectStoreNames) expect(await db.count(store)).toBe(0);
    };
    await isEmpty();
    expect(await cache.incomingCount()).toBe(0);
    expect(await contents(cache, 'v')).toEqual(EMPTY);
    await isEmpty();
    await cache.session.start({ account: ANN, vaultId: 'v' });
    await fill(cache, 'v');
    expect(await contents(cache, 'v')).toEqual(FULL);
  });
});

describe('after a sign-out', () => {
  const writes: [string, (cache: Cache) => Promise<unknown>][] = [
    ['items', (cache) => fill(cache, 'v')],
    ['a file', (cache) => cache.sealBlob('f', new Blob(['secret']), meta)],
    ['a draft', (cache) => cache.putDraft(draft('d', '2027-01-01'))],
    ['the session', (cache) => cache.session.set({ account: ANN, vaultId: 'w' })],
  ];

  it.each(writes)('%s cannot be stored, not even by a write under way', async (_, write) => {
    const name = freshName();
    const [one, two] = [await signedIn(name), await signedIn(name)];
    const pinned = one.pin();
    // One that is quick enough is wiped with the rest.
    const underWay = Promise.allSettled([one, two, pinned].map(write));
    await one.wipe();
    await underWay;
    for (const cache of [one, two, pinned]) {
      await expect(write(cache)).rejects.toMatchObject({ reason: 'signed-out' });
    }
    const db = await openDb(name);
    for (const store of db.objectStoreNames) expect(await db.count(store)).toBe(0);
    await one.session.start({ account: ANN, vaultId: 'v' });
    await expect(write(pinned)).rejects.toMatchObject({ reason: 'signed-out' });
    await write(one);
    expect(await pinned.loadVault('v')).toEqual([]);
  });

  it('a shared file waits for the next sign-in', async () => {
    const name = freshName();
    await hold(name, draft('h', '2027-01-01', 'shared'));
    const cache = await openCache(name);
    await cache.adoptIncoming();
    expect(await cache.incomingCount()).toBe(1);
    await cache.session.start({ account: ANN, vaultId: null });
    await cache.adoptIncoming();
    expect(await cache.drafts('shared')).toHaveLength(1);
  });
});

it('an open tab does not hold up the upgrade of the next version', async () => {
  const name = freshName();
  await openCache(name);
  const next = await openDB(name, 2);
  expect(next.version).toBe(2);
  next.close();
});
