import { afterEach, describe, expect, it } from 'vitest';
import { deferred, testClock, testLocks } from '../core/testing.ts';
import type { DriveItem } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import type { VaultRef } from '../vault/open.ts';
import { createDocs } from './docs.ts';
import { createFeed } from './feed.ts';
import type { Feed } from './feed.ts';
import { itemsSignal, memoryCache, memoryDrive, shortly, testDevice } from './testing.ts';
import type { Hook } from './testing.ts';

const REF: VaultRef = { id: 'v', name: 'Home', driveId: null, role: 'owner' };
const tags = (kind: string, vault = 'v'): Partial<DriveItem> => ({
  appProperties: { 'vf.kind': kind, 'vf.vault': vault },
});
const page = (title: string) => ({ schema: 1, title: { v: title, t: '2026', by: 'bob' } });

const feeds: Feed[] = [];
afterEach(() => {
  for (const feed of feeds.splice(0)) feed.stop();
});

function setup(o: { hook?: Hook; ref?: Partial<VaultRef> } & Partial<Tab> = {}) {
  const drive = o.drive ?? memoryDrive();
  const steps: string[] = [];
  const hook: Hook = (step, id) => {
    steps.push(id ? `${step} ${id}` : step);
    return o.hook?.(step, id);
  };
  const device = testDevice({
    drive: drive.client(hook),
    cache: o.cache ?? memoryCache(),
    locks: o.locks ?? testLocks(),
    clock: o.clock ?? testClock(undefined, shortly),
  });
  const items = itemsSignal();
  const feed = createFeed(device, { ...REF, ...o.ref }, items);
  feeds.push(feed);
  const seen = () => [...items.value.keys()].toSorted();
  const title = (id: string) =>
    (items.value.get(id)?.doc as ReturnType<typeof page> | undefined)?.title.v;
  return { drive, device, items, feed, steps, seen, title, cache: device.cache };
}
interface Tab {
  drive: ReturnType<typeof memoryDrive>;
  cache: ReturnType<typeof memoryCache>;
  locks: ReturnType<typeof testLocks>;
  clock: ReturnType<typeof testClock>;
}

describe('rebuild', () => {
  it('takes the token, lists by tag, replays, and reads only documents', async () => {
    const s = setup();
    s.drive.put('page', page('Car'), tags('record'));
    s.drive.put('scan', '{"a":1}', tags('file'));
    s.drive.put('other', page('No'), tags('record', 'w'));
    s.drive.put('untagged', page('No'));
    await s.feed.rebuild();
    expect(s.seen()).toEqual(['page', 'scan']);
    expect(s.title('page')).toBe('Car');
    expect(s.items.value.get('scan')).not.toHaveProperty('doc');
    expect(s.steps).toEqual([
      'startPageToken',
      "list appProperties has { key='vf.vault' and value='v' }",
      'changes 4',
      'content page',
    ]);
    expect(await s.cache.cursor('v')).toEqual({
      token: '4',
      rebuiltAt: '2027-01-01T00:00:00.000Z',
    });
    expect(await s.cache.loadVault('v')).toHaveLength(2);
  });

  it('misses nothing that happens between the token and the listing', async () => {
    const s = setup({
      hook(step) {
        if (step !== 'list') return;
        // The listing has been taken already when this runs.
        s.drive.put('new', page('New'), tags('record'));
        s.drive.put('page', page('Changed'), tags('record'));
        s.drive.remove('gone');
      },
    });
    s.drive.put('page', page('Car'), tags('record'));
    s.drive.put('gone', page('Gone'), tags('record'));
    await s.feed.rebuild();
    expect(s.seen()).toEqual(['new', 'page']);
    expect(s.title('page')).toBe('Changed');
  });

  it('evicts what is no longer there, but not a document waiting to be made', async () => {
    const s = setup();
    s.drive.put('page', page('Car'), tags('record'));
    await s.feed.rebuild();
    s.drive.files.delete('page');
    const create = { name: 'n', parents: [], ...tags('record') } as never;
    await s.cache.apply('v', {
      put: [],
      remove: [],
      outbox: { fileId: 'draft', patch: page('Draft'), create, createdAt: '2027' },
    });
    s.items.value = new Map([
      ...s.items.value,
      ['draft', { item: { id: 'draft' } as DriveItem, doc: page('Draft') }],
    ]);
    await s.feed.rebuild();
    expect(s.seen()).toEqual(['draft']);
    expect(await s.cache.loadVault('v')).toEqual([]);
  });

  it('a file that vanishes or is damaged does not stop the others', async () => {
    const s = setup({
      hook(step, id) {
        if (step === 'content' && id === 'gone') s.drive.files.delete('gone');
      },
    });
    s.drive.put('gone', page('Gone'), tags('record'));
    s.drive.put('damaged', '{', tags('record'));
    s.drive.put('page', page('Car'), tags('record'));
    await s.feed.rebuild();
    expect(s.seen()).toEqual(['damaged', 'page']);
    expect(s.items.value.get('damaged')).not.toHaveProperty('doc');
  });
});

