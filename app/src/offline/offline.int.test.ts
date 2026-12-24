import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import type { SeedRole } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { openContent } from '../vault/content.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { trashFile, uploadTo } from '../vault/ops/files.ts';
import { editPage } from '../vault/ops/pages.ts';
import { onDevice } from './copies.ts';
import { keepCritical } from './job.ts';

const SPEC = {
  name: 'Home',
  pages: [
    {
      type: 'family.person',
      title: 'Ann',
      id: 'page-ann',
      files: [
        { name: 'Passport.txt', docType: 'family.passport', content: 'first passport' },
        { name: 'Birth.txt', docType: 'family.birth-certificate' },
        { name: 'School.txt', docType: 'family.education-record' },
      ],
    },
  ],
};

let w: World;
let ann: FakeUser;
let ref: VaultRef;
let v: OpenVault;

const signal = new AbortController().signal;
const run = (at = v) => keepCritical(at, signal);
const idOf = (name: string, at = v) => {
  const file = [...at.model.files.value.values()].find(({ item }) => item.name === name);
  if (!file) throw new Error(`${name} is not there`);
  return file.id;
};
const kept = async (at = v) => {
  const copies = await at.app.cache.blobs();
  return copies.map(({ fileId }) => at.model.item(fileId)?.name ?? 'gone').toSorted();
};
/** Of documents: the app downloads its own JSON files in the same way. */
const downloads = () =>
  w.google.requests
    .filter(({ url }) => url.includes('alt=media'))
    .map(({ url }) => /files\/([^?]+)/.exec(url)?.[1] ?? '')
    .filter((id) => v.model.files.value.has(id)).length;

async function open(as?: SeedRole): Promise<void> {
  w = world();
  ann = w.person('ann');
  ref = await seedVault(w.google, ann, SPEC, as && { as });
  v = await w.open(ann, ref);
  await w.clock.advance(120_000);
  w.google.requests.length = 0;
}

describe('keepCritical', () => {
  beforeEach(() => open());

  it('downloads critical documents once, and no others', async () => {
    await run();
    expect(await kept()).toEqual(['Birth.txt', 'Passport.txt']);
    expect(onDevice.value.has(idOf('Passport.txt'))).toBe(true);
    expect(downloads()).toBe(2);
    await run();
    expect(downloads()).toBe(2);
    w.google.fail(() => true, 'network', 99);
    expect(await (await openContent(v, idOf('Passport.txt'))).text()).toBe('first passport');
  });

  it('downloads a document again after it was replaced', async () => {
    await run();
    const id = idOf('Passport.txt');
    await (await w.app(ann)).drive.replaceText(id, 'second passport', 'text/plain');
    await v.feed.poll();
    await run();
    expect(downloads()).toBe(3);
    expect(await (await v.app.cache.blob(id))?.text()).toBe('second passport');
  });

  it('follows a document whose type has changed, without another download', async () => {
    await run();
    await openContent(v, idOf('School.txt'));
    await w.clock.advance(0);
    const before = downloads();
    await editPage(v, 'page-ann', (e) => {
      e.file(idOf('School.txt'), { docType: 'family.passport' });
      e.file(idOf('Passport.txt'), { docType: 'family.medical-record' });
    });
    await run();
    const copies = await v.app.cache.blobs();
    const critical = copies.filter((copy) => copy.critical).map(({ fileId }) => fileId);
    expect(critical.toSorted()).toEqual([idOf('Birth.txt'), idOf('School.txt')].toSorted());
    expect(copies).toHaveLength(3);
    expect(downloads()).toBe(before);
  });

  it('removes the copy of a document that is gone, and leaves other households alone', async () => {
    await run();
    const { cache } = v.app;
    const meta = { md5: 'x', size: 1, usedAt: '2020-01-01T00:00:00.000Z', critical: false };
    await cache.sealBlob('elsewhere', new Blob(['x']), { ...meta, vaultId: 'other' });
    const id = idOf('Birth.txt');
    await trashFile(v, id);
    await run();
    const left = (await cache.blobs()).map(({ fileId }) => fileId);
    expect(left.toSorted()).toEqual(['elsewhere', idOf('Passport.txt')].toSorted());
    expect(onDevice.value.has(id)).toBe(false);
  });

  it('makes room for them when the disk is full', async () => {
    await openContent(v, idOf('School.txt'));
    await w.clock.advance(0);
    expect(await kept()).toEqual(['School.txt']);
    const { cache } = v.app;
    const seal = cache.sealBlob.bind(cache);
    vi.spyOn(cache, 'sealBlob').mockImplementation(async (...args) => {
      const others = (await cache.blobs()).filter(({ fileId }) => fileId !== args[0]);
      if (others.length >= 1) throw new DOMException('full', 'QuotaExceededError');
      return seal(...args);
    });
    await run();
    const [only, ...others] = await kept();
    expect(others).toEqual([]);
    expect(only).not.toBe('School.txt');
    const before = downloads();
    await run();
    expect(downloads(), 'nothing is tried again that did not fit').toBe(before);
  });

  it('skips what Drive refuses, and stops without an error when the connection goes', async () => {
    const passport = idOf('Passport.txt');
    const refuse = Response.json(
      { error: { code: 403, errors: [{ reason: 'x' }] } },
      { status: 403 },
    );
    w.google.fail((r) => r.url.includes(`${passport}?`) && r.url.includes('alt=media'), refuse);
    await run();
    expect(await kept()).toEqual(['Birth.txt']);
    w.google.fail((r) => r.url.includes('alt=media'), 'network', 99);
    await run();
    expect(await kept()).toEqual(['Birth.txt']);
  });

  it('stops when the household is closed', async () => {
    const closing = keepCritical(v, AbortSignal.abort(new DOMException('closed', 'AbortError')));
    await expect(closing).rejects.toMatchObject({ name: 'AbortError' });
    expect(await kept()).toEqual([]);
  });

  it('leaves large documents to whoever opens them', async () => {
    const large = new File([new Uint8Array(20 * 1024 ** 2 + 1)], 'Scan.pdf');
    const dest = { to: 'page', pageId: 'page-ann' } as const;
    await uploadTo(v, dest, large, { source: 'upload', docType: 'family.passport' });
    w.google.requests.length = 0;
    await run();
    expect(downloads()).toBe(2);
    expect(await kept()).not.toContain('Scan.pdf');
  });
});

it.each<SeedRole>(['full', 'partial-view', 'partial-edit'])(
  'a member with the role %s has the critical documents they can see',
  async (as) => {
    await open(as);
    expect(v.role).toBe(as === 'full' ? 'full' : 'partial');
    await run();
    expect(await kept()).toEqual(['Birth.txt', 'Passport.txt']);
  },
);

it('a member who loses access loses the copies with it', async () => {
  await open('partial-view');
  await run();
  const folderId = v.model.pages.value.get('page-ann')?.folderId ?? '';
  const owner = await w.app(w.person('owner'));
  await owner.drive.permissions.delete(folderId, ann.permissionId);
  await v.feed.poll();
  await run();
  expect(await v.app.cache.blobs()).toEqual([]);
});
