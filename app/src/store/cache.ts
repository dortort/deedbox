import { open, seal } from '../core/crypto.ts';
import type { Bytes } from '../core/crypto.ts';
import type { Json } from '../core/json.ts';
import type { Account } from '../google/auth.ts';
import type { DriveItem, NewItem } from '../google/drive.ts';
import { signedOut } from '../google/http.ts';
import type { ActivityEvent } from '../vault/formats.ts';
import { createKeys, newKey } from './cacheKey.ts';
import type { CacheLock, KeyRecord } from './cacheKey.ts';
import { openDb, openIncoming } from './db.ts';
import type { SealedRecord } from './db.ts';

export interface Session {
  account: Account;
  vaultId: string | null;
}

export interface CachedItem {
  item: DriveItem;
  doc?: Json;
}

export interface OutboxEntry {
  fileId: string;
  patch: Json;
  create?: NewItem;
  uploadedAt?: string;
  createdAt: string;
}

export interface BlobMeta {
  vaultId: string;
  md5: string;
  size: number;
  usedAt: string;
  critical: boolean;
}

export interface Draft {
  id: string;
  kind: 'scan' | 'shared';
  /** Goes with this household. Stored in the clear, as for everything else that is kept by it. */
  vaultId?: string;
  createdAt: string;
  meta: Json;
  parts: Blob[];
}

/**
 * It holds what one sign-in left on this device. Without one it reads as empty, and a write is
 * rejected as signed out.
 */
export interface Cache {
  /** The database name, and the BroadcastChannel its tabs talk over. */
  name: string;
  session: {
    get(): Promise<Session | null>;
    set(s: Session): Promise<void>;
    /** At a sign-in. It joins the one of another tab. */
    start(s: Session): Promise<void>;
  };
  /** App lock, on this device. */
  lock: CacheLock;
  /**
   * The same cache for the present sign-in only. Whatever outlives that one can then neither read
   * nor write what belongs to the next.
   */
  pin(): Cache;
  loadVault(vaultId: string): Promise<CachedItem[]>;
  cursor(vaultId: string): Promise<{ token: string; rebuiltAt: string } | null>;
  /** One transaction. */
  apply(
    vaultId: string,
    c: {
      put: CachedItem[];
      remove: string[];
      cursor?: string;
      /** Set after a rebuild. A cursor without it keeps the time of the last one. */
      rebuiltAt?: string;
      /** With a key it replaces that entry, unless the entry is gone. */
      outbox?: OutboxEntry & { key?: number };
      events?: ActivityEvent[];
    },
  ): Promise<void>;
  outbox(vaultId: string): Promise<(OutboxEntry & { key: number })[]>;
  dropOutbox(key: number): Promise<void>;
  /** How many edits Drive does not have yet, in one partition or in all of them. */
  unsent(vaultId?: string): Promise<number>;
  events(vaultId: string): Promise<(ActivityEvent & { key: number })[]>;
  dropEvents(keys: number[]): Promise<void>;
  /** The partitions with events that Drive may not have yet. */
  withEvents(): Promise<string[]>;
  blob(fileId: string): Promise<Blob | null>;
  sealBlob(fileId: string, b: Blob, m: BlobMeta): Promise<void>;
  blobs(): Promise<(BlobMeta & { fileId: string })[]>;
  dropBlob(fileId: string): Promise<void>;
  putDraft(d: Draft): Promise<void>;
  drafts(kind: Draft['kind']): Promise<Draft[]>;
  dropDraft(id: string): Promise<void>;
  incomingCount(): Promise<number>;
  adoptIncoming(): Promise<void>;
  wipe(vaultId?: string): Promise<void>;
}

async function sealBytes(key: CryptoKey, bytes: Bytes): Promise<SealedRecord> {
  const { iv, c } = await seal(key, bytes);
  return { iv: iv.buffer, c: c.buffer };
}

function openBytes(key: CryptoKey, { iv, c }: SealedRecord): Promise<Bytes> {
  return open(key, { iv: new Uint8Array(iv), c: new Uint8Array(c) });
}

function sealJson(key: CryptoKey, value: unknown): Promise<SealedRecord> {
  return sealBytes(key, new TextEncoder().encode(JSON.stringify(value)));
}

async function openJson<T>(key: CryptoKey, record: SealedRecord): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await openBytes(key, record))) as T;
}

/** The type is sealed with the bytes, one length byte in front of it. */
async function sealFile(key: CryptoKey, blob: Blob): Promise<SealedRecord> {
  const type = new TextEncoder().encode(blob.type).slice(0, 255);
  const file = new Blob([new Uint8Array([type.length]), type, blob]);
  return sealBytes(key, new Uint8Array(await file.arrayBuffer()));
}

async function openFile(key: CryptoKey, record: SealedRecord): Promise<Blob> {
  const bytes = await openBytes(key, record);
  const start = 1 + (bytes[0] ?? 0);
  const type = new TextDecoder().decode(bytes.subarray(1, start));
  return new Blob([bytes.subarray(start)], { type });
}

