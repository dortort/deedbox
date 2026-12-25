import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import { settle } from '../../core/testing.ts';
import { panelsFor } from '../../features.ts';
import { route } from '../../shell/router.ts';
import { openIncoming } from '../../store/db.ts';
import { clearQueue, queue } from '../../uploads/queue.ts';
import type { OpenVault } from '../../vault/open.ts';
import { addShared, look } from './adding.ts';
import feature from './feature.ts';
import { adding, forgetShares, shares, takeIn, waiting } from './shares.ts';

const HOUR = 3_600_000;
const PDF = 'application/pdf';

let w: World;
let v: OpenVault;
beforeEach(async () => {
  w = world();
  const ann = w.person('ann');
  const inbox = [{ name: 'Known.pdf', content: 'the same' }];
  v = await w.open(ann, await seedVault(w.google, ann, { name: 'Home', inbox }));
});
afterEach(() => {
  clearQueue();
  forgetShares();
});

/** As the service worker leaves it. */
async function hold(id: string, hoursAgo: number, files: File[]): Promise<void> {
  const db = await openIncoming(v.app.cache.name);
  const createdAt = new Date(w.clock.now() - hoursAgo * HOUR).toISOString();
  const meta = { names: files.map(({ name }) => name) };
  await db.put('files', { id, kind: 'shared', createdAt, meta, parts: files });
  db.close();
}
const pdf = (name: string, text = name) => new File([text], name, { type: PDF });
const ids = async () => (await v.app.cache.drafts('shared')).map(({ id }) => id);
const only = () => {
  const [share] = shares.value;
  if (!share) throw new Error('nothing is shared');
  return share;
};

it('takes over what was shared, and lets go of it after a day', async () => {
  await hold('old', 25, [pdf('Old.pdf')]);
  await hold('new', 23, [pdf('Policy.pdf')]);
  await takeIn(v.app);
  expect(await v.app.cache.incomingCount()).toBe(0);
  expect(await ids()).toEqual(['new']);
  const share = only();
  expect(share.files.map(({ name, type }) => [name, type])).toEqual([['Policy.pdf', PDF]]);
  await takeIn(v.app);
  expect(only()).toBe(share);

  await w.clock.advance(2 * HOUR);
  await takeIn(v.app);
  expect(shares.value).toEqual([]);
  expect(await ids()).toEqual([]);
});

it('says of each file whether it can be added', async () => {
  const photo = (name: string) => new File([name || 'photo'], name, { type: 'image/jpeg' });
  await hold('a', 0, [
    pdf('Copy.pdf', 'the same'),
    photo(''),
    photo('image.jpg'),
    new File(['other'], 'image.jpg', { type: 'image/jpeg' }),
    new File(['<script>'], 'Statement.pdf', { type: 'text/html' }),
    new File(['MZ'], 'setup.exe', { type: 'application/x-msdownload' }),
  ]);
  await takeIn(v.app);
  const found = await look(v, only());
  expect(found.find(({ name }) => name === 'Statement.pdf')?.file.type).toBe(PDF);
  expect(found.map(({ name, refusal, existing }) => [name, refusal, existing?.item.name])).toEqual([
    ['Copy.pdf', null, 'Known.pdf'],
    ['Shared file.jpg', null, undefined],
    ['image.jpg', null, undefined],
    ['image (2).jpg', null, undefined],
    ['Statement.pdf', null, undefined],
    ['setup.exe', 'type', undefined],
  ]);
});

it('puts the files into the Inbox and keeps its copy until they are there', async () => {
  await hold('a', 0, [pdf('Policy.pdf'), pdf('Receipt.pdf')]);
  await takeIn(v.app);
  w.google.fail((r) => r.method === 'PUT', new Response('', { status: 400 }));
  const files = await look(v, only());
  const done = addShared(v, only(), files, { to: 'inbox' });
  await expect
    .poll(() => queue.value.map(({ status }) => status).toSorted())
    .toEqual(['done', 'failed']);
  expect(await ids()).toEqual(['a']);
  expect([...adding.value]).toEqual(['a']);
  expect(waiting.value).toEqual([]);
  // A day later it is still not let go of, because it is on its way.
  await w.clock.advance(25 * HOUR);
  await takeIn(v.app);
  expect(await ids()).toEqual(['a']);

  const failed = queue.value.find(({ status }) => status === 'failed');
  const { cancel } = await import('../../uploads/queue.ts');
  cancel(failed?.key ?? 0);
  await done;
  expect(await ids()).toEqual([]);
  expect(adding.value.size).toBe(0);
  const added = [...v.model.files.value.values()].filter(({ item }) =>
    ['Policy.pdf', 'Receipt.pdf'].includes(item.name),
  );
  expect(added.map(({ status, item }) => [status, item.appProperties?.['vf.src']])).toEqual([
    ['inbox', 'share'],
  ]);
});

it('goes on after a new sign-in when the session has ended', async () => {
  await hold('a', 0, [pdf('Policy.pdf')]);
  await takeIn(v.app);
  const files = await look(v, only());
  w.google.expireTokens(w.person('ann'));
  const done = addShared(v, only(), files, { to: 'inbox' });
  await expect.poll(() => queue.value[0]?.status).toBe('paused');
  expect(await ids()).toEqual(['a']);
  await v.app.auth.renew();
  await done;
  expect(await ids()).toEqual([]);
  expect(w.tree('Home/Inbox')).toContain('Home/Inbox/Policy.pdf');
});

it('offers what waits on every screen but its own, until the sign-out', async () => {
  await hold('a', 0, [pdf('Policy.pdf')]);
  const vault = signal<OpenVault | null>(null);
  const stop = feature.start?.({ ...v.app, vault });
  const banners = () => panelsFor('banner', { vault: v }, [feature]).map(({ id }) => id);
  await settle();
  expect(banners()).toEqual([]);
  vault.value = v;
  await expect.poll(banners).toEqual(['intake.shared']);
  expect(route.value.path).not.toContain('shared');
  await v.app.auth.signOut();
  stop?.();
  expect(banners()).toEqual([]);
  expect(await v.app.cache.incomingCount()).toBe(0);
  expect(await ids()).toEqual([]);
});
