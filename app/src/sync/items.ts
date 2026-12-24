import { canonicalJson } from '../core/json.ts';
import type { Json } from '../core/json.ts';
import type { Cache, CachedItem, OutboxEntry } from '../store/cache.ts';
import type { Items } from './docs.ts';
import { upcast } from './migrate.ts';
import { merge } from './registers.ts';

const tails = new WeakMap<Items, Promise<unknown>>();

/** Edits, saves and the feed each read the cache, then write it and the signal. One at a time. */
export function exclusively<T>(items: Items, fn: () => Promise<T>): Promise<T> {
  const before = tails.get(items);
  const now = (async () => {
    await before?.catch(() => {});
    return fn();
  })();
  tails.set(items, now);
  return now;
}

export function show(items: Items, put: CachedItem[], remove: string[] = []): void {
  if (put.length === 0 && remove.length === 0) return;
  const next = new Map(items.value);
  for (const entry of put) next.set(entry.item.id, entry);
  for (const id of remove) next.delete(id);
  items.value = next;
}

export function pendingPatch(entries: OutboxEntry[], fileId: string): Json | undefined {
  return entries
    .filter((entry) => entry.fileId === fileId)
    .reduce<Json | undefined>((patch, entry) => merge(patch, upcast(entry.patch)), undefined);
}

/** What Drive holds does not have this device's unsaved edits yet. */
export async function withPending(
  cache: Cache,
  vaultId: string,
  put: CachedItem[],
): Promise<CachedItem[]> {
  const entries = await cache.outbox(vaultId);
  return put.map(({ item, doc }) => {
    const merged = merge(doc, pendingPatch(entries, item.id));
    return merged === undefined ? { item } : { item, doc: merged };
  });
}

/**
 * Shows what this device has kept. The cache is read in turn with everything else, so that what
 * another tab removes from now on is removed here afterwards.
 */
export function showCached(cache: Cache, vaultId: string, items: Items): Promise<void> {
  return exclusively(items, async () => {
    const unseen = (await cache.loadVault(vaultId))
      .filter(({ item }) => !items.value.has(item.id))
      .map(({ item, doc }) => (doc === undefined ? { item } : { item, doc: upcast(doc) }));
    // Of two tabs that edit one document, each stores it without the edit of the other.
    show(items, await withPending(cache, vaultId, unseen));
  });
}

export function isSame(a: CachedItem | undefined, b: CachedItem): boolean {
  return a === b || canonicalJson(a) === canonicalJson(b);
}
