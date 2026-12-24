import type { IDBPDatabase } from 'idb';

export function cacheKey(db: IDBPDatabase): Promise<CryptoKey> {
  throw new Error('not implemented');
}
