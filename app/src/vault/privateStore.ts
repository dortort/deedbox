import { computed, effect, signal, untracked } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { Json } from '../core/json.ts';
import type { DriveItem } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import type { Cache, CachedItem, OutboxEntry } from '../store/cache.ts';
import { isMissing, isPassing, revision } from '../sync/converge.ts';
import { createDocs } from '../sync/docs.ts';
import type { DocRef, Docs, Editor, Items, SyncDeps } from '../sync/docs.ts';
import { exclusively, show, withPending } from '../sync/items.ts';
import { createLog } from '../sync/log.ts';
import type { Log } from '../sync/log.ts';
import { upcast } from '../sync/migrate.ts';
import { merge } from '../sync/registers.ts';
import { oldestFirst } from './model.ts';

/** Files of one person, in the app-data folder of their Drive. */
export interface PrivateStore {
  doc<T>(
    name: string,
    /** With `cache: false` nothing touches this device, and `edit` resolves once Drive has it. */
    o?: { cache?: false },
  ): {
    value: ReadonlySignal<T | undefined>;
    load(): Promise<T | undefined>;
    edit(change: (e: Editor, current: T | undefined) => void): Promise<void>;
  };
  log(name: string): Log;
  names(prefix: string): Promise<string[]>;
  remove(name: string): Promise<void>;
  removeAll(): Promise<void>;
}

const SPACE = 'appDataFolder';
const PARTITION = 'private';

/** The files of one kind of caching, as this tab knows them. */
interface Shelf {
  cache: Cache;
  items: Items;
  docs: Docs;
}

interface Person {
  id: string | null;
  kept: Shelf;
  unkept: Shelf;
  logs: Map<string, Promise<Log>>;
}

/** As much of the cache as documents use, for one that must not reach the disk. */
function memoryOnly(): Cache {
  const outbox = new Map<number, OutboxEntry>();
  let last = 0;
  const cache: Partial<Cache> = {
    loadVault: async () => [],
    async apply(_, { outbox: entry }) {
      if (!entry) return;
      const { key = (last += 1), ...rest } = entry;
      if (entry.key === undefined || outbox.has(key)) outbox.set(key, rest);
    },
    outbox: async () => [...outbox].map(([key, entry]) => ({ ...entry, key })),
    dropOutbox: async (key) => void outbox.delete(key),
    wipe: async () => outbox.clear(),
  };
  return cache as Cache;
}

const LOGS = `${PARTITION}/`;
const partitionOf = (name: string) => LOGS + name;

/** Two devices that both make the first copy end up with two files of one name. */
function copies({ items }: Shelf, name: string): CachedItem[] {
  return [...items.value.values()]
    .filter(({ item }) => item.name === name)
    .toSorted((a, b) => oldestFirst(a.item, b.item));
}

function mergeAll(found: CachedItem[]): Json | undefined {
  return found.reduce<Json | undefined>((all, { doc }) => merge(all, doc), undefined);
}

function valueOf<T>(s: Shelf, name: string): T | undefined {
  return mergeAll(copies(s, name)) as T | undefined;
}

async function adoptCached({ cache, items }: Shelf): Promise<void> {
  await exclusively(items, async () => {
    const cached = await cache.loadVault(PARTITION);
    const unseen = cached.filter(({ item }) => !items.value.has(item.id));
    show(
      items,
      unseen.map(({ item, doc }) => (doc === undefined ? { item } : { item, doc: upcast(doc) })),
    );
  });
}

