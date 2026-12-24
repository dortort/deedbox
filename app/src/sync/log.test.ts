import { describe, expect, it } from 'vitest';
import type { NewItem } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import type { Cache } from '../store/cache.ts';
import type { ActivityEvent } from '../vault/formats.ts';
import { createLog } from './log.ts';
import { memoryCache, memoryDrive, shortly, testDevice } from './testing.ts';
import type { Hook } from './testing.ts';

const LIVE: NewItem = {
  name: 'ann.jsonl',
  parents: ['activity'],
  mimeType: 'application/x-ndjson',
  appProperties: { 'vf.kind': 'activity' },
};
const event = (n: number, extra: Partial<ActivityEvent> = {}): ActivityEvent => ({
  id: `e${String(n).padStart(5, '0')}`,
  t: `2027-01-01T00:00:00.${String(n % 1000).padStart(3, '0')}Z`,
  by: 'ann',
  type: 'page.update',
  ...extra,
});
const big = (n: number) => event(n, { title: 'é'.repeat(500) });
const lines = (text = '') =>
  text
    .split('\n')
    .filter(Boolean)
    .map((line) => (JSON.parse(line) as ActivityEvent).id);
const ndjson = (events: ActivityEvent[]) => events.map((e) => `${JSON.stringify(e)}\n`).join('');

function setup(o: { hook?: Hook; cache?: Cache; drive?: ReturnType<typeof memoryDrive> } = {}) {
  const drive = o.drive ?? memoryDrive();
  if (!o.drive) drive.put('live', '', LIVE);
  let uploads = 0;
  const hook: Hook = (step, id) => {
    if (step === 'upload') uploads++;
    return o.hook?.(step, id);
  };
  const device = testDevice({ drive: drive.client(hook), ...(o.cache && { cache: o.cache }) });
  const options = { fileId: 'live', create: LIVE, vaultId: 'v', space: 'drive' } as const;
  const log = createLog(device, options);
  const pending = async () => (await device.cache.events('v')).length;
  return { drive, device, log, pending, clock: device.clock, uploads: () => uploads };
}

describe('when it uploads', () => {
  it('waits for ten idle seconds and sends everything at once', async () => {
    const s = setup();
    await s.log.append(event(1));
    await s.clock.advance(9000);
    await s.log.append(event(2));
    await s.clock.advance(9000);
    expect(s.uploads()).toBe(0);
    await s.clock.advance(1000);
    expect(lines(s.drive.text('live'))).toEqual(['e00001', 'e00002']);
    expect(s.uploads()).toBe(1);
  });

  it('does not wait at twenty events, or when asked', async () => {
    const s = setup();
    for (let i = 0; i < 19; i++) await s.log.append(event(i));
    await shortly();
    expect(s.uploads()).toBe(0);
    await s.log.append(event(19));
    await shortly();
    expect(lines(s.drive.text('live'))).toHaveLength(20);

    const asked = setup();
    await asked.log.flush();
    expect(asked.uploads()).toBe(0);
    await asked.log.append(event(1));
    await asked.log.flush();
    expect(asked.uploads()).toBe(1);
  });

  it('tries again by itself after the network was gone', async () => {
    let online = false;
    const s = setup({
      hook() {
        if (!online) throw new GoogleError('offline', 0, 'network');
      },
    });
    await s.log.append(event(1));
    await s.clock.advance(10_000);
    online = true;
    await s.clock.advance(30_000);
    expect(lines(s.drive.text('live'))).toEqual(['e00001']);
  });
});

it('keeps events until a check a minute later has found them', async () => {
  const s = setup();
  await s.log.append(event(1));
  await s.log.flush();
  await s.clock.advance(59_000);
  expect(await s.pending()).toBe(1);
  s.drive.put('live', '', LIVE);
  await s.clock.advance(1000);
  expect(lines(s.drive.text('live'))).toEqual(['e00001']);
  expect(await s.pending()).toBe(1);
  await s.clock.advance(60_000);
  expect(await s.pending()).toBe(0);
});

