import { describe, expect, it, vi } from 'vitest';
import { NewerSchema } from '../core/errors.ts';
import type { Json } from '../core/json.ts';
import { testClock, testLocks } from '../core/testing.ts';
import type { NewItem } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import type { Register } from '../vault/formats.ts';
import { createDocs } from './docs.ts';
import type { Docs, Editor } from './docs.ts';
import { exclusively } from './items.ts';
import { registerAt } from './registers.ts';
import { itemsSignal, memoryCache, memoryDrive, shortly, testDevice } from './testing.ts';
import type { Hook } from './testing.ts';

type Doc = { fields?: Record<string, Register>; title?: Register } & Record<string, Json>;

const START = '2027-01-01T00:00:00.000Z';
const PAGE = 'page';
const DAY = 86_400_000;
const NEW: NewItem = { name: 'page.json', parents: ['p'], mimeType: 'application/json' };
const reg = (v: Json, t = '2026-01-01T00:00:00.000Z', by = 'bob') => ({ v, t, by });

function setup(o: { hook?: Hook; doc?: Json; offset?: number } = {}) {
  const drive = memoryDrive();
  const item = drive.put(PAGE, o.doc ?? { schema: 1 });
  const device = testDevice({
    drive: drive.client(o.hook),
    ...(o.offset !== undefined && { offset: o.offset }),
  });
  const items = itemsSignal([{ item, doc: o.doc ?? { schema: 1 } }]);
  const docs = createDocs(device, 'v', items);
  const remote = (...path: string[]) => registerAt(drive.json(PAGE) as Json, path);
  return { drive, device, items, docs, remote, clock: device.clock };
}

const setField = (docs: Docs, key: string, v: Json) =>
  docs.edit({ fileId: PAGE }, (e) => e.set(['fields', key], v));
const pending = (s: ReturnType<typeof setup>) => s.device.cache.outbox('v');

describe('edit', () => {
  it('stamps, shows and queues the change before anything reaches Drive', async () => {
    const s = setup({ hook: () => new Promise(() => {}) });
    await s.docs.edit<Doc>({ fileId: PAGE }, (e, current) => {
      expect(current).toEqual({ schema: 1 });
      e.set(['title'], 'Car', { src: 'f', sensitive: true });
      e.set(['fields', 'a'], 1, { by: 'pipeline' });
      e.del(['fields', 'b']);
    });
    const title = { v: 'Car', t: START, by: 'ann', src: 'f', sensitive: true };
    const fields = {
      a: { v: 1, t: START, by: 'pipeline' },
      b: { v: null, t: START, by: 'ann', del: true },
    };
    expect(s.docs.get(PAGE)).toEqual({ schema: 1, title, fields });
    expect(await pending(s)).toMatchObject([
      { fileId: PAGE, createdAt: START, patch: { title, fields } },
    ]);
    expect(await s.device.cache.loadVault('v')).toMatchObject([{ doc: { title } }]);
    expect(s.docs.state(PAGE).value).toBe('saving');
  });

  it('beats the value it replaces, however wrong the clocks are', async () => {
    const future = '2027-06-01T00:00:00.000Z';
    const s = setup({ doc: { schema: 1, title: reg('old', future) } });
    await s.docs.edit({ fileId: PAGE }, (e) => {
      e.set(['title'], 'one');
      e.set(['title'], 'two');
    });
    expect(s.docs.get<Doc>(PAGE)?.title).toEqual(reg('two', '2027-06-01T00:00:00.002Z', 'ann'));
  });

  it("uses Google's clock", async () => {
    const s = setup({ offset: 60_000 });
    await setField(s.docs, 'a', 1);
    expect(s.docs.get<Doc>(PAGE)?.fields?.['a']?.t).toBe('2027-01-01T00:01:00.000Z');
  });

  it('writes nothing when nothing changes, whoever wrote the value', async () => {
    const gone = { ...reg(null), del: true };
    const s = setup({ doc: { schema: 1, fields: { a: reg([1, { b: 2 }]), gone } } });
    await s.docs.edit({ fileId: PAGE }, (e) => {
      e.set(['fields', 'a'], [1, { b: 2 }]);
      e.del(['fields', 'gone']);
    });
    await s.docs.edit({ fileId: PAGE }, () => {});
    expect(await pending(s)).toEqual([]);
    expect(s.docs.state(PAGE).value).toBe('saved');
  });

  it('adopts a register as it is, unless what is there is newer', async () => {
    const [old, mid, late] = ['2026-01-01', '2026-02-01', '2026-03-01'];
    const s = setup({ doc: { schema: 1, fields: { a: reg(1, mid), b: reg(1, mid) } } });
    await s.docs.edit({ fileId: PAGE }, (e) => e.adopt(['fields', 'a'], reg(2, old)));
    expect(await pending(s)).toEqual([]);
    await s.docs.edit({ fileId: PAGE }, (e) => {
      e.adopt(['fields', 'a'], reg(2, late));
      e.adopt(['fields', 'b'], { ...reg(null, late), del: true });
      e.adopt(['fields', 'c'], reg(3, old));
    });
    expect(s.docs.get<Doc>(PAGE)?.fields).toEqual({
      a: reg(2, late),
      b: { ...reg(null, late), del: true },
      c: reg(3, old),
    });
  });

  it('stores a sealed value in place of the plain one', async () => {
    const s = setup();
    const e = { k: 'k', n: 'n', c: 'c' };
    await s.docs.edit({ fileId: PAGE }, (editor) =>
      editor.set(['fields', 'a'], 'plain', { sensitive: true, e }),
    );
    expect(JSON.stringify([s.docs.get(PAGE), await pending(s)])).not.toContain('plain');
    expect(s.docs.get<Doc>(PAGE)?.fields?.['a']).toMatchObject({ v: null, sensitive: true, e });
  });

  it('keeps two edits made at once', async () => {
    const s = setup();
    await Promise.all([setField(s.docs, 'a', 1), setField(s.docs, 'b', 2)]);
    expect(s.docs.get<Doc>(PAGE)?.fields).toMatchObject({ a: { v: 1 }, b: { v: 2 } });
  });

  it('shows nothing when the device could not store it', async () => {
    const s = setup();
    s.device.cache.apply = () => Promise.reject(new Error('disk full'));
    await expect(setField(s.docs, 'a', 1)).rejects.toThrow('disk full');
    expect(s.docs.get(PAGE)).toEqual({ schema: 1 });
  });
});

