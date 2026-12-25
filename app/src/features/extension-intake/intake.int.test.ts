import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHUNK_BYTES } from '../../../../extension/protocol.ts';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import { deferred, settle, testLocks } from '../../core/testing.ts';
import { cancel, clearQueue, queue } from '../../uploads/queue.ts';
import type { OpenVault, VaultRef } from '../../vault/open.ts';
import type { FileDest } from '../../vault/ops/files.ts';
import { openPages } from '../../vault/rights.ts';
import { connect } from './client.ts';
import { look, phase, reset, rows, take } from './intake.ts';
import { scripted } from './scripted.testing.ts';
import type { Scripted } from './scripted.testing.ts';

const INBOX: FileDest = { to: 'inbox' };

let w: World;
let ann: FakeUser;
let ref: VaultRef;
let v: OpenVault;
beforeEach(async () => {
  w = world();
  ann = w.person('ann');
  ref = await seedVault(w.google, ann, { name: 'Home', pages: [] });
  v = await w.open(ann, ref);
});
afterEach(() => {
  clearQueue();
  reset();
  vi.restoreAllMocks();
});

const file = (name: string, size = 10) => {
  const seed = name.charCodeAt(0);
  return new File([new Uint8Array(size).map((_, i) => (i * 31 + (i >> 8) + seed) % 251)], name, {
    type: 'application/pdf',
  });
};
const inbox = () =>
  [...w.google.files.values()].filter(
    ({ trashed, appProperties }) => !trashed && appProperties?.['vf.src'] === 'extension',
  );
const names = () =>
  inbox()
    .map(({ name }) => name)
    .toSorted();
const shown = () => rows.value.map(({ name, status }) => `${name} ${status}`);
const bring = async (from: Scripted, o: { to?: OpenVault; retry?: boolean } = {}) => {
  await look(from.extension);
  await take(o.to ?? v, INBOX, from.extension, { ...(o.retry && { retry: true }) });
};
const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