describe('poll', () => {
  it('applies changes and evicts what was removed, trashed or moved away', async () => {
    const s = setup();
    for (const id of ['a', 'b', 'c', 'd']) s.drive.put(id, page(id), tags('record'));
    await s.feed.poll();
    expect(s.seen()).toEqual(['a', 'b', 'c', 'd']);
    s.drive.put('a', page('new'), tags('record'));
    s.drive.remove('b');
    s.drive.put('c', page('c'), { ...tags('record'), trashed: true });
    s.drive.put('d', page('d'), tags('record', 'w'));
    s.drive.put('foreign', page('no'), tags('record', 'w'));
    await s.feed.poll();
    expect(s.seen()).toEqual(['a']);
    expect(s.title('a')).toBe('new');
    expect((await s.cache.loadVault('v')).map(({ item }) => item.id)).toEqual(['a']);
    expect((await s.cache.cursor('v'))?.token).toBe('9');
  });

  it('goes on from where the last one ended', async () => {
    const s = setup();
    s.drive.put('a', page('a'), tags('record'));
    await s.feed.poll();
    s.drive.put('b', page('b'), tags('record'));
    await s.feed.poll();
    expect((await s.cache.cursor('v'))?.token).toBe('2');
    s.steps.length = 0;
    await s.feed.poll();
    expect(s.steps).toEqual(['changes 2']);
  });

  it('reads content only when the head moved, and changes nothing without news', async () => {
    const s = setup();
    const item = s.drive.put('a', page('a'), tags('record'));
    await s.feed.poll();
    s.steps.length = 0;
    const shown = s.items.value;
    await s.feed.poll();
    s.drive.files.set('a', { item: { ...item }, text: 'never read' });
    await s.cache.apply('v', { put: [], remove: [], cursor: '0' });
    await s.feed.poll();
    expect(s.steps).toEqual(['changes 1', 'changes 0', 'changes 1']);
    expect(s.items.value).toBe(shown);
  });

  it('keeps an unsaved edit on top of what Drive has', async () => {
    let online = false;
    const s = setup({
      hook(step) {
        if (!online && step === 'get') throw new GoogleError('offline', 0, 'network');
      },
    });
    s.drive.put('a', page('a'), tags('record'));
    await s.feed.poll();
    const docs = createDocs(s.device, 'v', s.items);
    await docs.edit({ fileId: 'a' }, (e) => e.set(['notes'], 'mine'));
    s.drive.put('a', page('theirs'), tags('record'));
    await s.feed.poll();
    expect(s.items.value.get('a')?.doc).toMatchObject({
      title: { v: 'theirs' },
      notes: { v: 'mine' },
    });
    online = true;
    await docs.flush();
    expect(s.drive.json('a')).toMatchObject({ title: { v: 'theirs' }, notes: { v: 'mine' } });
  });

  it.each(['invalid', 'no-access'] as const)('rebuilds on a cursor error (%s)', async (kind) => {
    let broken = false;
    const s = setup({
      hook(step, token) {
        if (broken && step === 'changes' && token === '1') throw new GoogleError(kind, 400, '');
      },
    });
    s.drive.put('a', page('a'), tags('record'));
    await s.feed.poll();
    s.drive.put('b', page('b'), tags('record'));
    broken = true;
    s.steps.length = 0;
    await s.feed.poll();
    expect(s.steps.slice(0, 2)).toEqual(['changes 1', 'startPageToken']);
    expect(s.seen()).toEqual(['a', 'b']);
  });

  it('rebuilds after seven days', async () => {
    const s = setup();
    await s.feed.poll();
    s.steps.length = 0;
    await s.device.clock.advance(7 * 86_400_000);
    await s.feed.poll();
    expect(s.steps).toEqual(['changes 0']);
    await s.device.clock.advance(1);
    await s.feed.poll();
    expect(s.steps[1]).toBe('startPageToken');
    expect((await s.cache.cursor('v'))?.rebuiltAt).toBe('2027-01-08T00:00:00.001Z');
  });

  it('keeps the cursor when the content could not be fetched', async () => {
    let online = true;
    const s = setup({
      hook(step) {
        if (!online && step === 'content') throw new GoogleError('offline', 0, 'network');
      },
    });
    await s.feed.poll();
    s.drive.put('a', page('a'), tags('record'));
    online = false;
    await s.feed.poll();
    expect(s.feed.status.value).toBe('offline');
    expect((await s.cache.cursor('v'))?.token).toBe('0');
    online = true;
    await s.feed.poll();
    expect([s.feed.status.value, s.seen()]).toEqual(['idle', ['a']]);
  });
});

