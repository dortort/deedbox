import type { Db } from './db.ts';

/** Read each time, never kept: another tab may have wiped the cache and made a new key. */
export async function cacheKey(db: Db): Promise<CryptoKey> {
  const known = await db.get('session', 'key');
  if (known) return known as CryptoKey;
  const made = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  const tx = db.transaction('session', 'readwrite');
  const first = await tx.store.get('key');
  if (!first) await tx.store.put(made, 'key');
  await tx.done;
  return (first as CryptoKey | undefined) ?? made;
}