describe('saving', () => {
  it('merges into what is there, then confirms a minute later', async () => {
    const s = setup();
    s.drive.put(PAGE, { schema: 1, fields: { theirs: reg('b') }, future: { x: 1 } });
    await setField(s.docs, 'mine', 'a');
    await shortly();
    expect(s.remote('fields', 'mine')?.v).toBe('a');
    expect(s.drive.json(PAGE)).toMatchObject({ fields: { theirs: reg('b') }, future: { x: 1 } });
    expect(s.docs.get<Doc>(PAGE)?.fields).toHaveProperty('theirs');
    expect(s.docs.state(PAGE).value).toBe('saved');

    let settled = false;
    void s.docs.settled(PAGE).then(() => (settled = true));
    await s.clock.advance(59_000);
    expect([settled, (await pending(s)).length]).toEqual([false, 1]);
    await s.clock.advance(1000);
    expect([settled, (await pending(s)).length]).toEqual([true, 0]);
    await s.docs.settled(PAGE);
  });

  it('survives a slow upload that lands after its own check', async () => {
    const s = setup();
    await setField(s.docs, 'a', 1);
    await shortly();
    s.drive.put(PAGE, { schema: 1, fields: { b: reg(2) } });
    await s.clock.advance(60_000);
    expect(s.drive.json(PAGE)).toMatchObject({ fields: { a: { v: 1 }, b: { v: 2 } } });
    expect(await pending(s)).toHaveLength(1);
    await s.clock.advance(60_000);
    expect(await pending(s)).toHaveLength(0);
  });

  it('writes again when another write lands before the head is read', async () => {
    let raced = false;
    const s = setup({
      hook(step) {
        if (step !== 'uploaded' || raced) return;
        raced = true;
        s.drive.put(PAGE, { schema: 1, fields: { b: reg(2) } });
      },
    });
    await setField(s.docs, 'a', 1);
    await shortly();
    expect(s.drive.json(PAGE)).toMatchObject({ fields: { a: { v: 1 }, b: { v: 2 } } });
  });

  it('gives up after five rounds, says so and tries again later', async () => {
    let uploads = 0;
    let hostile = true;
    const s = setup({
      hook(step) {
        if (step !== 'uploaded') return;
        uploads++;
        if (hostile) s.drive.put(PAGE, { schema: 1 });
      },
    });
    await setField(s.docs, 'a', 1);
    await shortly();
    expect(uploads).toBe(5);
    expect(s.docs.state(PAGE).value).toBe('waiting');
    hostile = false;
    await s.clock.advance(30_000);
    expect(s.docs.state(PAGE).value).toBe('saved');
    expect(s.remote('fields', 'a')?.v).toBe(1);
  });

  it('keeps an edit made while the one before is being saved', async () => {
    let editing: Promise<void> | undefined;
    const s = setup({
      hook(step) {
        if (step === 'uploaded') editing ??= setField(s.docs, 'b', 2);
      },
    });
    await setField(s.docs, 'a', 1);
    await shortly();
    await editing;
    await shortly();
    expect(s.docs.get<Doc>(PAGE)?.fields).toMatchObject({ a: { v: 1 }, b: { v: 2 } });
    expect(s.drive.json(PAGE)).toMatchObject({ fields: { a: { v: 1 }, b: { v: 2 } } });
  });

  it('purges entries deleted long ago, but only with a write that has another reason', async () => {
    const gone = { ...reg(null), del: true };
    const s = setup({ doc: { schema: 1, fields: { gone } } });
    await s.docs.flush();
    expect(s.remote('fields', 'gone')).toBeDefined();
    await setField(s.docs, 'a', 1);
    await shortly();
    expect(s.remote('fields', 'gone')).toBeUndefined();
  });

  it('never purges a deletion of its own because the clock of the device runs ahead', async () => {
    const s = setup({ doc: { schema: 1, fields: { a: reg(1) } }, offset: -100 * DAY });
    await s.docs.edit({ fileId: PAGE }, (e) => e.del(['fields', 'a']));
    await shortly();
    expect(s.remote('fields', 'a')).toMatchObject({ del: true });
    await s.clock.advance(60_000);
    expect(await pending(s)).toEqual([]);
  });

  it('does not bring a trashed file back on screen', async () => {
    const s = setup();
    s.drive.put(PAGE, { schema: 1 }, { trashed: true });
    await setField(s.docs, 'a', 1);
    await exclusively(s.items, async () => (s.items.value = new Map()));
    await shortly();
    expect(s.items.value.size).toBe(0);
  });
});