describe('status', () => {
  it('waits for a sign-in, then catches up by itself', async () => {
    const s = setup();
    s.drive.put('a', page('a'), tags('record'));
    s.device.auth.expire();
    await s.feed.poll();
    expect(s.feed.status.value).toBe('waiting');
    await s.device.auth.renew();
    await shortly();
    expect([s.feed.status.value, s.seen()]).toEqual(['idle', ['a']]);
  });

  it('a rebuild reports the outage to its caller', async () => {
    const s = setup({
      hook() {
        throw new GoogleError('offline', 0, 'network');
      },
    });
    await expect(s.feed.rebuild()).rejects.toMatchObject({ kind: 'offline' });
    expect(s.feed.status.value).toBe('offline');
  });

  it('other errors reach the caller of poll and leave the feed usable', async () => {
    let refuse = true;
    const s = setup({
      hook() {
        if (refuse) throw new GoogleError('scope', 403, 'insufficientPermissions');
      },
    });
    await expect(s.feed.poll()).rejects.toMatchObject({ kind: 'scope' });
    refuse = false;
    await s.feed.poll();
    expect(s.feed.status.value).toBe('idle');
  });
});

describe('ingest', () => {
  it('adds items at once and names what cannot be reached', async () => {
    const s = setup();
    s.drive.put('a', page('a'), tags('record'));
    s.drive.put('trash', page('t'), { ...tags('record'), trashed: true });
    s.drive.put('picked', 'x');
    expect(await s.feed.ingest(['a', 'none', 'trash', 'picked'])).toEqual({
      found: ['a', 'picked'],
      missing: ['none', 'trash'],
    });
    expect([s.seen(), s.title('a')]).toEqual([['a'], 'a']);
    expect(await s.cache.cursor('v')).toBeNull();
  });
});

