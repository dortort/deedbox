import type { Db } from './db.ts';

/** A new one with each sign-in on a clean device, and gone with the sign-out in any tab. */
export interface KeyRecord {
  id: string;
  key: CryptoKey;
}

export async function newKey(): Promise<KeyRecord> {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  return { id: crypto.randomUUID(), key };
}

/** Read each time, never kept, because another tab may have signed out. */
export async function cacheKey(db: Db, id: string | null): Promise<CryptoKey | null> {
  const record = (await db.get('session', 'key')) as KeyRecord | undefined;
  return record?.id === id ? record.key : null;
}
