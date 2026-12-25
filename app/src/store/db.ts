import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase } from 'idb';
import type { BlobMeta, Draft } from './cache.ts';
import type { KeyRecord, LockRecord } from './cacheKey.ts';

/** AES-256-GCM under the cache key. */
export interface SealedRecord {
  iv: ArrayBuffer;
  c: ArrayBuffer;
}

interface CacheSchema extends DBSchema {
  session: { key: 'last' | 'key' | 'lock'; value: SealedRecord | KeyRecord | LockRecord };
  items: { key: [vaultId: string, itemId: string]; value: SealedRecord };
  blobs: { key: string; value: BlobMeta & SealedRecord; indexes: { vaultId: string } };
  drafts: {
    key: string;
    value: Pick<Draft, 'kind' | 'vaultId'> & { head: SealedRecord; parts: SealedRecord[] };
  };
  outbox: {
    key: number;
    value: { vaultId: string } & SealedRecord;
    indexes: { vaultId: string };
  };
  events: {
    key: number;
    value: { vaultId: string } & SealedRecord;
    indexes: { vaultId: string };
  };
  cursors: { key: string; value: { token: string; rebuiltAt: string } };
}

export type Db = IDBPDatabase<CacheSchema>;

export function openDb(name: string): Promise<Db> {
  return openDB<CacheSchema>(name, 1, {
    upgrade(db) {
      for (const store of ['session', 'items', 'drafts', 'cursors'] as const) {
        db.createObjectStore(store);
      }
      db.createObjectStore('blobs').createIndex('vaultId', 'vaultId');
      for (const store of ['outbox', 'events'] as const) {
        db.createObjectStore(store, { autoIncrement: true }).createIndex('vaultId', 'vaultId');
      }
    },
    // An open tab of this version must not hold up the upgrade of the next one.
    blocking: (_current, _blocked, event) => (event.target as IDBDatabase).close(),
  });
}

interface IncomingSchema extends DBSchema {
  files: { key: string; value: Draft };
}

/** The service worker writes here without this module, so the name, version and shape are fixed. */
export function openIncoming(name: string): Promise<IDBPDatabase<IncomingSchema>> {
  return openDB<IncomingSchema>(`${name}-incoming`, 1, {
    upgrade: (db) => void db.createObjectStore('files', { keyPath: 'id' }),
  });
}