describe('what waits in the extension', () => {
  it('arrives in the Inbox byte for byte, and only then leaves the extension', async () => {
    const large = file('large.pdf', CHUNK_BYTES + 17);
    const from = scripted(file('a.pdf'), large);
    const heldAtUpload: number[] = [];
    v = await w.open(ann, ref, {
      after: (r) => {
        if (r.method === 'PUT') heldAtUpload.push(from.held.size);
      },
    });
    await bring(from);
    expect(names()).toEqual(['a.pdf', 'large.pdf']);
    const stored = inbox().find(({ name }) => name === 'large.pdf');
    const original = Buffer.from(await large.arrayBuffer());
    expect(stored?.content && original.equals(stored.content)).toBe(true);
    expect(stored?.appProperties).toMatchObject({ 'vf.status': 'inbox', 'vf.src': 'extension' });
    expect(heldAtUpload.length).toBeGreaterThanOrEqual(2);
    expect(heldAtUpload[0]).toBe(2);
    expect(from.held.size).toBe(0);
    expect(shown()).toEqual(['a.pdf done', 'large.pdf done']);
    expect(from.asked.filter(({ t }) => t === 'ack')).toContainEqual({
      t: 'ack',
      id: 'large.pdf',
      fileId: stored?.id,
    });
  });

  it('is stored with the type that its name stands for', async () => {
    await bring(scripted(new File(['<script>'], 'Statement.pdf', { type: 'text/html' })));
    expect(inbox().map(({ name, mimeType }) => [name, mimeType])).toEqual([
      ['Statement.pdf', 'application/pdf'],
    ]);
  });

  it('is asked for again after a tab was closed halfway', async () => {
    const from = scripted(file('a.pdf'), file('b.pdf'));
    const cut = deferred();
    from.before = (message) =>
      message.t === 'chunk' && message.id === 'b.pdf' ? cut.promise : undefined;
    void bring(from);
    await vi.waitFor(() => expect(shown()).toEqual(['a.pdf done', 'b.pdf fetching']));
    reset();
    cut.resolve();
    await settle();
    expect([[...from.held.keys()], names(), rows.value]).toEqual([['b.pdf'], ['a.pdf'], []]);

    from.before = () => undefined;
    const next = await w.open(ann, ref);
    await bring(from, { to: next });
    expect([from.held.size, names()]).toEqual([0, ['a.pdf', 'b.pdf']]);
  });

  it('is not added twice when the tab closed between the upload and the word to the extension', async () => {
    const from = scripted(file('a.pdf'));
    from.before = (message) => (message.t === 'ack' ? null : undefined);
    await bring(from);
    expect([from.held.size, names()]).toEqual([1, ['a.pdf']]);
    reset();

    from.before = () => undefined;
    const next = await w.open(ann, ref);
    await bring(from, { to: next });
    expect([from.held.size, names()]).toEqual([0, ['a.pdf']]);
    expect(shown()).toEqual(['a.pdf known']);
    expect(rows.value[0]?.fileId).toBe(inbox()[0]?.id);
  });

  it('waits for a sign-in, and then compares with what Drive has by now', async () => {
    const locks = testLocks();
    const name = 'browser';
    const first = await w.open(ann, ref, { name, locks });
    await first.feed.poll();
    first.feed.stop();
    // The cache of that browser was closed before it heard of the upload.
    const from = scripted(file('a.pdf'));
    from.before = (message) => (message.t === 'ack' ? null : undefined);
    await bring(from);
    reset();
    from.before = () => undefined;

    const expired = await w.open(ann, ref, { name, locks, stayExpired: true });
    void bring(from, { to: expired });
    await settle();
    expect(shown()).toEqual(['a.pdf waiting']);
    await expired.app.auth.renew();
    await settle(120);
    expect(shown()).toEqual(['a.pdf known']);
    expect(names()).toEqual(['a.pdf']);
  });

  it('is taken by one tab only', async () => {
    const from = scripted(file('a.pdf'));
    const locks = testLocks();
    const [one, two] = [await w.open(ann, ref, { locks }), await w.open(ann, ref, { locks })];
    const hold = deferred<boolean>();
    void one.app.locks.run('extension:a.pdf', () => hold.promise);
    await bring(from, { to: two });
    expect([shown(), names()]).toEqual([['a.pdf elsewhere'], []]);
    hold.resolve(true);
    await settle();
    await bring(from, { to: two, retry: true });
    expect(names()).toEqual(['a.pdf']);
  });

  it('is told once about an item, however often somebody looks', async () => {
    const from = scripted(file('a.pdf'));
    await Promise.all([bring(from), bring(from)]);
    await settle();
    await bring(from);
    expect(names()).toEqual(['a.pdf']);
    expect(from.asked.filter(({ t }) => t === 'ack')).toHaveLength(1);
    expect(shown()).toEqual(['a.pdf done']);
  });

  it('that another tab has added meanwhile goes from the list', async () => {
    const from = scripted(file('a.pdf'), file('b.pdf'));
    await look(from.extension);
    from.held.delete('a.pdf');
    await take(v, INBOX, from.extension);
    expect([shown(), names()]).toEqual([['b.pdf done'], ['b.pdf']]);
  });
});

describe('what cannot be added', () => {
  it('stays in the extension when its type is not taken', async () => {
    const from = scripted(new File(['x'], 'setup.exe'), file('a.pdf'));
    await bring(from);
    expect(shown()).toEqual(['setup.exe refused', 'a.pdf done']);
    expect([...from.held.keys()]).toEqual(['setup.exe']);
    expect(from.asked).not.toContainEqual({ t: 'chunk', id: 'setup.exe', from: 0 });
  });

  it('stays when somebody stops the upload, until they ask for it again', async () => {
    const from = scripted(file('a.pdf'));
    w.google.delay((r) => r.method === 'PUT', 50);
    const bringing = bring(from);
    await vi.waitFor(() => expect(queue.value).toHaveLength(1));
    cancel(rows.value[0]?.upload ?? -1);
    await bringing;
    expect(shown()).toEqual(['a.pdf stopped']);
    expect(from.held.size).toBe(1);
    await bring(from);
    expect(shown()).toEqual(['a.pdf stopped']);
    await bring(from, { retry: true });
    expect([shown(), names(), from.held.size]).toEqual([['a.pdf done'], ['a.pdf'], 0]);
  });

  it.each([
    ['no answer', null],
    ['something else', { data: 5 }],
    ['a part that is short', { data: 'AAAA' }],
    ['no base64', { data: '***' }],
  ])('stays after %s', async (_what, reply) => {
    const warn = quiet();
    const from = scripted(file('a.pdf'));
    from.before = (message) => (message.t === 'chunk' ? reply : undefined);
    await bring(from);
    expect([shown(), names(), from.held.size]).toEqual([['a.pdf failed'], [], 1]);
    expect(warn).toHaveBeenCalledTimes(1);
    from.before = () => undefined;
    await bring(from, { retry: true });
    expect(shown()).toEqual(['a.pdf done']);
  });

  it('is not even asked for while there is no connection', async () => {
    const from = scripted(file('a.pdf'));
    const offline = { ...v, editable: { peek: () => false } } as unknown as OpenVault;
    await bring(from, { to: offline });
    expect(shown()).toEqual(['a.pdf waiting']);
    expect(from.asked).toEqual([{ t: 'list' }]);
  });
});