describe('creating', () => {
  const base = { kind: 'page', id: 'uuid' };
  const create = (docs: Docs, title: string) =>
    docs.edit({ fileId: 'new', create: NEW, base }, (e) => e.set(['title'], title));

  it('shows the document at once and makes the file with the first save', async () => {
    const s = setup();
    await create(s.docs, 'Car');
    expect(s.items.value.get('new')).toMatchObject({
      item: { id: 'new', name: 'page.json', parents: ['p'], capabilities: { canEdit: true } },
      doc: { schema: 1, ...base, title: { v: 'Car' } },
    });
    await shortly();
    expect(s.drive.json('new')).toMatchObject({ schema: 1, ...base, title: { v: 'Car' } });
    expect(s.items.value.get('new')?.item.headRevisionId).toBeDefined();
  });

  it('makes an empty document from its base alone', async () => {
    const s = setup();
    await s.docs.edit({ fileId: 'new', create: NEW, base }, () => {});
    await shortly();
    expect(s.drive.json('new')).toEqual({ schema: 1, ...base });
  });

  it('two clients that create the same ID end with both edits', async () => {
    let raced = false;
    const s = setup({
      hook(step, id) {
        if (step !== 'upload' || id !== 'new' || raced) return;
        raced = true;
        s.drive.put('new', { schema: 1, ...base, fields: { b: reg(2) } }, NEW);
      },
    });
    await create(s.docs, 'Car');
    await shortly();
    expect(s.drive.json('new')).toMatchObject({ title: { v: 'Car' }, fields: { b: { v: 2 } } });
  });

  it('a file that is gone stays unsaved instead of being made again', async () => {
    const s = setup();
    s.drive.remove(PAGE);
    await setField(s.docs, 'a', 1);
    await shortly();
    expect(s.docs.state(PAGE).value).toBe('waiting');
    expect(s.drive.files.has(PAGE)).toBe(false);
  });
});

