import { describe, expect, it } from 'vitest';
import type { ActivityEvent } from '../vault/formats.ts';
import { driveEdits, groupEvents } from './merge.ts';
import type { Trace } from './merge.ts';

const START = Date.UTC(2027, 2, 1, 9);
const MINUTE = 60_000;
const at = (minutes: number) => new Date(START + minutes * MINUTE).toISOString();

let ids = 0;
const event = (minutes: number, type: string, o: Partial<ActivityEvent> = {}): ActivityEvent => ({
  id: `e${(ids += 1)}`,
  t: at(minutes),
  by: 'ann',
  type,
  ...o,
});

describe('changes that no log tells about', () => {
  const record = (minutes: number, o: Partial<Trace> = {}): Trace => ({
    id: 'r1',
    kind: 'record',
    page: 'car',
    createdAt: at(-9999),
    modifiedAt: at(minutes),
    by: 'ann',
    ...o,
  });
  const file = (minutes: number, o: Partial<Trace> = {}) =>
    record(minutes, { id: 'f1', kind: 'file', ...o });
  const found = (
    events: ActivityEvent[],
    trace: Trace,
    o: { now?: number; logged?: string[] } = {},
  ) =>
    driveEdits(events, [trace], {
      now: START + (o.now ?? 9999) * MINUTE,
      logged: new Set(o.logged ?? ['ann', 'bob']),
    });

  it('name who changed what and when', () => {
    expect(found([], record(5))).toEqual([
      { id: `drive/r1/${at(5)}`, t: at(5), by: 'ann', type: 'outside.change', page: 'car' },
    ]);
    expect(found([], file(5, { page: null, createdAt: at(4) }))).toEqual([
      { id: `drive/f1/${at(5)}`, t: at(5), by: 'ann', type: 'outside.add', file: 'f1' },
    ]);
  });

  it.each([
    ['before', 3],
    ['after', 7],
  ])('are left out when an event tells of it two minutes %s', (_, minutes) => {
    expect(found([event(minutes, 'page.update', { page: 'car' })], record(5))).toEqual([]);
  });

  it.each([
    ['too early', event(2.9, 'page.update', { page: 'car' })],
    ['too late', event(7.1, 'page.update', { page: 'car' })],
    ['of somebody else', event(5, 'page.update', { page: 'car', by: 'bob' })],
    ['about another record', event(5, 'page.update', { page: 'boat' })],
  ])('stay when the event is %s', (_, other) => {
    expect(found([other], record(5))).toHaveLength(1);
  });

  it.each([
    [
      'the other end of a connection',
      event(5, 'connection.add', { page: 'sam', data: { id: 'car' } }),
    ],
    ['the record a file has left', event(5, 'file.move', { page: 'boat', file: 'f1' })],
    ['a record that was just made', event(5, 'page.create', { page: 'x', created: ['d1', 'r1'] })],
  ])('know %s', (_, known) => {
    expect(found([known], record(5, { files: ['f1'] }))).toEqual([]);
  });

  it('take of a file only what is done to it or to its whole record', () => {
    expect(found([event(5, 'file.rename', { page: 'car', file: 'f1' })], file(5))).toEqual([]);
    expect(found([event(5, 'page.move', { page: 'car' })], file(5))).toEqual([]);
    expect(found([event(5, 'file.rename', { page: 'car', file: 'f2' })], file(5))).toHaveLength(1);
  });

  it('do not mistake a letter for one, which is saved long after its event', () => {
    const events = [event(0, 'letter.save', { page: 'car', file: 'f1' })];
    expect(found(events, file(200))).toEqual([]);
    expect(found(events, file(-10))).toHaveLength(1);
    expect(found(events, file(2000))).toHaveLength(1);
  });

  it('wait for the log of a member who has one', () => {
    expect(found([], record(5), { now: 9 })).toEqual([]);
    expect(found([], record(5), { now: 10 })).toHaveLength(1);
    expect(found([], record(5), { now: 5, logged: ['bob'] })).toHaveLength(1);
  });
});

describe('the feed of a partial member, who can read no log', () => {
  const trace = (id: string, by: string, minutes: number, o: Partial<Trace> = {}): Trace => ({
    id,
    kind: 'record',
    page: 'car',
    createdAt: at(-9999),
    modifiedAt: at(minutes),
    by,
    ...o,
  });
  const shown = (traces: Trace[], now: number) => {
    const events = driveEdits([], traces, { now: START + now * MINUTE, logged: new Set() });
    const sorted = events.toSorted((a, b) => (a.t < b.t ? -1 : 1));
    return groupEvents(sorted).map(({ event: { by, file, page, type } }) => [
      by,
      type,
      file ?? page,
    ]);
  };

  it('has one entry for each item they see, by whoever changed it last', () => {
    const traces = [
      trace('r1', 'ann', 1),
      trace('f1', 'bob', 3, { kind: 'file', createdAt: at(3) }),
      trace('r2', 'carol', 2, { page: 'boat' }),
      trace('f2', 'ann', 4, { kind: 'file', page: null }),
    ];
    expect(shown(traces, 60)).toEqual([
      ['ann', 'outside.change', 'f2'],
      ['bob', 'outside.add', 'f1'],
      ['carol', 'outside.change', 'boat'],
      ['ann', 'outside.change', 'car'],
    ]);
  });

  it('shows a change at once, because no log will ever tell about it', () => {
    expect(shown([trace('r1', 'ann', 5)], 5)).toEqual([['ann', 'outside.change', 'car']]);
  });

  it('is empty when nothing is shared', () => {
    expect(shown([], 60)).toEqual([]);
  });
});

