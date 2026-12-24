import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { App } from '../app.ts';
import { onDevice } from '../offline/copies.ts';
import { openContent } from './content.ts';
import { createVault, openVault } from './open.ts';
import type { OpenVault, VaultRef } from './open.ts';
import { uploadTo } from './ops/files.ts';

const DAY = 86_400_000;

let w: World;
let ann: FakeUser;
let app: App;
let ref: VaultRef;
let v: OpenVault;
let id: string;
beforeEach(async () => {
  w = world();
  ann = w.person('ann');
  app = await w.app(ann, { name: `content-${Math.random()}` });
  ref = await createVault(app, { name: 'Home' });
  v = await openVault(app, ref);
  const file = new File(['first'], 'a.txt', { type: 'text/plain' });
  id = await uploadTo(v, { to: 'inbox' }, file, { source: 'upload', docType: 'family.passport' });
  await w.clock.advance(120_000);
});

const read = async (at = v) => (await openContent(at, id)).text();
const downloads = () => w.google.requests.filter(({ url }) => url.includes('alt=media'));
const change = async (text: string) => {
  await (await w.app(ann)).drive.replaceText(id, text, 'text/plain');
};

describe('openContent', () => {
  it('asks Drive once, and again when the file has changed', async () => {
    w.google.requests.length = 0;
    expect((await openContent(v, id)).type).toContain('text/plain');
    await w.clock.advance(0);
    expect(await read()).toBe('first');
    expect(downloads()).toHaveLength(1);
    await change('second');
    await v.feed.poll();
    expect(await read()).toBe('second');
    await w.clock.advance(0);
    expect(await read()).toBe('second');
    expect(downloads()).toHaveLength(2);
  });

  it('notes what the cache needs to decide what to keep', async () => {
    await read();
    await w.clock.advance(0);
    const [blob] = await app.cache.blobs();
    expect(blob).toMatchObject({ fileId: id, vaultId: ref.id, size: 5, critical: true });
    await w.clock.advance(DAY + 1);
    await app.auth.renew();
    await read();
    await w.clock.advance(0);
    expect((await app.cache.blobs())[0]?.usedAt).not.toBe(blob?.usedAt);
  });

  it('falls back to the last version without a network or a sign-in', async () => {
    await read();
    await w.clock.advance(0);
    await change('second');
    await v.feed.poll();
    w.google.fail((r) => r.url.includes('alt=media'), 'network', 9);
    const reading = read();
    await w.clock.advance(120_000);
    expect(await reading).toBe('first');
    const later = await w.app(ann, { name: app.cache.name, stayExpired: true });
    expect(await read(await openVault(later, ref))).toBe('first');
  });

  it.each([403, 404])('shows no older version of what Drive refuses with %i', async (status) => {
    await read();
    await w.clock.advance(0);
    await change('second');
    await v.feed.poll();
    const refusal = new Response('{}', { status });
    w.google.fail((r) => r.url.includes('alt=media'), refusal, 9);
    await expect(read()).rejects.toMatchObject({ status });
  });

  it('is not stopped by a full disk, and does not keep large files', async () => {
    vi.spyOn(v.app.cache, 'sealBlob').mockRejectedValue(new Error('quota'));
    expect(await read()).toBe('first');
    await w.clock.advance(0);
    vi.restoreAllMocks();
    const large = new Blob([new Uint8Array(20 * 1024 ** 2 + 1)]);
    vi.spyOn(app.drive, 'content').mockResolvedValue(large);
    expect(await openContent(v, id)).toBe(large);
    await w.clock.advance(0);
    expect(await app.cache.blobs()).toEqual([]);
    vi.restoreAllMocks();
  });

  it('says which documents this device can show', async () => {
    expect(onDevice.value.has(id)).toBe(false);
    await read();
    await w.clock.advance(0);
    expect(onDevice.value.has(id)).toBe(true);
  });

  it('refuses what is not there, and stops when it is told to', async () => {
    await expect(openContent(v, 'gone')).rejects.toMatchObject({ kind: 'no-access' });
    const reading = openContent(v, id, AbortSignal.abort());
    await expect(reading).rejects.toMatchObject({ name: 'AbortError' });
  });
});