describe('interruptions', () => {
  it('waits for a new sign-in, outside the lock, and then saves', async () => {
    const s = setup();
    s.device.auth.expire();
    await setField(s.docs, 'a', 1);
    await shortly();
    expect(s.docs.state(PAGE).value).toBe('waiting');
    expect(await s.device.locks.run(`doc:${PAGE}`, async () => 'free')).toBe('free');
    await s.docs.flush();
    await s.device.auth.renew();
    await shortly();
    expect(s.docs.state(PAGE).value).toBe('saved');
    expect(s.remote('fields', 'a')?.v).toBe(1);
  });

  it('tries again by itself when the network comes back', async () => {
    let online = false;
    const s = setup({
      hook() {
        if (!online) throw new GoogleError('offline', 0, 'network');
      },
    });
    await setField(s.docs, 'a', 1);
    await shortly();
    expect(s.docs.state(PAGE).value).toBe('waiting');
    online = true;
    await s.clock.advance(30_000);
    expect(s.remote('fields', 'a')?.v).toBe(1);
  });

  it('stays saved when only the last check fails', async () => {
    let online = true;
    const s = setup({
      hook() {
        if (!online) throw new GoogleError('offline', 0, 'network');
      },
    });
    await setField(s.docs, 'a', 1);
    await shortly();
    online = false;
    await s.clock.advance(60_000);
    expect(s.docs.state(PAGE).value).toBe('saved');
    expect(await pending(s)).toHaveLength(1);
  });

  it('a restart picks up what the last tab had not sent', async () => {
    const drive = memoryDrive();
    const item = drive.put(PAGE, { schema: 1 });
    const cache = memoryCache();
    const offline = testDevice({
      drive: drive.client(() => {
        throw new GoogleError('offline', 0, 'network');
      }),
      cache,
    });
    await setField(createDocs(offline, 'v', itemsSignal([{ item }])), 'a', 1);
    const docs = createDocs(testDevice({ drive: drive.client(), cache }), 'v', itemsSignal([]));
    await docs.flush();
    expect(drive.json(PAGE)).toMatchObject({ fields: { a: { v: 1 } } });
  });

  it('never overwrites content it cannot read', async () => {
    const s = setup();
    s.drive.put(PAGE, 'not json');
    await setField(s.docs, 'a', 1);
    await shortly();
    expect(s.drive.text(PAGE)).toBe('not json');
    expect(s.docs.state(PAGE).value).toBe('waiting');
  });

  /** An edit that stays unsent, and a new tab of the same browser some days later. */
  async function later(days: number, change: (e: Editor) => void) {
    const drive = memoryDrive();
    const doc = { schema: 1, fields: { a: reg(1, '2026-01-01T00:00:00.000Z') } };
    const item = drive.put(PAGE, doc);
    const cache = memoryCache();
    const offline = testDevice({ drive: drive.client(() => new Promise(() => {})), cache });
    const before = createDocs(offline, 'v', itemsSignal([{ item, doc }]));
    await before.edit({ fileId: PAGE }, change);
    const clock = testClock(Date.parse(START) + days * DAY, shortly);
    const docs = createDocs(
      testDevice({ drive: drive.client(), cache, clock }),
      'v',
      itemsSignal(),
    );
    await docs.flush();
    return { cache, clock, docs, remote: () => drive.json(PAGE) as Doc };
  }

  it('sends an edit however long it had to wait', async () => {
    const s = await later(40, (e) => e.set(['fields', 'b'], 2));
    expect(s.remote().fields?.['b']?.v).toBe(2);
    // The last check still follows.
    expect(await s.cache.outbox('v')).toHaveLength(1);
    await s.clock.advance(60_000);
    expect(await s.cache.outbox('v')).toEqual([]);
  });

  it('sends a deletion that is older than those it purges', async () => {
    const s = await later(100, (e) => e.del(['fields', 'a']));
    expect(s.remote().fields?.['a']).toMatchObject({ del: true });
  });

  it('gives up the last check 30 days after the upload, but no edit that was never sent', async () => {
    const s = setup();
    await setField(s.docs, 'a', 1);
    await shortly();
    s.drive.remove(PAGE);
    await s.clock.advance(60_000);
    expect(await pending(s)).toHaveLength(1);
    await setField(s.docs, 'b', 1);
    await s.clock.advance(30 * DAY);
    await s.docs.flush();
    expect(await pending(s)).toMatchObject([{ patch: { fields: { b: { v: 1 } } } }]);
    expect(s.docs.state(PAGE).value).toBe('waiting');
  });
});

