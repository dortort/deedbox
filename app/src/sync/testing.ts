import { signal } from '@preact/signals';
import { deferred, settle, testClock, testLocks } from '../core/testing.ts';
import type { TestClock } from '../core/testing.ts';
import type { AuthState } from '../google/auth.ts';
import type { Change, Drive, DriveItem, NewItem } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import type { Cache, CachedItem, OutboxEntry } from '../store/cache.ts';
import type { ActivityEvent } from '../vault/formats.ts';
import type { Items, SyncDeps } from './docs.ts';

/** A few turns are enough here, because nothing below leaves the microtask queue. */
export async function shortly(): Promise<void> {
  for (let i = 0; i < 3; i++) await settle(1);
}

type Step = 'get' | 'content' | 'upload' | 'uploaded' | 'list' | 'changes' | 'startPageToken';
/** Called before each step. An upload takes effect between 'upload' and 'uploaded'. */
export type Hook = (step: Step, id: string) => Promise<void> | void;

/** Just enough of Drive for the sync layer alone. The fake Google covers the real client. */
export function memoryDrive() {
  const files = new Map<string, { item: DriveItem; text: string }>();
  const log: string[] = [];
  const lists: string[] = [];
  let revisions = 0;
  let ids = 0;

  function write(id: string, text: string, item: Partial<DriveItem>): DriveItem {
    const before = files.get(id)?.item;
    const next = { ...before, ...item, id, headRevisionId: `r${(revisions += 1)}` } as DriveItem;
    files.set(id, { item: next, text });
    log.push(id);
    return next;
  }

  function read(id: string) {
    const file = files.get(id);
    if (!file) throw new GoogleError('no-access', 404, 'notFound');
    return file;
  }

  function client(hook: Hook = () => {}): Drive {
    const drive: Partial<Drive> = {
      async get(id) {
        await hook('get', id);
        return read(id).item;
      },
      async content(id) {
        await hook('content', id);
        return new Blob([read(id).text]);
      },
      async createText({ id = '', ...m }: NewItem, text) {
        await hook('upload', id);
        const item = files.get(id)?.item ?? write(id, text, { trashed: false, ...m });
        await hook('uploaded', id);
        return item;
      },
      async replaceText(id, text) {
        await hook('upload', id);
        read(id);
        const item = write(id, text, {});
        await hook('uploaded', id);
        return item;
      },
      async update(id, { appProperties }) {
        const { item, text } = read(id);
        const tags = { ...item.appProperties, ...appProperties } as Record<string, string>;
        return write(id, text, { appProperties: tags });
      },
      async ids(count) {
        return Array.from({ length: count }, () => `new-${(ids += 1)}`);
      },
      async *list(q) {
        lists.push(q);
        const vault = /key='vf.vault' and value='([^']*)'/.exec(q)?.[1];
        const name = /name='([^']*)'/.exec(q)?.[1];
        const found = [...files.values()].filter(({ item }) => !item.trashed);
        await hook('list', q);
        for (const { item } of found) {
          if (name !== undefined && item.name !== name) continue;
          if (vault !== undefined && item.appProperties?.['vf.vault'] !== vault) continue;
          yield item;
        }
      },
      async startPageToken() {
        await hook('startPageToken', '');
        return String(log.length);
      },
      async changes(token) {
        await hook('changes', token);
        const from = Number(token);
        // One change per page, so that every test also covers paging.
        const id = log[from];
        if (id === undefined) return { changes: [], newStart: String(log.length) };
        const file = files.get(id);
        const change: Change = file
          ? { fileId: id, removed: false, file: file.item }
          : { fileId: id, removed: true };
        return { changes: [change], next: String(from + 1) };
      },
    };
    return drive as Drive;
  }

  return {
    client,
    files,
    lists,
    /** A write by somebody else. */
    put: (id: string, content: unknown, item: Partial<DriveItem> = {}) =>
      write(id, typeof content === 'string' ? content : JSON.stringify(content), {
        name: id,
        mimeType: 'application/json',
        trashed: false,
        ...item,
      }),
    remove(id: string) {
      files.delete(id);
      log.push(id);
    },
    json: (id: string): unknown => JSON.parse(files.get(id)?.text ?? 'null'),
    text: (id: string) => files.get(id)?.text,
  };
}

