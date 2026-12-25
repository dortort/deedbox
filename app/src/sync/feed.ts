import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { Json } from '../core/json.ts';
import type { Change, DriveItem } from '../google/drive.ts';
import type { CachedItem, OutboxEntry } from '../store/cache.ts';
import { PAGE_MIME } from '../vault/formats.ts';
import type { PageDoc } from '../vault/formats.ts';
import type { VaultRef } from '../vault/open.ts';
import { isRefusal } from '../vault/sharedDrive.ts';
import { readTags, recordTags, TAG, writeTags } from '../vault/tags.ts';
import type { TagKind } from '../vault/tags.ts';
import { isMissing, isPassing, revision } from './converge.ts';
import type { Items, SyncDeps } from './docs.ts';
import { exclusively, isSame, show, withPending } from './items.ts';
import { upcast } from './migrate.ts';

export type FeedStatus = 'idle' | 'syncing' | 'waiting' | 'offline';

export interface Feed {
  status: ReadonlySignal<FeedStatus>;
  rebuild(): Promise<void>;
  /** Resolves without an error when the network or the sign-in is missing. `status` tells. */
  poll(): Promise<void>;
  /**
   * Fetches these items at once, or takes them as Drive has just returned them. What is gone or
   * trashed leaves the cache.
   */
  ingest(items: (string | DriveItem)[]): Promise<{ found: string[]; missing: string[] }>;
  stop(): void;
}

const REBUILD_AFTER = 7 * 86_400_000;

/**
 * In a shared drive whose changes Google does not tell, the feed lists what was modified last. That
 * shows neither what was moved nor what is gone, so everything is listed again after a while.
 */
const RELIST_AFTER = 10 * 60_000;
/** In place of a cursor of Drive. The time of the newest item follows. */
const LISTED = 'listed:';
/** A listing can be behind, so each one looks back over what the one before it has covered. */
const OVERLAP = 5 * 60_000;

/** The kinds of item whose content the app reads into the model. */
const DOCUMENTS = new Set<string | undefined>([
  'vaultdoc',
  'record',
  'access',
  'manifest',
  'extraction',
  'links',
  'score',
] satisfies TagKind[]);

interface Shared {
  type: 'items';
  vaultId: string;
  put: CachedItem[];
  remove: string[];
}

