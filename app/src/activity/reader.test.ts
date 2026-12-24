import { describe, expect, it } from 'vitest';
import type { DriveItem } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import { memoryDrive } from '../sync/testing.ts';
import type { ActivityEvent } from '../vault/formats.ts';
import { createReader } from './reader.ts';

const event = (id: string, t: string): ActivityEvent => ({ id, t, by: 'ann', type: 'page.update' });
/** `n` events of a month, a minute apart. */
const month = (name: string, n: number, from = 0) =>
  Array.from({ length: n }, (_, i) =>
    event(`${name}/${from + i}`, `${name}-02T10:${String(from + i).padStart(2, '0')}:00.000Z`),
  );

function setup(files: Record<string, ActivityEvent[]>) {
  const memory = memoryDrive();
  const write = (name: string, events: ActivityEvent[]) =>
    memory.put(name, events.map((e) => `${JSON.stringify(e)}\n`).join(''), { name });
  for (const [name, events] of Object.entries(files)) write(name, events);
  const read: string[] = [];
  let failure: Error | null = null;
  const unsent: ActivityEvent[] = [];
  const drive = memory.client((step, id) => {
    if (failure) throw failure;
    if (step === 'content') read.push(id);
  });
  const listed = (): DriveItem[] => [...memory.files.values()].map(({ item }) => item);
  let current = listed;
  const reader = createReader(drive, {
    files: async () => current(),
    unsent: async () => unsent,
  });
  return {
    reader,
    read,
    unsent,
    write,
    remove: (id: string) => memory.remove(id),
    ids: () => reader.events.value?.map(({ id }) => id),
    fail: (error: Error | null) => void (failure = error),
    freeze() {
      const now = listed();
      current = () => now;
    },
  };
}

it('joins the logs of everybody and what is unsent, each event once', async () => {
  const c = event('c', '2027-03-04T00:00:00.000Z');
  const s = setup({
    'ann.jsonl': [event('a', '2027-03-02T00:00:00.000Z'), c],
    'bob.jsonl': [event('b', '2027-03-03T00:00:00.000Z')],
  });
  s.unsent.push(c, event('new', '2027-03-05T00:00:00.000Z'));
  expect(s.reader.events.value).toBeNull();
  await s.reader.refresh();
  expect(s.ids()).toEqual(['a', 'b', 'c', 'new']);
  expect(s.reader.before.value).toBeNull();
});

it('reads only what has changed again', async () => {
  const s = setup({ 'ann.jsonl': month('2027-03', 1), 'bob.jsonl': month('2027-02', 1) });
  await s.reader.refresh();
  s.write('bob.jsonl', month('2027-02', 2));
  await Promise.all([s.reader.refresh(), s.reader.refresh()]);
  expect(s.read).toEqual(['ann.jsonl', 'bob.jsonl', 'bob.jsonl']);
  expect(s.ids()).toHaveLength(3);
});

describe('archives', () => {
  const files = () => ({
    'ann.jsonl': month('2027-03', 25),
    'bob.jsonl': [...month('2027-01', 2), ...month('2027-03', 1, 30)],
    '2027-02.ann.jsonl': month('2027-02', 3),
    '2026-11.ann.jsonl': month('2026-11', 1),
  });

  it('are read one month at a time, and nothing is shown that they could add to', async () => {
    const s = setup(files());
    await s.reader.refresh();
    expect(s.ids()).toHaveLength(26);
    expect(s.reader.before.value).toBe('2027-02');
    expect(s.read).toEqual(['ann.jsonl', 'bob.jsonl']);
    await s.reader.more();
    expect(s.ids()?.slice(0, 5)).toEqual([
      '2027-01/0',
      '2027-01/1',
      '2027-02/0',
      '2027-02/1',
      '2027-02/2',
    ]);
    expect(s.reader.before.value).toBe('2026-11');
    await s.reader.more();
    expect(s.ids()?.[0]).toBe('2026-11/0');
    expect(s.reader.before.value).toBeNull();
    await s.reader.more();
    expect(s.ids()).toHaveLength(32);
    expect(s.read).toHaveLength(4);
  });

  it('are read at once when the rest is short', async () => {
    const s = setup({ ...files(), 'ann.jsonl': month('2027-03', 2) });
    await s.reader.refresh();
    expect(s.ids()).toHaveLength(9);
    expect(s.reader.before.value).toBeNull();
  });

  it('stay open when something new comes in', async () => {
    const s = setup(files());
    await s.reader.refresh();
    await s.reader.more();
    s.write('ann.jsonl', month('2027-03', 26));
    await s.reader.refresh();
    expect(s.ids()).toHaveLength(32);
  });
});

describe('when something fails', () => {
  const offline = new GoogleError('offline', 0, 'network');

  it('keeps what it has and says why', async () => {
    const s = setup({ 'ann.jsonl': month('2027-03', 1) });
    await s.reader.refresh();
    s.write('ann.jsonl', month('2027-03', 2));
    s.fail(offline);
    await s.reader.refresh();
    expect(s.reader.error.value).toBe(offline);
    expect(s.ids()).toHaveLength(1);
    s.fail(null);
    await s.reader.refresh();
    expect(s.reader.error.value).toBeNull();
    expect(s.ids()).toHaveLength(2);
  });

  it('goes on without a log that is gone', async () => {
    const s = setup({ 'ann.jsonl': month('2027-03', 1), 'bob.jsonl': month('2027-02', 1) });
    s.freeze();
    s.remove('bob.jsonl');
    await s.reader.refresh();
    expect(s.ids()).toEqual(['2027-03/0']);
  });
});
