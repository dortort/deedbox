import type { QueuedItem } from './protocol.ts';

export interface Captured {
  name: string;
  blob: Blob;
  /** Where it was fetched from, so that the same attachment is not kept twice. */
  url?: string;
}

interface Row extends QueuedItem {
  blob: Blob;
  url: string | null;
  capturedAt: number;
}

const STORE = 'items';

function settled<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () => reject(request.error ?? new Error('failed')));
  });
}

export interface Queue {
  add(captured: Captured): Promise<void>;
  /** The oldest first. */
  list(): Promise<QueuedItem[]>;
  has(url: string): Promise<boolean>;
  /** Null when there is no such item. */
  read(id: string, from: number, length: number): Promise<Uint8Array<ArrayBuffer> | null>;
  remove(id: string): Promise<void>;
}

/** What was captured, kept in the extension until Deedbox has it in Drive. */
export function openQueue(database = 'deedbox-queue'): Queue {
  let opened: Promise<IDBDatabase> | null = null;
  const open = () => {
    opened ??= (() => {
      const request = indexedDB.open(database, 1);
      request.addEventListener('upgradeneeded', () => {
        request.result.createObjectStore(STORE, { keyPath: 'id' });
      });
      return settled(request);
    })();
    return opened;
  };
  const rows = async (): Promise<Row[]> => {
    const db = await open();
    const all = await settled<Row[]>(db.transaction(STORE).objectStore(STORE).getAll());
    return all.toSorted((a, b) => a.capturedAt - b.capturedAt);
  };
  /** Resolves only when the change is on the disk, because the original may be gone after that. */
  const write = async (change: (store: IDBObjectStore) => void): Promise<void> => {
    const db = await open();
    const transaction = db.transaction(STORE, 'readwrite', { durability: 'strict' });
    await new Promise<void>((resolve, reject) => {
      const fail = () => reject(transaction.error ?? new Error('failed'));
      transaction.addEventListener('complete', () => resolve());
      transaction.addEventListener('abort', fail);
      change(transaction.objectStore(STORE));
    });
  };
  let last = 0;
  return {
    async add({ name, blob, url }) {
      // Two in the same millisecond still keep their order.
      last = Math.max(last + 1, Date.now());
      const row: Row = {
        id: crypto.randomUUID(),
        name,
        type: blob.type,
        size: blob.size,
        blob,
        url: url ?? null,
        capturedAt: last,
      };
      await write((store) => store.add(row));
    },
    async list() {
      return (await rows()).map(({ id, name, type, size }) => ({ id, name, type, size }));
    },
    async has(url) {
      return (await rows()).some((row) => row.url === url);
    },
    async read(id, from, length) {
      const db = await open();
      const store = db.transaction(STORE).objectStore(STORE);
      const row = await settled(store.get(id) as IDBRequest<Row | undefined>);
      return row ? new Uint8Array(await row.blob.slice(from, from + length).arrayBuffer()) : null;
    },
    remove: (id) => write((store) => store.delete(id)),
  };
}