export function createFeed(d: SyncDeps, ref: VaultRef, items: Items): Feed {
  const { auth, cache, clock, drive, locks } = d;
  // A partial member is not a member of the shared drive, so their changes are in their own log.
  const driveId = (ref.role !== 'partial' && ref.driveId) || undefined;
  const status = signal<FeedStatus>('idle');
  const stopped = new AbortController();
  const tabs = new BroadcastChannel(cache.name);
  let tail: Promise<unknown> = Promise.resolve();

  tabs.addEventListener('message', ({ data }: MessageEvent<Shared>) => {
    if (data.type !== 'items' || data.vaultId !== ref.id) return;
    void exclusively(items, async () => {
      show(items, await withPending(cache, ref.id, data.put), data.remove);
    });
  });

  const stopWatching = auth.state.subscribe(({ status: signedIn }) => {
    // A turn later, because reading other signals here would subscribe to them.
    if (signedIn === 'active') queueMicrotask(() => void resume());
  });

  async function resume(): Promise<void> {
    if (status.value !== 'waiting') return;
    try {
      await poll();
    } catch {
      // The next poll reports it to a caller.
    }
  }

  const tagged = `appProperties has { key='${TAG.vault}' and value='${ref.id}' }`;
  const inDrive = driveId === undefined ? {} : { driveId };
  const belongs = (item: DriveItem) => item.appProperties?.[TAG.vault] === ref.id;

  /** Null when the item went away in the meantime. */
  async function withDoc(item: DriveItem): Promise<CachedItem | null> {
    if (!DOCUMENTS.has(item.appProperties?.[TAG.kind])) return { item };
    const known = items.value.get(item.id);
    const isCurrent = known && revision(known.item) === revision(item);
    if (isCurrent && known.doc !== undefined) return { item, doc: known.doc };
    try {
      const text = await (await drive.content(item.id, { signal: stopped.signal })).text();
      return { item, doc: upcast(JSON.parse(text) as Json) };
    } catch (error) {
      if (isMissing(error)) return null;
      // One damaged file must not stop the others.
      if (error instanceof SyntaxError)
        return known?.doc === undefined ? { item } : { item, doc: known.doc };
      throw error;
    }
  }

  async function read(found: DriveItem[]): Promise<{ put: CachedItem[]; gone: string[] }> {
    const all = await Promise.all(found.map(withDoc));
    const gone = found.filter((_, i) => all[i] === null).map(({ id }) => id);
    return { put: all.filter((entry) => entry !== null), gone };
  }

  async function replay(from: string): Promise<{ latest: Map<string, Change>; cursor: string }> {
    const latest = new Map<string, Change>();
    let token = from;
    for (;;) {
      const page = await drive.changes(token, driveId);
      for (const change of page.changes) latest.set(change.fileId, change);
      if (page.newStart !== undefined) return { latest, cursor: page.newStart };
      if (page.next === undefined) return { latest, cursor: token };
      token = page.next;
    }
  }

  async function commit(
    put: CachedItem[],
    remove: string[],
    at: { cursor?: string; rebuiltAt?: string } = {},
  ): Promise<void> {
    await exclusively(items, async () => {
      if (stopped.signal.aborted) return;
      const merged = await withPending(cache, ref.id, put);
      // Our own saves come back as changes, and a job must not run again because of them.
      const changed = merged.filter((entry) => !isSame(items.value.get(entry.item.id), entry));
      const known = remove.filter((id) => items.value.has(id));
      await cache.apply(ref.id, { put: changed, remove, ...at });
      show(items, changed, known);
      if (put.length + remove.length === 0) return;
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a BroadcastChannel has none
      tabs.postMessage({ type: 'items', vaultId: ref.id, put, remove } satisfies Shared);
    });
  }

  /** Files that only this device knows of, or that a listing may not have yet. */
  async function notYetCreated(
    which: (entry: OutboxEntry) => boolean = () => true,
  ): Promise<Set<string>> {
    const entries = (await cache.outbox(ref.id)).filter(which);
    return new Set(entries.filter(({ create }) => create).map(({ fileId }) => fileId));
  }

  /** A record of ours without its tags, which Drive keeps apart from the content. */
  async function retag(item: DriveItem): Promise<DriveItem[]> {
    if (belongs(item)) return [item];
    const isOurs = item.mimeType === PAGE_MIME && !readTags(item.appProperties);
    if (!isOurs || !item.capabilities.canEdit) return [];
    let doc: PageDoc | null;
    try {
      doc = JSON.parse(await (await drive.content(item.id)).text()) as PageDoc | null;
    } catch (error) {
      if (isMissing(error) || error instanceof SyntaxError) return [];
      throw error;
    }
    if (doc?.kind !== 'page') return [];
    return [await drive.update(item.id, { appProperties: writeTags(recordTags(doc, ref.id)) })];
  }

  async function rebuildNow(): Promise<void> {
    const before = [...items.value.keys()];
    // The token first, so that what changes during the listing is replayed.
    const start = await unlessRefused(driveId, () => drive.startPageToken(driveId));
    const found = new Map<string, DriveItem>();
    for await (const item of drive.list(tagged, inDrive)) found.set(item.id, item);
    const replayed = start === null ? null : await unlessRefused(driveId, () => replay(start));
    const cursor = replayed?.cursor ?? LISTED + newestOf(found.values());
    for (const { fileId, removed, file } of replayed?.latest.values() ?? []) {
      if (file && belongs(file) && !file.trashed && !removed) found.set(fileId, file);
      else found.delete(fileId);
    }
    const { put, gone } = await read([...found.values()]);
    for (const id of gone) found.delete(id);
    const unsaved = await notYetCreated();
    const remove = before.filter((id) => !found.has(id) && !unsaved.has(id));
    await commit(put, remove, { cursor, rebuiltAt: new Date(clock.now()).toISOString() });
  }

  async function pollListing(since: string): Promise<void> {
    const from = new Date(Date.parse(since) - OVERLAP).toISOString();
    const query = `${tagged} and modifiedTime > '${from}'`;
    const recent: DriveItem[] = [];
    for await (const item of drive.list(query, { ...inDrive, orderBy: 'modifiedTime' })) {
      recent.push(item);
    }
    const newest = newestOf(recent);
    const { put, gone } = await read(recent);
    await commit(put, gone, newest > since ? { cursor: LISTED + newest } : {});
  }

  async function pollNow(): Promise<void> {
    const at = await cache.cursor(ref.id);
    if (!at) return rebuildNow();
    const isListed = at.token.startsWith(LISTED);
    const age = clock.now() - Date.parse(at.rebuiltAt);
    if (age > (isListed ? RELIST_AFTER : REBUILD_AFTER)) return rebuildNow();
    if (isListed) return pollListing(at.token.slice(LISTED.length));
    let changes;
    try {
      changes = await replay(at.token);
    } catch (error) {
      // Drive no longer takes the cursor, as opposed to a request that did not get through.
      if (isRefusal(error)) return rebuildNow();
      throw error;
    }
    const found: DriveItem[] = [];
    const remove: string[] = [];
    for (const { fileId, removed, file } of changes.latest.values()) {
      if (file && belongs(file) && !file.trashed && !removed) found.push(file);
      else if (items.value.has(fileId)) remove.push(fileId);
    }
    const { put, gone } = await read(found);
    if (changes.cursor === at.token && put.length + remove.length + gone.length === 0) return;
    await commit(put, [...remove, ...gone], { cursor: changes.cursor });
  }

  /** One run at a time in this tab, and one tab at a time. */
  function run(work: () => Promise<void>, ifAvailable: boolean): Promise<void> {
    const now = (async () => {
      await tail.catch(() => {});
      if (stopped.signal.aborted) return;
      status.value = auth.state.value.status === 'active' ? 'syncing' : 'waiting';
      try {
        // Before the lock, so that a tab with an expired token does not hold up the others.
        await auth.token(stopped.signal);
        status.value = 'syncing';
        await locks.run(`feed:${ref.id}`, work, { ifAvailable });
        status.value = 'idle';
      } catch (error) {
        if (stopped.signal.aborted) return;
        const signedOut = auth.state.value.status !== 'active';
        status.value = isPassing(error) ? 'offline' : signedOut ? 'waiting' : 'idle';
        throw error;
      }
    })();
    tail = now;
    return now;
  }

  async function poll(): Promise<void> {
    if (auth.state.value.status !== 'active') {
      status.value = 'waiting';
      return;
    }
    try {
      await run(pollNow, true);
    } catch (error) {
      if (!isPassing(error)) throw error;
    }
  }

  return {
    status,
    rebuild: () => run(rebuildNow, false),
    poll,

    async ingest(given) {
      const ids = given.map((entry) => (typeof entry === 'string' ? entry : entry.id));
      const found: DriveItem[] = [];
      const missing: string[] = [];
      const fetch = async (entry: string | DriveItem, i: number) => {
        const id = ids[i] ?? '';
        try {
          const item = typeof entry === 'string' ? await drive.get(entry) : entry;
          if (item.trashed) missing.push(id);
          else found.push(item);
        } catch (error) {
          if (!isMissing(error)) throw error;
          missing.push(id);
        }
      };
      await Promise.all(given.map(fetch));
      const { put, gone } = await read((await Promise.all(found.map(retag))).flat());
      const lost = new Set([...missing, ...gone]);
      const unsent = await notYetCreated((entry) => entry.uploadedAt === undefined);
      await commit(
        put,
        [...lost].filter((id) => !unsent.has(id)),
      );
      return {
        found: ids.filter((id) => !lost.has(id)),
        missing: ids.filter((id) => lost.has(id)),
      };
    },

    stop() {
      stopped.abort();
      stopWatching();
      tabs.close();
    },
  };
}

function newestOf(items: Iterable<DriveItem>): string {
  let newest = new Date(0).toISOString();
  for (const { modifiedTime } of items) if (modifiedTime > newest) newest = modifiedTime;
  return newest;
}

/** Null when Google does not tell this app what changes in a shared drive. */
export async function unlessRefused<T>(
  driveId: string | null | undefined,
  ask: () => Promise<T>,
): Promise<T | null> {
  try {
    return await ask();
  } catch (error) {
    if (driveId && isRefusal(error)) return null;
    throw error;
  }
}