describe('overruled', () => {
  it("offers back a value that somebody else's later one replaced, until it is edited", async () => {
    const s = setup();
    const theirs = reg('theirs', '2028-01-01T00:00:00.000Z');
    s.drive.put(PAGE, { schema: 1, fields: { a: theirs } });
    await setField(s.docs, 'a', 'mine');
    await shortly();
    expect(s.docs.overruled.value).toEqual([
      { fileId: PAGE, path: ['fields', 'a'], mine: reg('mine', START, 'ann'), theirs },
    ]);
    await s.clock.advance(60_000);
    expect(s.docs.overruled.value).toHaveLength(1);
    await setField(s.docs, 'a', 'again');
    expect(s.docs.overruled.value).toEqual([]);
    await shortly();
    expect(s.remote('fields', 'a')?.v).toBe('again');
  });

  it('says nothing about equal values, own values or proposals', async () => {
    const later = '2028-01-01T00:00:00.000Z';
    const s = setup();
    s.drive.put(PAGE, {
      schema: 1,
      fields: { same: reg(1, later), own: reg(2, later, 'ann'), proposed: reg(3, later) },
    });
    await s.docs.edit({ fileId: PAGE }, (e) => {
      e.set(['fields', 'same'], 1);
      e.set(['fields', 'own'], 0);
      e.set(['fields', 'proposed'], 0, { by: 'pipeline' });
    });
    await shortly();
    expect(s.docs.overruled.value).toEqual([]);
  });
});

/** Three people with wrong clocks edit eight fields of one page, and some uploads take 20 seconds. */
async function hostileRun(seed: number): Promise<number> {
  let state = seed;
  const random = () => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return state / 0x80000000;
  };
  const clock = testClock(undefined, shortly);
  const drive = memoryDrive();
  const item = drive.put(PAGE, { schema: 1 });
  const latency: Hook = () => clock.sleep(50 + random() * (random() < 0.05 ? 20_000 : 800));
  const winners = new Map<string, Register>();
  let uploads = 0;

  const hook: Hook = (step, id) => {
    if (step === 'upload') uploads++;
    return latency(step, id);
  };

  const people = ['ann', 'bob', 'cat'].map((me) => {
    const offset = (random() - 0.5) * 600_000;
    const device = testDevice({ drive: drive.client(hook), me, clock, offset });
    const items = itemsSignal([{ item, doc: { schema: 1 } }]);
    return { me, docs: createDocs(device, 'v', items), device };
  });
  const edits = people.flatMap(({ me, docs }) =>
    Array.from({ length: 6 }, async (_, i) => {
      await clock.sleep(random() * 3000);
      const key = `f${Math.floor(random() * 8)}`;
      await setField(docs, key, `${me}-${i}`);
      const mine = docs.get<Doc>(PAGE)?.fields?.[key] as Register;
      const best = winners.get(key);
      if (!best || mine.t > best.t || (mine.t === best.t && mine.by > best.by)) {
        winners.set(key, mine);
      }
    }),
  );
  await clock.advance(400_000);
  await Promise.all(edits);
  for (const { device } of people) expect(await device.cache.outbox('v')).toEqual([]);
  expect((drive.json(PAGE) as Doc).fields).toEqual(Object.fromEntries(winners));
  return uploads;
}

it('hostile edits by three clients lose nothing', async () => {
  for (let seed = 1; seed <= 15; seed++) expect(await hostileRun(seed)).toBeGreaterThan(3);
}, 60_000);

it('two tabs of one browser do not save the same file at once', async () => {
  const drive = memoryDrive();
  const item = drive.put(PAGE, { schema: 1 });
  let running = 0;
  let most = 0;
  const hook: Hook = async (step) => {
    if (step === 'upload') most = Math.max(most, (running += 1));
    await Promise.resolve();
    if (step === 'uploaded') running--;
  };
  const shared = { drive: drive.client(hook), cache: memoryCache(), locks: testLocks() };
  const tabs = [1, 2].map(() => createDocs(testDevice(shared), 'v', itemsSignal([{ item }])));
  await Promise.all(tabs.map((docs, i) => setField(docs, `f${i}`, i)));
  await shortly();
  expect(most).toBe(1);
  expect(drive.json(PAGE)).toMatchObject({ fields: { f0: { v: 0 }, f1: { v: 1 } } });
});

describe('a newer schema', () => {
  it('stops the save, and from then on every edit', async () => {
    vi.resetModules();
    const fresh = await import('./docs.ts');
    const s = setup();
    const docs = fresh.createDocs(s.device, 'v', s.items);
    s.drive.put(PAGE, { schema: 2, future: 1 });
    await setField(docs, 'a', 1);
    await shortly();
    expect(s.drive.json(PAGE)).toEqual({ schema: 2, future: 1 });
    expect(docs.state(PAGE).value).toBe('waiting');
    expect(await pending(s)).toHaveLength(1);
    await expect(setField(docs, 'a', 2)).rejects.toMatchObject({ name: new NewerSchema().name });
  });
});