describe('ingest of what was there before', () => {
  it.each([
    ['get', new GoogleError('offline', 0, 'network')],
    ['content', new GoogleError('server', 500, 'backendError')],
  ])('keeps an item when %s fails, and says so', async (failing, error) => {
    let isBroken = false;
    const s = setup({
      hook(step) {
        if (isBroken && step === failing) throw error;
      },
    });
    s.drive.put('a', page('a'), tags('record'));
    await s.feed.poll();
    s.drive.put('a', page('b'), tags('record'));
    isBroken = true;
    await expect(s.feed.ingest(['a'])).rejects.toBe(error);
    expect([s.seen(), s.title('a')]).toEqual([['a'], 'a']);
    expect(await s.cache.loadVault('v')).toMatchObject([{ doc: page('a') }]);
  });

  it('takes an item as Drive returned it, without asking again', async () => {
    const s = setup();
    const item = s.drive.put('a', 'x', tags('file'));
    expect(await s.feed.ingest([item])).toEqual({ found: ['a'], missing: [] });
    expect([s.seen(), s.steps]).toEqual([['a'], []]);
    expect(await s.feed.ingest([{ ...item, trashed: true }])).toEqual({
      found: [],
      missing: ['a'],
    });
    expect(s.seen()).toEqual([]);
  });

  it('drops what is gone or trashed, but not what is still to be created', async () => {
    const s = setup();
    for (const id of ['a', 'b', 'c']) s.drive.put(id, page(id), tags('record'));
    await s.feed.poll();
    s.drive.remove('a');
    s.drive.put('b', page('b'), { ...tags('record'), trashed: true });
    const create = { name: 'new', parents: ['x'], ...tags('record') };
    const createdAt = new Date(s.device.clock.now()).toISOString();
    const outbox = { fileId: 'new', patch: {}, create, createdAt };
    const item = { ...create, id: 'new' } as unknown as DriveItem;
    await s.cache.apply('v', { put: [{ item }], remove: [], outbox });
    s.items.value = new Map([...s.items.value, ['new', { item }]]);
    await s.feed.ingest(['a', 'b', 'new']);
    expect(s.seen()).toEqual(['c', 'new']);
    expect((await s.cache.loadVault('v')).map((entry) => entry.item.id)).toEqual(['c', 'new']);
  });
});

describe('ingest of a record without tags', () => {
  const type = { v: 'family.pet', t: '2027', by: 'ann' };
  const doc = { schema: 1, kind: 'page', id: 'p1', type };
  const mimeType = 'application/vnd.deedbox.page+json';
  const capabilities = { canEdit: true } as DriveItem['capabilities'];

  it('writes them again from the content', async () => {
    const s = setup();
    s.drive.put('a', doc, { mimeType, capabilities });
    await s.feed.ingest(['a']);
    expect(s.items.value.get('a')?.item.appProperties).toEqual({
      'vf.kind': 'record',
      'vf.vault': 'v',
      'vf.id': 'p1',
      'vf.cat': 'family',
      'vf.type': 'family.pet',
    });
    expect(s.items.value.get('a')?.doc).toEqual(doc);
  });

  it.each([
    ['a record of another household', doc, { mimeType, capabilities, ...tags('record', 'w') }],
    ['a record that is read-only', doc, { mimeType, capabilities: { canEdit: false } }],
    ['another document', { kind: 'vault' }, { mimeType, capabilities }],
    ['a damaged file', '{', { mimeType, capabilities }],
    ['a file of another type', doc, { capabilities }],
  ])('leaves %s alone', async (_, content, item) => {
    const s = setup();
    s.drive.put('a', content, item as Partial<DriveItem>);
    await s.feed.ingest(['a']);
    expect(s.seen()).toEqual([]);
  });
});

describe('tabs', () => {
  it('one tab fetches and the others receive it, also when it was its own edit', async () => {
    const shared = {
      drive: memoryDrive(),
      cache: memoryCache(),
      locks: testLocks(),
      clock: testClock(undefined, shortly),
    };
    const [one, two] = [setup(shared), setup(shared)];
    shared.drive.put('a', page('a'), tags('record'));
    await Promise.all([one.feed.poll(), two.feed.poll()]);
    await shortly();
    expect([one.title('a'), two.title('a')]).toEqual(['a', 'a']);
    expect([...one.steps, ...two.steps].filter((step) => step === 'content a')).toHaveLength(1);

    const docs = createDocs(one.device, 'v', one.items);
    await docs.edit({ fileId: 'a' }, (e) => e.set(['title'], 'edited'));
    await docs.flush();
    await one.feed.poll();
    await shortly();
    expect(two.title('a')).toBe('edited');
    shared.drive.remove('a');
    await two.feed.poll();
    await shortly();
    expect(one.seen()).toEqual([]);
  });

  it('a poll leaves the work to the tab that is at it, a rebuild waits its turn', async () => {
    const s = setup();
    s.drive.put('a', page('a'), tags('record'));
    const busy = deferred();
    const other = s.device.locks.run('feed:v', () => busy.promise);
    await s.feed.poll();
    const rebuilt = s.feed.rebuild();
    await shortly();
    expect(s.steps).toEqual([]);
    busy.resolve();
    await Promise.all([other, rebuilt]);
    expect(s.seen()).toEqual(['a']);
  });

  it('nothing crosses between browsers or vaults', async () => {
    const drive = memoryDrive();
    const cache = memoryCache();
    const mine = setup({ drive, cache });
    const otherBrowser = setup({ drive });
    const otherVault = setup({ drive, cache, ref: { id: 'w' } });
    drive.put('a', page('a'), tags('record'));
    await mine.feed.poll();
    await shortly();
    expect([mine.seen(), otherBrowser.seen(), otherVault.seen()]).toEqual([['a'], [], []]);
  });
});

