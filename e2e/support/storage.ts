import type { Page } from '@playwright/test';

/**
 * Everything this origin keeps in the browser, as text. What the cache has sealed is opened with
 * its key, because a page that was taken over could do the same.
 */
export function readStorage(page: Page): Promise<Record<string, string>> {
  // The helpers live inside, because the function is sent to the page.
  // oxlint-disable unicorn/consistent-function-scoping
  return page.evaluate(async () => {
    const latin = (bytes: BufferSource) => new TextDecoder().decode(bytes);
    const found: Record<string, string> = {};
    const settled = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.addEventListener('success', () => resolve(request.result));
        request.addEventListener('error', () => reject(request.error ?? new Error('failed')));
      });
    for (const [name, storage] of Object.entries({ localStorage, sessionStorage })) {
      for (const [key, value] of Object.entries(storage)) found[`${name}/${key}`] = String(value);
    }

    let cacheKey: CryptoKey | undefined;
    const textOf = async (value: unknown): Promise<string> => {
      if (value instanceof CryptoKey) return '';
      if (value instanceof Blob) return value.text();
      if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return latin(value as never);
      if (typeof value !== 'object' || value === null) return String(value);
      if ('iv' in value && 'c' in value) {
        if (!cacheKey) throw new Error('something is sealed, but there is no key');
        const iv = value.iv as ArrayBuffer;
        const plain = { name: 'AES-GCM', iv };
        const opened = latin(await crypto.subtle.decrypt(plain, cacheKey, value.c as ArrayBuffer));
        const plainParts = Object.entries(value).filter(([k]) => k !== 'iv' && k !== 'c');
        return `${opened} ${await textOf(Object.fromEntries(plainParts))}`;
      }
      const parts = Object.entries(value).map(async ([k, v]) => `${k}: ${await textOf(v)}`);
      return (await Promise.all(parts)).join('\n');
    };
    for (const { name = '' } of await indexedDB.databases()) {
      const db = await settled(indexedDB.open(name));
      if (db.objectStoreNames.contains('session')) {
        const session = db.transaction('session').objectStore('session');
        const record = (await settled(session.get('key'))) as { key: CryptoKey } | undefined;
        cacheKey = record?.key;
      }
      for (const store of db.objectStoreNames) {
        const all = db.transaction(store).objectStore(store);
        const [keys, values] = await Promise.all([
          settled(all.getAllKeys()),
          settled(all.getAll() as IDBRequest<unknown[]>),
        ]);
        for (const [i, key] of keys.entries()) {
          found[`${name}/${store}/${JSON.stringify(key)}`] = await textOf(values[i]);
        }
      }
      db.close();
    }

    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const response = await cache.match(request);
        found[`caches/${name}${new URL(request.url).pathname}`] = (await response?.text()) ?? '';
      }
    }
    return found;
  });
}