describe('grouping', () => {
  const types = (events: ActivityEvent[]) => groupEvents(events).map((e) => e.event.type);

  it('shows the newest first', () => {
    expect(types([event(0, 'page.create'), event(1, 'page.archive')])).toEqual([
      'page.archive',
      'page.create',
    ]);
  });

  it('makes one entry of a burst of edits to one record, with all that changed', () => {
    const edit = (minutes: number, ...keys: string[]) =>
      event(minutes, 'page.update', { page: 'car', data: { keys } });
    const events = [
      edit(0, 'plate'),
      event(4, 'page.update', { page: 'boat', data: { keys: ['name'] } }),
      edit(9, 'insurer'),
      edit(18, 'plate', 'notes'),
      edit(28.1, 'title'),
    ];
    const entries = groupEvents(events);
    expect(entries.map(({ event: e, n }) => [e.page, e.t, n, e.data?.['keys']])).toEqual([
      ['car', at(28.1), 1, ['title']],
      ['car', at(18), 3, ['plate', 'insurer', 'notes']],
      ['boat', at(4), 1, ['name']],
    ]);
    expect(entries[1]?.id).toBe(events[0]?.id);
  });

  it('keeps apart what two people did, and what happened in between', () => {
    const o = { page: 'car', data: { keys: ['plate'] } };
    const events = [
      event(0, 'page.update', o),
      event(1, 'page.update', { ...o, by: 'bob' }),
      event(2, 'page.archive', { page: 'car' }),
      event(3, 'page.update', o),
    ];
    expect(groupEvents(events).map(({ n }) => n)).toEqual([1, 1, 1, 1]);
  });

  it('repeats nothing else: three uploads are three entries', () => {
    const upload = (n: number) => event(n, 'file.upload', { page: 'car', file: `f${n}` });
    expect(groupEvents([upload(1), upload(2), upload(3)])).toHaveLength(3);
  });
});

describe('a document from the Inbox', () => {
  const upload = event(0, 'file.upload', { file: 'scan', created: ['scan'] });
  const accept = event(30, 'inbox.accept', {
    file: 'scan',
    page: 'car',
    created: ['folder', 'record', 'folder2', 'record2'],
    data: { tier: 'local', fields: ['plate'], reminders: ['due'], connections: ['sam'] },
  });
  const steps = [
    event(29.1, 'page.create', { page: 'car', created: ['folder', 'record'] }),
    event(29.2, 'file.rename', { file: 'scan' }),
    event(29.2, 'folder.create', { page: 'car', created: ['folder4'] }),
    event(29.3, 'file.file', { file: 'scan', page: 'car' }),
    event(29.4, 'reminder.create', { page: 'car', data: { id: 'due' } }),
    event(29.5, 'page.update', { page: 'car', data: { keys: ['plate', 'files'] } }),
    event(29.6, 'page.create', { page: 'shop', created: ['folder2', 'record2'] }),
    event(29.7, 'connection.add', { page: 'car', data: { id: 'sam' } }),
  ];

  it('is one entry in place of its steps, and the upload knows what came of it', () => {
    const entries = groupEvents([upload, ...steps, accept]);
    expect(entries.map(({ event: e }) => e.type)).toEqual(['inbox.accept', 'file.upload']);
    expect(entries.map(({ outcome }) => outcome)).toEqual([accept, accept]);
  });

  it('hides nothing that somebody did beside it', () => {
    const own = [
      event(20, 'page.update', { page: 'car', data: { keys: ['plate'] } }),
      event(29.1, 'page.create', { page: 'boat', created: ['folder3', 'record3'] }),
      event(29.2, 'file.file', { file: 'other', page: 'car' }),
      event(29.2, 'folder.create', { page: 'boat', created: ['folder5'] }),
      event(29.3, 'reminder.create', { page: 'car', data: { id: 'mine' } }),
      event(29.4, 'page.update', { page: 'car', data: { keys: ['plate', 'notes'] } }),
      event(29.5, 'connection.add', { page: 'car', data: { id: 'max' } }),
      event(29.6, 'page.update', { page: 'car', by: 'bob', data: { keys: ['plate'] } }),
    ];
    expect(groupEvents([...own, accept])).toHaveLength(own.length + 1);
  });

  it('expands to nothing while it waits there', () => {
    expect(groupEvents([upload])[0]?.outcome).toBeUndefined();
  });
});