it('follows the log of the shared drive for its members only', async () => {
  const asked: (string | undefined)[] = [];
  for (const role of ['full', 'partial'] as const) {
    const s = setup({ ref: { driveId: 'drive', role } });
    const real = { ...s.device.drive };
    s.device.drive.startPageToken = (id) => (asked.push(id), real.startPageToken(id));
    s.device.drive.changes = (token, id) => (asked.push(id), real.changes(token, id));
    s.device.drive.list = (q, o) => (asked.push(o?.driveId), real.list(q, o));
    await s.feed.rebuild();
  }
  expect(asked).toEqual(['drive', 'drive', 'drive', undefined, undefined, undefined]);
});

describe('where Google does not tell what changes in the shared drive', () => {
  const at = (minute: number) => ({ modifiedTime: `2027-01-01T00:${minute}:00.000Z` });

  function refused() {
    const s = setup({
      ref: { driveId: 'drive' },
      hook(step) {
        if (step === 'startPageToken') throw new GoogleError('policy', 403, 'refused');
      },
    });
    const real = { ...s.device.drive };
    const asked: object[] = [];
    s.device.drive.list = (q, o) => (
      asked.push({ since: /> '([^']*)'/.exec(q)?.[1], ...o }),
      real.list(q, o)
    );
    return { ...s, asked };
  }

  it('lists what was modified last, from a little before the newest it knows', async () => {
    const s = refused();
    s.drive.put('a', page('Car'), { ...tags('record'), ...at(10) });
    await s.feed.poll();
    expect(s.seen()).toEqual(['a']);
    s.drive.put('a', page('Van'), { ...tags('record'), ...at(20) });
    s.drive.put('b', page('Boat'), { ...tags('record'), ...at(21) });
    await s.feed.poll();
    expect(s.title('a')).toBe('Van');
    expect(s.seen()).toEqual(['a', 'b']);
    await s.feed.poll();
    const inDrive = { driveId: 'drive', orderBy: 'modifiedTime' };
    expect(s.asked).toEqual([
      { since: undefined, driveId: 'drive' },
      { since: '2027-01-01T00:05:00.000Z', ...inDrive },
      { since: '2027-01-01T00:16:00.000Z', ...inDrive },
    ]);
    expect(s.feed.status.value).toBe('idle');
  });

  it('lists everything after ten minutes, and so notices what is gone', async () => {
    const s = refused();
    s.drive.put('a', page('Car'), { ...tags('record'), ...at(10) });
    await s.feed.poll();
    s.drive.remove('a');
    await s.feed.poll();
    expect(s.seen()).toEqual(['a']);
    await s.device.clock.advance(11 * 60_000);
    await s.feed.poll();
    expect(s.seen()).toEqual([]);
  });

  it('does not do so for a refusal in My Drive', async () => {
    const s = setup({
      hook(step) {
        if (step === 'startPageToken') throw new GoogleError('policy', 403, 'refused');
      },
    });
    await expect(s.feed.rebuild()).rejects.toMatchObject({ kind: 'policy' });
  });
});

it('after stop nothing more is written', async () => {
  const s = setup({
    hook(step) {
      if (step === 'content') s.feed.stop();
    },
  });
  s.drive.put('a', page('a'), tags('record'));
  await s.feed.poll();
  await s.feed.poll();
  expect(s.seen()).toEqual([]);
  expect(await s.cache.loadVault('v')).toEqual([]);
});
