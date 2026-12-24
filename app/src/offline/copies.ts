import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { BlobMeta, Cache } from '../store/cache.ts';

/** Larger files would push too much else out of the cache. */
export const MAX_COPY_BYTES = 20 * 1024 ** 2;
/** Of all households together. */
export const MAX_KEPT_BYTES = 500 * 1024 ** 2;

export type Copy = BlobMeta & { fileId: string };
type Incoming = Pick<Copy, 'fileId' | 'size' | 'critical'>;

const known = signal<ReadonlySet<string>>(new Set());
/** The documents this device can show without a connection, by Drive ID. */
export const onDevice: ReadonlySignal<ReadonlySet<string>> = known;

export async function readCopies(cache: Cache): Promise<Copy[]> {
  const copies = await cache.blobs();
  const ids = copies.map(({ fileId }) => fileId);
  if (ids.length !== known.value.size || ids.some((id) => !known.value.has(id))) {
    known.value = new Set(ids);
  }
  return copies;
}

export async function dropCopy(cache: Cache, fileId: string): Promise<void> {
  await cache.dropBlob(fileId);
  await readCopies(cache);
}

/**
 * What may go to make room, in that order: the least recently used first. A critical document only
 * goes, after all others, for another critical one that somebody has opened. If it went for one
 * that is kept by itself, the two would take turns for ever.
 */
export function evictable(copies: readonly Copy[], incoming: Incoming, opened: boolean): Copy[] {
  return copies
    .filter(({ fileId }) => fileId !== incoming.fileId)
    .filter(({ critical }) => !critical || (incoming.critical && opened))
    .toSorted((a, b) => Number(a.critical) - Number(b.critical) || (a.usedAt < b.usedAt ? -1 : 1));
}

/** The copies that must go before this one fits, or null when it cannot. */
export function roomFor(
  copies: readonly Copy[],
  incoming: Incoming,
  opened: boolean,
): Copy[] | null {
  if (incoming.size > MAX_COPY_BYTES) return null;
  const others = copies.filter(({ fileId }) => fileId !== incoming.fileId);
  let total = others.reduce((sum, { size }) => sum + size, incoming.size);
  const going: Copy[] = [];
  for (const copy of evictable(copies, incoming, opened)) {
    if (total <= MAX_KEPT_BYTES) break;
    going.push(copy);
    total -= copy.size;
  }
  return total <= MAX_KEPT_BYTES ? going : null;
}

function isDiskFull(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'QuotaExceededError';
}

/** False when there is no room for it. */
export async function keepCopy(
  cache: Cache,
  blob: Blob,
  { fileId, ...meta }: Copy,
  opened: boolean,
): Promise<boolean> {
  const incoming = { ...meta, fileId };
  const copies = await cache.blobs();
  const going = roomFor(copies, incoming, opened);
  if (!going) return false;
  try {
    for (const copy of going) await cache.dropBlob(copy.fileId);
    const left = evictable(copies, incoming, opened).slice(going.length);
    for (;;) {
      try {
        await cache.sealBlob(fileId, blob, meta);
        return true;
      } catch (error) {
        const next = left.shift();
        if (!isDiskFull(error)) throw error;
        if (!next) return false;
        await cache.dropBlob(next.fileId);
      }
    }
  } finally {
    await readCopies(cache);
  }
}
