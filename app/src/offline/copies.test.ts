import { beforeEach, describe, expect, it } from 'vitest';
import type { Cache } from '../store/cache.ts';
import {
  dropCopy,
  evictable,
  keepCopy,
  MAX_COPY_BYTES,
  MAX_KEPT_BYTES,
  onDevice,
  readCopies,
  roomFor,
} from './copies.ts';
import type { Copy } from './copies.ts';

const MB = 1024 ** 2;

const copy = (fileId: string, o: Partial<Copy> = {}): Copy => ({
  fileId,
  vaultId: 'v',
  md5: fileId,
  size: 10 * MB,
  usedAt: '2027-01-01T00:00:00.000Z',
  critical: false,
  ...o,
});
const usedOn = (day: number) => ({ usedAt: `2027-01-0${day}T00:00:00.000Z` });
const ids = (copies: Copy[] | null) => copies?.map(({ fileId }) => fileId) ?? null;

const passport = copy('passport', { critical: true, ...usedOn(1) });
const will = copy('will', { critical: true, ...usedOn(2) });
const photo = copy('photo', usedOn(4));
const bill = copy('bill', usedOn(3));
const kept = [will, photo, passport, bill];

it('the limits are 20 MB for one document and 500 MB for all', () => {
  expect([MAX_COPY_BYTES, MAX_KEPT_BYTES]).toEqual([20 * MB, 500 * MB]);
});

describe('evictable', () => {
  it('gives the least recently used first and critical ones last', () => {
    const opened = copy('new', { critical: true });
    expect(ids(evictable(kept, opened, true))).toEqual(['bill', 'photo', 'passport', 'will']);
  });

  it('spares critical ones unless a critical one was opened', () => {
    expect(ids(evictable(kept, copy('new'), true))).toEqual(['bill', 'photo']);
    expect(ids(evictable(kept, copy('new', { critical: true }), false))).toEqual(['bill', 'photo']);
  });

  it('never gives the older copy of the same document', () => {
    expect(ids(evictable(kept, copy('bill'), true))).toEqual(['photo']);
  });
});

describe('roomFor', () => {
  const full = (last: Copy, o: Partial<Copy> = {}) => [
    last,
    ...Array.from({ length: 49 }, (_, i) => copy(`old-${i}`, { ...usedOn(5), ...o })),
  ];

  it('asks nothing to go below the limit', () => {
    expect(roomFor(full(bill).slice(0, 49), copy('new'), true)).toEqual([]);
    expect(roomFor([], copy('new', { size: MAX_COPY_BYTES }), true)).toEqual([]);
  });

  it('refuses a document that is too large, whatever is free', () => {
    expect(roomFor([], copy('new', { size: MAX_COPY_BYTES + 1 }), true)).toBeNull();
  });

  it('lets as many go as it takes', () => {
    expect(ids(roomFor(full(bill), copy('new'), true))).toEqual(['bill']);
    expect(ids(roomFor(full(bill), copy('new', { size: 11 * MB }), true))).toEqual([
      'bill',
      'old-0',
    ]);
  });

  it('counts a new version in place of the older one', () => {
    expect(roomFor(full(bill), copy('bill'), true)).toEqual([]);
  });

  it('gives up instead of taking what must stay', () => {
    const critical = full(passport, { critical: true });
    expect(roomFor(critical, copy('new'), true)).toBeNull();
    expect(roomFor(critical, copy('new', { critical: true }), false)).toBeNull();
    expect(ids(roomFor(critical, copy('new', { critical: true }), true))).toEqual(['passport']);
  });
});

describe('keepCopy', () => {
  let stored: Map<string, Copy>;
  let disk: number;
  let cache: Cache;
  beforeEach(() => {
    stored = new Map(kept.map((entry) => [entry.fileId, entry]));
    disk = 40 * MB;
    cache = {
      blobs: async () => [...stored.values()],
      dropBlob: async (id: string) => void stored.delete(id),
      async sealBlob(fileId: string, _: Blob, meta: Omit<Copy, 'fileId'>) {
        const others = [...stored.values()].filter((entry) => entry.fileId !== fileId);
        const used = others.reduce((sum, { size }) => sum + size, 0);
        if (used + meta.size > disk) throw new DOMException('full', 'QuotaExceededError');
        stored.set(fileId, { ...meta, fileId });
      },
    } as unknown as Cache;
  });

  it('makes room when the disk is full, and says what is on the device', async () => {
    expect(await keepCopy(cache, new Blob(), copy('new', { size: 15 * MB }), true)).toBe(true);
    expect([...stored.keys()].toSorted()).toEqual(['new', 'passport', 'will']);
    expect([...onDevice.value].toSorted()).toEqual(['new', 'passport', 'will']);
  });

  it('spares the documents used last when the disk is full', async () => {
    expect(await keepCopy(cache, new Blob(), copy('new'), true)).toBe(true);
    expect([...stored.keys()].toSorted()).toEqual(['new', 'passport', 'photo', 'will']);
  });

  it('gives up when nothing else may go, and keeps the critical ones', async () => {
    disk = 20 * MB;
    expect(await keepCopy(cache, new Blob(), copy('new'), true)).toBe(false);
    expect([...stored.keys()].toSorted()).toEqual(['passport', 'will']);
    expect([...onDevice.value].toSorted()).toEqual(['passport', 'will']);
  });

  it('removes nothing for another fault, or for a document that is too large', async () => {
    cache.sealBlob = async () => {
      throw new Error('signed out');
    };
    await expect(keepCopy(cache, new Blob(), copy('new'), true)).rejects.toThrow('signed out');
    expect(await keepCopy(cache, new Blob(), copy('new', { size: 21 * MB }), true)).toBe(false);
    expect(stored.size).toBe(4);
  });

  it('drops one', async () => {
    await readCopies(cache);
    const before = onDevice.value;
    await readCopies(cache);
    expect(onDevice.value).toBe(before);
    await dropCopy(cache, 'bill');
    expect(onDevice.value.has('bill')).toBe(false);
  });
});