it('two devices of one person end with every event, in order and once', async () => {
  const drive = memoryDrive();
  drive.put('live', '', LIVE);
  const [phone, laptop] = [setup({ drive }), setup({ drive })];
  await phone.log.append(event(3));
  await phone.log.append(event(1));
  await laptop.log.append(event(2));
  await laptop.log.append(event(1));
  await Promise.all([phone.log.flush(), laptop.log.flush()]);
  for (let i = 0; i < 3; i++) for (const s of [phone, laptop]) await s.clock.advance(60_000);
  expect(lines(drive.text('live'))).toEqual(['e00001', 'e00002', 'e00003']);
  expect(await laptop.pending()).toBe(0);
});

describe('read', () => {
  it('joins the file with what has not been sent, without cache keys', async () => {
    const s = setup();
    s.drive.put('live', `${ndjson([event(2)])}not json\n`, LIVE);
    await s.log.append(event(1));
    await s.log.append(event(2));
    expect(await s.log.read()).toEqual([event(1), event(2)]);
  });

  it('of a file that does not exist yet gives the events of this device', async () => {
    const s = setup();
    s.drive.remove('live');
    await s.log.append(event(1));
    expect(await s.log.read()).toEqual([event(1)]);
    await s.log.flush();
    expect(s.drive.files.get('live')?.item).toMatchObject({ name: 'ann.jsonl' });
  });

  it('does not pass an outage off as an empty history', async () => {
    const s = setup({
      hook() {
        throw new GoogleError('offline', 0, 'network');
      },
    });
    await expect(s.log.read()).rejects.toMatchObject({ kind: 'offline' });
  });
});

it('sends what an earlier tab left behind', async () => {
  const cache = memoryCache();
  await setup({ cache }).log.append(event(1));
  const next = setup({ cache });
  await next.log.flush();
  expect(lines(next.drive.text('live'))).toEqual(['e00001']);
});

describe('at 512 KB', () => {
  const older = Array.from({ length: 500 }, (_, i) => big(i));

  it('moves the older half to a file of its month, tagged like the live one', async () => {
    const s = setup();
    s.drive.put('live', ndjson(older), LIVE);
    await s.log.append(big(500));
    await s.log.flush();
    const archive = [...s.drive.files.values()].find(({ item }) => item.name.startsWith('2027-01'));
    expect(archive?.item).toMatchObject({ ...LIVE, name: '2027-01.ann.jsonl' });
    const [old, live] = [lines(archive?.text), lines(s.drive.text('live'))];
    expect([old.length, live.length]).toEqual([251, 250]);
    expect([...old, ...live]).toEqual([...older, big(500)].map(({ id }) => id));
    await s.clock.advance(60_000);
    expect(await s.pending()).toBe(0);
  });

  it('adds to an archive that exists, looking only beside the live file', async () => {
    const s = setup();
    const archived = { ...LIVE, name: '2027-01.ann.jsonl' };
    s.drive.put('old', ndjson([event(900)]), archived);
    s.drive.put('live', ndjson(older), LIVE);
    await s.log.append(big(500));
    await s.log.flush();
    expect(s.drive.files.size).toBe(2);
    expect(lines(s.drive.text('old'))).toHaveLength(252);
    expect(s.drive.lists).toEqual(["name='2027-01.ann.jsonl' and 'activity' in parents"]);
  });

  it('late events that belong in the archive are checked there and stay out of the live file', async () => {
    const s = setup();
    s.drive.put('live', ndjson(older.slice(1)), LIVE);
    await s.log.append(big(0));
    await s.log.append(big(500));
    await s.log.flush();
    const uploads = s.uploads();
    await s.clock.advance(60_000);
    expect(await s.pending()).toBe(0);
    expect(s.uploads()).toBe(uploads);
    expect(lines(s.drive.text('live'))).toHaveLength(250);
  });

  it('stopping between the two writes loses nothing', async () => {
    let stop = true;
    const s = setup({
      hook(step, id) {
        if (stop && step === 'upload' && id === 'live' && s.uploads() > 2) {
          throw new GoogleError('offline', 0, 'network');
        }
      },
    });
    s.drive.put('live', ndjson(older), LIVE);
    await s.log.append(big(500));
    await expect(s.log.flush()).rejects.toMatchObject({ kind: 'offline' });
    expect(lines(s.drive.text('live'))).toHaveLength(501);
    stop = false;
    await s.log.append(big(501));
    await s.log.flush();
    const all = new Set([...s.drive.files.values()].flatMap(({ text }) => lines(text)));
    expect(all.size).toBe(502);
    expect(lines(s.drive.text('live')).length).toBeLessThan(300);
  });
});
