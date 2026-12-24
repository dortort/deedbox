import type { IDBPDatabase } from 'idb';

export function openDb(name: string): Promise<IDBPDatabase> {
  throw new Error('not implemented');
}
