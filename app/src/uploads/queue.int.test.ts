import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { App } from '../app.ts';
import { createVault, openVault } from '../vault/open.ts';
import type { OpenVault } from '../vault/open.ts';
import type { FileDest } from '../vault/ops/files.ts';
import { createPage, trashPage } from '../vault/ops/pages.ts';
import { cancel, clearDone, clearQueue, enqueue, queue, retry } from './queue.ts';

const MINUTE = 60_000;
const CHUNK = 256 * 1024;
const INBOX: FileDest = { to: 'inbox' };
const O = { source: 'upload' };

let w: World;
let ann: FakeUser;
let app: App;
let v: OpenVault;
beforeEach(async () => {
  w = world();
  ann = w.person('ann');
  app = await w.app(ann);
  v = await openVault(app, await createVault(app, { name: 'Home' }));
  await w.clock.advance(3 * MINUTE);
});
afterEach(clearQueue);

const file = (name: string, size = 10) => {
  const bytes = new Uint8Array(size).map((_, i) => (i * 31 + (i >> 8)) % 251);
  return new File([bytes], name, { type: 'application/pdf' });
};
const isPut = (r: Request) => r.method === 'PUT';
const statuses = () => queue.value.map(({ name, status }) => `${name} ${status}`);
const inbox = () => w.tree('Home/Inbox').slice(1);
const go = () => w.clock.advance(0);

describe('enqueue', () => {
  it('sends two at a time and gives the IDs in the order of the files', async () => {
    const seen = new Set<string>();
    const stop = queue.subscribe(() => seen.add(statuses().join(', ')));
    const ids = await enqueue(v, INBOX, [file('a.pdf'), file('b.pdf'), file('c.pdf')], O);
    stop();
    expect(ids.map((id) => v.model.files.value.get(id)?.item.name)).toEqual([
      'a.pdf',
      'b.pdf',
      'c.pdf',
    ]);
    expect(seen).toContain('a.pdf waiting, b.pdf waiting, c.pdf waiting');
    expect(seen).toContain('a.pdf uploading, b.pdf uploading, c.pdf waiting');
    expect([...seen].some((s) => (s.match(/uploading/g) ?? []).length > 2)).toBe(false);
    expect(statuses()).toEqual(['a.pdf done', 'b.pdf done', 'c.pdf done']);
    expect(queue.value.map(({ fileId, sent }) => [fileId, sent])).toEqual(
      ids.map((id) => [id, 10]),
    );
  });

  it('gives a file its shown name and its type', async () => {
    const scan = file('scan.pdf');
    const names = new Map([[scan, 'scan (2024).pdf']]);
    const [id = ''] = await enqueue(v, INBOX, [scan], { ...O, names, docType: 'family.passport' });
    expect(queue.value[0]?.name).toBe('scan (2024).pdf');
    const item = v.model.files.value.get(id)?.item;
    expect(item).toMatchObject({ name: 'scan (2024).pdf', originalFilename: 'scan.pdf' });
    expect(item?.appProperties?.['vf.type']).toBe('family.passport');
  });

  it('shows a finished batch until the next one starts', async () => {
    await enqueue(v, INBOX, [file('a.pdf')], O);
    await enqueue(v, INBOX, [file('b.pdf')], O);
    expect(statuses()).toEqual(['b.pdf done']);
    clearDone();
    expect(statuses()).toEqual([]);
  });
});