/** A record that cannot be opened is as good as absent. */
async function readable<T>(opening: Promise<T>): Promise<T[]> {
  try {
    return [await opening];
  } catch {
    return [];
  }
}

/** Inside the transaction that writes, because the key was read before it. */
async function check(
  tx: { objectStore(name: 'session'): { get(key: 'key'): Promise<unknown> } },
  id: string | null,
) {
  const record = (await tx.objectStore('session').get('key')) as KeyRecord | undefined;
  if (!record || record.id !== id) throw signedOut();
}

const inVault = (vaultId: string) => IDBKeyRange.bound([vaultId], [vaultId, []]);

/** Shared files wait in a second database, `<name>-incoming`. */
export async function openCache(name = 'deedbox'): Promise<Cache> {
  const db = await openDb(name);
  const incoming = await openIncoming(name);
  const cacheKeys = createKeys(db);
  let current = ((await db.get('session', 'key')) as KeyRecord | undefined)?.id ?? null;
  return handle(() => current);

  async function writeKey(id: string | null): Promise<CryptoKey> {
    const key = await cacheKeys.of(id);
    if (!key) throw signedOut();
    return key;
  }

  /** `idOf` names the sign-in that a call belongs to, at the time it is made. */
  function handle(idOf: () => string | null): Cache {
    async function queued<T extends object>(store: 'outbox' | 'events', vaultId?: string) {
      const key = await cacheKeys.of(idOf());
      if (!key) return [];
      const found: Promise<(T & { key: number })[]>[] = [];
      const tx = db.transaction(store);
      for await (const { primaryKey, value } of tx.store.index('vaultId').iterate(vaultId)) {
        const opening = openJson<T>(key, value);
        found.push(readable(opening.then((entry) => ({ ...entry, key: primaryKey }))));
      }
      return (await Promise.all(found)).flat();
    }

    return {
      name,

      session: {
        async get() {
          const { store } = db.transaction('session');
          const [record, last] = await Promise.all([store.get('key'), store.get('last')]);
          const key = record && cacheKeys.read(record as KeyRecord);
          return key && last ? openJson<Session>(key, last as SealedRecord) : null;
        },
        async set(session) {
          const id = idOf();
          const sealed = await sealJson(await writeKey(id), session);
          const tx = db.transaction('session', 'readwrite');
          await check(tx, id);
          await tx.store.put(sealed, 'last');
          await tx.done;
        },
        async start(session) {
          for (;;) {
            const known = (await db.get('session', 'key')) as KeyRecord | undefined;
            const record = known ?? (await newKey());
            const key = cacheKeys.read(record);
            // Another tab has turned App lock on since this one signed out.
            if (!key) throw signedOut();
            const sealed = await sealJson(key, session);
            const tx = db.transaction('session', 'readwrite');
            const now = (await tx.store.get('key')) as KeyRecord | undefined;
            const isCurrent = now?.id === known?.id;
            if (isCurrent) {
              if (!known) void tx.store.put(record, 'key');
              void tx.store.put(sealed, 'last');
            }
            await tx.done;
            if (!isCurrent) continue;
            current = record.id;
            return;
          }
        },
      },

      lock: cacheKeys.lock,

      pin() {
        const id = idOf();
        return handle(() => id);
      },

      async loadVault(vaultId) {
        const key = await cacheKeys.of(idOf());
        if (!key) return [];
        const records = await db.getAll('items', inVault(vaultId));
        const opened = await Promise.all(
          records.map((record) => readable(openJson<CachedItem>(key, record))),
        );
        const items = opened.flat();
        if (items.length === records.length) return items;
        // The cursor stands for a complete copy. Without it the feed fetches everything again.
        await db.delete('cursors', vaultId);
        return items;
      },

      async cursor(vaultId) {
        const key = await cacheKeys.of(idOf());
        return (key && (await db.get('cursors', vaultId))) ?? null;
      },

      async apply(vaultId, { put, remove, cursor, rebuiltAt, outbox, events = [] }) {
        const id = idOf();
        const key = await writeKey(id);
        const sealedItems = await Promise.all(
          put.map(async (entry) => [entry.item.id, await sealJson(key, entry)] as const),
        );
        const { key: outboxKey, ...entry } = outbox ?? {};
        const sealedEntry = outbox && { vaultId, ...(await sealJson(key, entry)) };
        const sealedEvents = await Promise.all(events.map((event) => sealJson(key, event)));

        const stores = ['session', 'items', 'cursors', 'outbox', 'events'] as const;
        const tx = db.transaction(stores, 'readwrite');
        await check(tx, id);
        const items = tx.objectStore('items');
        for (const [itemId, sealed] of sealedItems) void items.put(sealed, [vaultId, itemId]);
        for (const itemId of remove) void items.delete([vaultId, itemId]);
        for (const sealed of sealedEvents) {
          void tx.objectStore('events').add({ vaultId, ...sealed });
        }
        if (sealedEntry) {
          const queue = tx.objectStore('outbox');
          if (outboxKey === undefined) void queue.add(sealedEntry);
          else if (await queue.getKey(outboxKey)) void queue.put(sealedEntry, outboxKey);
        }
        if (cursor !== undefined) {
          const cursors = tx.objectStore('cursors');
          const since = rebuiltAt ?? (await cursors.get(vaultId))?.rebuiltAt;
          if (since !== undefined) void cursors.put({ token: cursor, rebuiltAt: since }, vaultId);
        }
        await tx.done;
      },

      outbox: (vaultId) => queued<OutboxEntry>('outbox', vaultId),
      dropOutbox: (key) => db.delete('outbox', key),
      async unsent(vaultId) {
        // An entry stays for a last check after its upload, and that is no reason to worry anybody.
        const entries = await queued<OutboxEntry>('outbox', vaultId);
        return entries.filter(({ uploadedAt }) => uploadedAt === undefined).length;
      },
      events: (vaultId) => queued<ActivityEvent>('events', vaultId),
      async dropEvents(keys) {
        const tx = db.transaction('events', 'readwrite');
        for (const key of keys) void tx.store.delete(key);
        await tx.done;
      },

      async withEvents() {
        const found: string[] = [];
        const index = db.transaction('events').store.index('vaultId');
        for await (const { key } of index.iterate(null, 'nextunique')) found.push(key);
        return found;
      },

      async blob(fileId) {
        const key = await cacheKeys.of(idOf());
        const record = await db.get('blobs', fileId);
        if (!key || !record) return null;
        return (await readable(openFile(key, record)))[0] ?? null;
      },
      async sealBlob(fileId, blob, meta) {
        const id = idOf();
        const sealed = await sealFile(await writeKey(id), blob);
        const tx = db.transaction(['session', 'blobs'], 'readwrite');
        await check(tx, id);
        await tx.objectStore('blobs').put({ ...meta, ...sealed }, fileId);
        await tx.done;
      },
      async blobs() {
        const found: (BlobMeta & { fileId: string })[] = [];
        for await (const { primaryKey, value } of db.transaction('blobs').store) {
          const { vaultId, md5, size, usedAt, critical } = value;
          found.push({ fileId: primaryKey, vaultId, md5, size, usedAt, critical });
        }
        return found;
      },
      dropBlob: (fileId) => db.delete('blobs', fileId),

      putDraft,
      async drafts(kind) {
        const key = await cacheKeys.of(idOf());
        if (!key) return [];
        const records = (await db.getAll('drafts')).filter((record) => record.kind === kind);
        const opened = records.map(async ({ head, parts }) => ({
          ...(await openJson<Omit<Draft, 'parts'>>(key, head)),
          parts: await Promise.all(parts.map((part) => openFile(key, part))),
        }));
        const drafts = (await Promise.all(opened.map(readable))).flat();
        return drafts.toSorted((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
      },
      dropDraft: (id) => db.delete('drafts', id),

      incomingCount: () => incoming.count('files'),
      async adoptIncoming() {
        if (idOf() === null) return;
        for (const held of await incoming.getAll('files')) {
          await putDraft({ ...held, kind: 'shared' });
          await incoming.delete('files', held.id);
        }
      },

      async wipe(vaultId) {
        if (vaultId === undefined) {
          current = null;
          const tx = db.transaction(db.objectStoreNames, 'readwrite');
          for (const store of db.objectStoreNames) void tx.objectStore(store).clear();
          await Promise.all([tx.done, incoming.clear('files')]);
          return;
        }
        const stores = ['items', 'blobs', 'outbox', 'events', 'cursors', 'drafts'] as const;
        const tx = db.transaction(stores, 'readwrite');
        void tx.objectStore('items').delete(inVault(vaultId));
        void tx.objectStore('cursors').delete(vaultId);
        for (const store of ['blobs', 'outbox', 'events'] as const) {
          const rows = tx.objectStore(store).index('vaultId').iterate(vaultId);
          for await (const row of rows) void row.delete();
        }
        for await (const draft of tx.objectStore('drafts')) {
          if (draft.value.vaultId === vaultId) void draft.delete();
        }
        await tx.done;
      },
    };

    async function putDraft({ parts, ...head }: Draft): Promise<void> {
      const id = idOf();
      const key = await writeKey(id);
      const sealed = {
        kind: head.kind,
        ...(head.vaultId !== undefined && { vaultId: head.vaultId }),
        head: await sealJson(key, head),
        parts: await Promise.all(parts.map((part) => sealFile(key, part))),
      };
      const tx = db.transaction(['session', 'drafts'], 'readwrite');
      await check(tx, id);
      await tx.objectStore('drafts').put(sealed, head.id);
      await tx.done;
    }
  }
}