it('shows nothing of the last household, and lets its uploads finish', async () => {
  const from = scripted(file('a.pdf'));
  w.google.delay((r) => r.method === 'PUT', 50);
  const bringing = bring(from);
  await vi.waitFor(() => expect(shown()).toEqual(['a.pdf uploading']));
  reset();
  expect([rows.value, phase.value]).toEqual([[], 'looking']);
  await look(from.extension);
  await bringing;
  expect([rows.value, names(), from.held.size]).toEqual([[], ['a.pdf'], 0]);
});

describe('a stranger in place of the extension', () => {
  const file1 = { id: 'x', name: 'a.pdf', type: 'application/pdf', size: 1 };
  const listing = (items: unknown) =>
    connect('id', () => ({ sendMessage: (_id, _message, respond) => respond({ items }) })).list();

  it('is no extension without a channel, an answer or a list', async () => {
    expect(await connect('id', () => undefined).list()).toBeNull();
    const dead = { lastError: { message: 'Receiving end does not exist.' } };
    const sendMessage = (_id: string, _message: unknown, respond: (r: unknown) => void) =>
      respond(undefined);
    expect(await connect('id', () => ({ ...dead, sendMessage })).list()).toBeNull();
    expect(await listing('many')).toBeNull();
    await look(connect('id', () => undefined));
    expect(phase.value).toBe('missing');
  });

  it.each([
    null,
    'a.pdf',
    { ...file1, id: '' },
    { ...file1, id: 5 },
    { ...file1, name: null },
    { ...file1, type: undefined },
    { ...file1, size: -1 },
    { ...file1, size: 0.5 },
    { ...file1, size: '1' },
    { ...file1, size: Number.MAX_SAFE_INTEGER },
  ])('cannot list %j', async (item) => {
    expect(await listing([item, file1])).toEqual([file1]);
  });

  it('cannot give a file a dangerous name or type', async () => {
    const [item] = (await listing([
      { ...file1, name: '../..\\\u0000evil:  name.pdf', type: 'text/html;x="' },
    ])) ?? [null];
    expect(item).toMatchObject({ name: '.. .. evil name.pdf', type: '' });
    const [long] = (await listing([{ ...file1, name: `${'😀'.repeat(300)}.pdf` }])) ?? [null];
    expect(long?.name).toMatch(/^(😀)+\.pdf$/u);
    expect(long?.name.length).toBeLessThanOrEqual(255);
  });
});

const shared = async (as: SeedRole) => {
  const pages = [{ type: 'insurance.home', title: 'House', id: 'house', files: [] }];
  w = world();
  const bea = w.person('bea');
  return w.open(bea, await seedVault(w.google, bea, { name: 'Rivers', pages }, { as }));
};
const add = async (to: OpenVault, dest: FileDest) => {
  const from = scripted(file('claim.pdf'));
  await look(from.extension);
  await take(to, dest, from.extension);
  expect(from.held.size).toBe(0);
  return inbox().find(({ name }) => name === 'claim.pdf');
};

describe('in the household of somebody else', () => {
  it('a full member adds to the Inbox', async () => {
    const added = await add(await shared('full'), INBOX);
    expect(added?.appProperties).toMatchObject({ 'vf.src': 'extension', 'vf.status': 'inbox' });
  });

  it('a partial editor adds to a record', async () => {
    const theirs = await shared('partial-edit');
    expect(openPages(theirs).map(({ id }) => id)).toEqual(['house']);
    const added = await add(theirs, { to: 'page', pageId: 'house' });
    expect(added?.appProperties).toMatchObject({ 'vf.src': 'extension', 'vf.status': 'filed' });
    const { files } = theirs.model.pages.value.get('house')?.doc ?? {};
    expect(files?.[added?.id ?? '']?.v?.source).toBe('extension');
  });

  it('a viewer has no record to choose', async () => {
    expect(openPages(await shared('partial-view'))).toEqual([]);
  });
});