/** Survives the tab: hand the same one to a second client to test a restart. */
export function memoryCache(name = crypto.randomUUID() as string): Cache {
  const outbox = new Map<number, { vaultId: string; entry: OutboxEntry }>();
  const events = new Map<number, { vaultId: string; event: ActivityEvent }>();
  const items = new Map<string, Map<string, CachedItem>>();
  const cursors = new Map<string, { token: string; rebuiltAt: string }>();
  let keys = 0;
  const cache: Partial<Cache> = {
    name,
    loadVault: async (vaultId) => [...(items.get(vaultId)?.values() ?? [])],
    cursor: async (vaultId) => cursors.get(vaultId) ?? null,
    async apply(vaultId, { put, remove, cursor, rebuiltAt, outbox: queued, events: added = [] }) {
      const vault = items.get(vaultId) ?? new Map<string, CachedItem>();
      items.set(vaultId, vault);
      for (const entry of put) vault.set(entry.item.id, structuredClone(entry));
      for (const id of remove) vault.delete(id);
      for (const event of added) events.set((keys += 1), { vaultId, event });
      if (queued) {
        const { key, ...entry } = queued;
        if (key === undefined) outbox.set((keys += 1), { vaultId, entry });
        else if (outbox.has(key)) outbox.set(key, { vaultId, entry });
      }
      const since = rebuiltAt ?? cursors.get(vaultId)?.rebuiltAt;
      if (cursor !== undefined && since) cursors.set(vaultId, { token: cursor, rebuiltAt: since });
    },
    outbox: async (vaultId) =>
      [...outbox]
        .filter(([, row]) => row.vaultId === vaultId)
        .map(([key, { entry }]) => ({ ...structuredClone(entry), key })),
    dropOutbox: async (key) => void outbox.delete(key),
    events: async (vaultId) =>
      [...events]
        .filter(([, row]) => row.vaultId === vaultId)
        .map(([key, { event }]) => ({ ...event, key })),
    dropEvents: async (gone) => gone.forEach((key) => events.delete(key)),
  };
  return cache as Cache;
}

export interface TestDevice extends SyncDeps {
  clock: TestClock;
  auth: SyncDeps['auth'] & { expire(): void; renew(): Promise<void> };
}

/** One browser of one person. */
export function testDevice(o: {
  drive: Drive;
  me?: string;
  clock?: TestClock;
  cache?: Cache;
  locks?: SyncDeps['locks'];
  offset?: number;
}): TestDevice {
  const memberId = o.me ?? 'ann';
  const account = { memberId, email: `${memberId}@example.com`, name: memberId, photoUrl: null };
  const active: AuthState = { status: 'active', account, expiresAt: Infinity };
  const state = signal<AuthState>(active);
  let signedIn = deferred();
  signedIn.resolve();
  const auth = {
    state,
    token: async () => {
      await signedIn.promise;
      return 'token';
    },
    expire() {
      signedIn = deferred();
      state.value = { status: 'expired', account };
    },
    async renew() {
      state.value = active;
      signedIn.resolve();
    },
  };
  return {
    auth: auth as unknown as TestDevice['auth'],
    cache: o.cache ?? memoryCache(),
    clock: o.clock ?? testClock(undefined, shortly),
    drive: o.drive,
    http: { serverOffset: () => o.offset ?? 0 } as SyncDeps['http'],
    locks: o.locks ?? testLocks(),
  };
}

export function itemsSignal(entries: CachedItem[] = []): Items {
  return signal(new Map(entries.map((entry) => [entry.item.id, entry])));
}