it.each([0, 1, CHUNK, 3 * CHUNK, 10 * CHUNK - 1])(
  'goes on after a connection that dropped when %i bytes had arrived',
  async (arrived) => {
    const deed = file('deed.pdf', 10 * CHUNK + 17);
    let sent: number | null = null;
    const ranges: (string | null)[] = [];
    const kept = Math.floor(arrived / CHUNK) * CHUNK;
    const flaky = await w.app(ann, {
      async before(r) {
        if (isPut(r)) ranges.push(r.headers.get('content-range'));
        if (!isPut(r) || sent !== null) return;
        sent = arrived;
        // The browser had sent this much of the body when the line went dead.
        const part = (await r.clone().blob()).slice(0, kept);
        if (part.size > 0) {
          const range = `bytes 0-${part.size - 1}/${deed.size}`;
          const headers = new Headers(r.headers);
          headers.set('Content-Range', range);
          await w.google.handle(new Request(r.url, { method: 'PUT', headers, body: part }));
        }
        throw new TypeError('fetch failed');
      },
    });
    const at = await openVault(flaky, { id: v.id, name: 'Home', driveId: null, role: 'owner' });
    const done = enqueue(at, INBOX, [deed], O);
    await w.clock.advance(MINUTE);
    const [id = ''] = await done;
    // Nothing that had arrived is sent again. Without any of it, a new session starts.
    const rest = kept > 0 ? `bytes ${kept}-${deed.size - 1}/${deed.size}` : null;
    expect(ranges).toEqual([null, `bytes */${deed.size}`, rest]);
    expect(inbox()).toEqual(['Home/Inbox/deed.pdf']);
    const stored = w.google.files.get(id)?.content;
    const original = new Uint8Array(await deed.arrayBuffer());
    expect(stored && Buffer.from(stored).equals(original)).toBe(true);
  },
);

describe('while the session has ended', () => {
  it('waits, says so, and goes on after a new sign-in', async () => {
    await w.clock.advance(61 * MINUTE);
    const done = enqueue(v, INBOX, [file('a.pdf'), file('b.pdf'), file('c.pdf')], O);
    await go();
    expect(statuses()).toEqual(['a.pdf paused', 'b.pdf paused', 'c.pdf paused']);
    expect(inbox()).toEqual([]);
    await app.auth.renew();
    expect(await done).toHaveLength(3);
    expect(inbox()).toEqual(['Home/Inbox/a.pdf', 'Home/Inbox/b.pdf', 'Home/Inbox/c.pdf']);
  });
});

describe('a file that fails', () => {
  it('says why, holds up the result, and is there once after another try', async () => {
    // Drive has the whole file, but no answer arrives.
    let isDown = true;
    const flaky = await w.app(ann, {
      after(r) {
        if (isDown && isPut(r)) throw new TypeError('fetch failed');
      },
    });
    const at = await openVault(flaky, { id: v.id, name: 'Home', driveId: null, role: 'owner' });
    let ids: string[] | null = null;
    void enqueue(at, INBOX, [file('a.pdf')], O).then((all) => (ids = all));
    await w.clock.advance(5 * MINUTE);
    expect(queue.value).toMatchObject([{ status: 'failed', problem: 'offline', fileId: null }]);
    expect(ids).toBeNull();
    isDown = false;
    const key = queue.value[0]?.key ?? 0;
    retry(key);
    expect(statuses()).toEqual(['a.pdf waiting']);
    await w.clock.advance(MINUTE);
    expect(ids).toHaveLength(1);
    expect(inbox()).toEqual(['Home/Inbox/a.pdf']);
    retry(key);
    expect(statuses()).toEqual(['a.pdf done']);
  });

  it('can be given up', async () => {
    const pageId = await createPage(v, { type: 'family.pet', title: 'Rex' });
    await trashPage(v, pageId);
    const done = enqueue(v, { to: 'page', pageId }, [file('a.pdf')], O);
    await go();
    expect(queue.value).toMatchObject([{ status: 'failed', problem: 'no-access' }]);
    cancel(queue.value[0]?.key ?? 0);
    expect(await done).toEqual([]);
    expect(queue.value).toEqual([]);
  });
});

describe('cancel', () => {
  it('stops one that is under way or waiting, and leaves the others alone', async () => {
    w.google.fail(isPut, 'network', 100);
    const done = enqueue(v, INBOX, [file('a.pdf'), file('b.pdf'), file('c.pdf')], O);
    await go();
    const [a, , c] = queue.value;
    cancel(a?.key ?? 0);
    cancel(c?.key ?? 0);
    expect(statuses()).toEqual(['b.pdf uploading']);
    cancel(queue.value[0]?.key ?? 0);
    expect(await done).toEqual([]);
    await w.clock.advance(5 * MINUTE);
    expect(inbox()).toEqual([]);
  });

  it('comes too late for a file that is in Drive', async () => {
    await enqueue(v, INBOX, [file('a.pdf')], O);
    cancel(queue.value[0]?.key ?? 0);
    expect(statuses()).toEqual(['a.pdf done']);
  });
});