export function createPrivateStore(d: SyncDeps): PrivateStore {
  const { auth, drive, locks } = d;
  const memberId = computed(() => {
    const state = auth.state.value;
    return state.status === 'signed-out' ? null : state.account.memberId;
  });
  // The store outlives a sign-out, and the next person must not see what the last one left.
  const person = computed((): Person => {
    const id = memberId.value;
    return untracked(() => ({
      id,
      kept: shelf(d.cache),
      unkept: shelf(memoryOnly()),
      logs: new Map(),
    }));
  });

  function shelf(cache: Cache): Shelf {
    const items: Items = signal(new Map());
    return { cache, items, docs: createDocs({ ...d, cache }, PARTITION, items) };
  }

  async function find(name?: string): Promise<DriveItem[]> {
    const found: DriveItem[] = [];
    const query = name === undefined ? '' : `name='${name.replaceAll(/['\\]/g, String.raw`\$&`)}'`;
    for await (const item of drive.list(query, { space: SPACE })) found.push(item);
    return found;
  }

  async function fetch(s: Shelf, name: string): Promise<void> {
    const { cache, items } = s;
    const read = async (item: DriveItem): Promise<CachedItem> => {
      const known = items.value.get(item.id);
      const isCurrent = known?.doc !== undefined && revision(known.item) === revision(item);
      if (isCurrent) return { ...known, item };
      const text = await (await drive.content(item.id)).text();
      return { item, doc: upcast(JSON.parse(text) as Json) };
    };
    const put = await Promise.all((await find(name)).map(read));
    await exclusively(items, async () => {
      const merged = await withPending(cache, PARTITION, put);
      const found = new Set(put.map(({ item }) => item.id));
      const unsaved = new Set((await cache.outbox(PARTITION)).map(({ fileId }) => fileId));
      const gone = copies(s, name)
        .map(({ item }) => item.id)
        .filter((id) => !found.has(id) && !unsaved.has(id));
      await cache.apply(PARTITION, { put: merged, remove: gone });
      show(items, merged, gone);
    });
  }

  async function refOf(s: Shelf, name: string): Promise<DocRef> {
    const known = () => copies(s, name)[0]?.item.id;
    let fileId = known();
    if (fileId === undefined) {
      await adoptCached(s);
      fileId = known();
    }
    if (fileId === undefined) {
      await fetch(s, name);
      fileId = known();
    }
    if (fileId !== undefined) return { fileId };
    const [newId = ''] = await drive.ids(1, SPACE);
    const create = { name, parents: [SPACE], mimeType: 'application/json' };
    const [kind = ''] = /^[a-z]+/.exec(name) ?? [];
    return { fileId: newId, create, base: { kind } };
  }

  async function openLog(name: string): Promise<Log> {
    const { cache, items } = person.peek().kept;
    await adoptCached(person.peek().kept);
    let item = copies(person.peek().kept, name)[0]?.item;
    if (!item) {
      item = (await find(name)).toSorted(oldestFirst)[0];
      if (item) {
        await cache.apply(PARTITION, { put: [{ item }], remove: [] });
        show(items, [{ item }]);
      }
    }
    const create = { name, parents: [SPACE], mimeType: 'application/x-ndjson' };
    const ref = item
      ? { fileId: item.id }
      : { fileId: (await drive.ids(1, SPACE))[0] ?? '', create };
    // A partition of its own, because everything queued in one goes to one file.
    return createLog(d, { ...ref, vaultId: partitionOf(name), space: SPACE });
  }

  async function logOf(name: string): Promise<Log> {
    const { logs } = person.peek();
    let log = logs.get(name);
    if (!log) logs.set(name, (log = openLog(name)));
    try {
      return await log;
    } catch (error) {
      logs.delete(name);
      throw error;
    }
  }

  /** What an earlier tab left. After this, documents and logs take care of themselves. */
  async function sendLeftovers({ kept }: Person): Promise<void> {
    await kept.docs.flush();
    const logs = (await d.cache.withEvents()).filter((partition) => partition.startsWith(LOGS));
    for (const partition of logs) await (await logOf(partition.slice(LOGS.length))).flush();
  }

  let served: Person | null = null;
  effect(() => {
    const now = person.value;
    if (auth.state.value.status !== 'active' || now === served) return;
    served = now;
    // A turn later, because reading other signals here would subscribe to them.
    queueMicrotask(() => void sendLeftovers(now).catch(() => (served = null)));
  });

  async function removeFile(id: string): Promise<void> {
    try {
      await locks.run(`doc:${id}`, () => drive.delete(id));
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }

  /** Without a name, everything. */
  async function removeFiles(name?: string): Promise<void> {
    const ids = new Set((await find(name)).map(({ id }) => id));
    for (const { cache, items } of [person.peek().kept, person.peek().unkept]) {
      await exclusively(items, async () => {
        for (const { item } of items.value.values()) {
          if (name === undefined || item.name === name) ids.add(item.id);
        }
        // Before the files, so that no save that waits its turn makes one again.
        for (const { key, fileId } of await cache.outbox(PARTITION)) {
          if (ids.has(fileId)) await cache.dropOutbox(key);
        }
        await cache.apply(PARTITION, { put: [], remove: [...ids] });
        show(items, [], [...ids]);
      });
    }
    await Promise.all(Array.from(ids, removeFile));
  }

  async function removeLog(name: string): Promise<void> {
    person.peek().logs.delete(name);
    await d.cache.wipe(partitionOf(name));
  }

  return {
    doc<T>(name: string, o: { cache?: false } = {}) {
      const shelfOf = ({ kept, unkept }: Person) => (o.cache === false ? unkept : kept);
      return {
        value: computed(() => valueOf<T>(shelfOf(person.value), name)),

        async load() {
          const s = shelfOf(person.peek());
          await adoptCached(s);
          const cached = untracked(() => valueOf<T>(s, name));
          if (auth.state.peek().status !== 'active') return cached;
          try {
            await fetch(s, name);
          } catch (error) {
            if (cached === undefined || !isPassing(error)) throw error;
          }
          return untracked(() => valueOf<T>(s, name));
        },

        async edit(change: (e: Editor, current: T | undefined) => void) {
          const s = shelfOf(person.peek());
          let fileId = '';
          await locks.run(`private:${name}`, async () => {
            const ref = await refOf(s, name);
            fileId = ref.fileId;
            const [current, also] = untracked(() => [
              valueOf<T>(s, name),
              mergeAll(copies(s, name).slice(1)),
            ]);
            await s.docs.edit({ ...ref, also }, (e) => change(e, current));
          });
          if (o.cache !== false) return;
          await s.docs.flush();
          if (s.docs.state(fileId).peek() !== 'saved') {
            throw new GoogleError('offline', 0, `${name} is not saved`);
          }
        },
      };
    },

    log: (name) => ({
      append: async (event) => (await logOf(name)).append(event),
      read: async () => (await logOf(name)).read(),
      flush: async () => (await logOf(name)).flush(),
    }),

    async names(prefix) {
      const names = (await find()).map(({ name }) => name);
      return [...new Set(names)].filter((name) => name.startsWith(prefix)).toSorted();
    },

    async remove(name) {
      await removeLog(name);
      await removeFiles(name);
    },

    async removeAll() {
      for (const name of person.peek().logs.keys()) await removeLog(name);
      await removeFiles();
    },
  };
}
