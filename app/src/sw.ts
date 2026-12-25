export {};

declare const self: ServiceWorkerGlobalScope;

type Files = readonly (readonly [url: string, integrity: string])[];

/** Written in by the build. */
declare const SHELL_FILES: Files;
declare const FILES_ON_USE: Files;

const PAGE = '/app/';
const CACHE = 'deedbox-files';

/** The address the manifest gives for shared files. There is no page behind it. */
const SHARE = '/app/share';
/** They are sealed in memory once the app has its key, so a phone has to have room for them twice. */
const MOST_SHARED_BYTES = 100 * 1024 ** 2;
const MOST_SHARED_FILES = 100;
const KEPT_MS = 24 * 60 * 60_000;

const files = new Map([...SHELL_FILES, ...FILES_ON_USE]);

// The hash in the key lets a waiting version fill the cache without touching the running one, and
// makes a file that kept its name but changed its content a different entry.
function keyOf(url: string, integrity: string): string {
  return `${url}?${encodeURIComponent(integrity)}`;
}

async function fetchVerified(url: string, integrity: string): Promise<Response> {
  const response = await fetch(new Request(url, { integrity, cache: 'no-cache' }));
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response;
}

async function install(): Promise<void> {
  const cache = await caches.open(CACHE);
  const missing: [string, Response][] = [];
  await Promise.all(
    SHELL_FILES.map(async ([url, integrity]) => {
      const key = keyOf(url, integrity);
      if (!(await cache.match(key))) missing.push([key, await fetchVerified(url, integrity)]);
    }),
  );
  await Promise.all(missing.map(([key, response]) => cache.put(key, response)));
}

async function removeOldFiles(): Promise<void> {
  const cache = await caches.open(CACHE);
  const current = new Set([...files].map(([url, integrity]) => keyOf(url, integrity)));
  const keys = await cache.keys();
  await Promise.all(
    keys
      .filter(({ url }) => !current.has(url.slice(self.location.origin.length)))
      .map((key) => cache.delete(key)),
  );
}

/** Everything that shows a screen or a document. Text recognition is large and needs no place here. */
const TO_SHOW = /^\/app\/(assets|vendor\/pdfjs)\//;

async function keepToShow(): Promise<void> {
  for (const [url, integrity] of FILES_ON_USE) {
    // One file that fails must not keep the others away. It is cached on first use as before.
    if (TO_SHOW.test(url)) await stored(url, integrity).catch(() => {});
  }
}

async function stored(url: string, integrity: string): Promise<Response> {
  const cache = await caches.open(CACHE);
  const key = keyOf(url, integrity);
  const cached = await cache.match(key);
  if (cached) return cached;
  const response = await fetchVerified(url, integrity);
  await cache.put(key, response.clone());
  return response;
}

async function serve(url: string, integrity: string, request: Request): Promise<Response> {
  // If the browser dropped the cached page, this version's page may be gone from the server too.
  if (url === PAGE) {
    const cache = await caches.open(CACHE);
    return (await cache.match(keyOf(url, integrity))) ?? fetch(request);
  }
  return stored(url, integrity);
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () => reject(request.error ?? new Error('failed')));
  });
}

/** The database of `openIncoming` in store/db.ts, which a worker of any version must agree on. */
async function withShares<T>(use: (shares: IDBObjectStore) => Promise<T>): Promise<T> {
  const opening = indexedDB.open('deedbox-incoming', 1);
  opening.addEventListener('upgradeneeded', () =>
    opening.result.createObjectStore('files', { keyPath: 'id' }),
  );
  const db = await done(opening);
  try {
    const tx = db.transaction('files', 'readwrite');
    const written = new Promise<void>((resolve, reject) => {
      tx.addEventListener('complete', () => resolve());
      tx.addEventListener('abort', () => reject(tx.error ?? new Error('failed')));
    });
    const [result] = await Promise.all([use(tx.objectStore('files')), written]);
    return result;
  } finally {
    db.close();
  }
}

/** Gives the ID under which the app finds them, or a word for why they were not kept. */
async function keepShared(request: Request): Promise<string> {
  const form = await request.formData();
  const parts = form
    .getAll('files')
    .filter((part): part is File => part instanceof File && part.size > 0);
  const size = parts.reduce((sum, part) => sum + part.size, 0);
  if (size > MOST_SHARED_BYTES || parts.length > MOST_SHARED_FILES) return 'too-large';
  if (parts.length === 0) return 'empty';
  const id = crypto.randomUUID();
  const meta = { names: parts.map(({ name }) => name) };
  const createdAt = new Date().toISOString();
  await withShares((shares) => done(shares.add({ id, kind: 'shared', createdAt, meta, parts })));
  return id;
}

async function takeShared(request: Request): Promise<Response> {
  const id = await keepShared(request).catch(() => 'failed');
  return Response.redirect(`${self.location.origin}${PAGE}#/inbox/shared/${id}`, 303);
}

/** They wait unencrypted while nobody is signed in, and nobody may ever come for them. */
async function dropOldShares(): Promise<void> {
  const oldest = new Date(Date.now() - KEPT_MS).toISOString();
  await withShares(async (shares) => {
    const request = shares.openCursor();
    for (let cursor = await done(request); cursor; cursor = await done(request)) {
      if ((cursor.value as { createdAt: string }).createdAt < oldest) cursor.delete();
      cursor.continue();
    }
  });
}

self.addEventListener('install', (event) => event.waitUntil(install()));
self.addEventListener('activate', (event) => event.waitUntil(removeOldFiles()));

self.addEventListener('message', (event) => {
  const type = (event.data as { type?: unknown } | null)?.type;
  if (type === 'activate') event.waitUntil(self.skipWaiting());
  if (type === 'keep') event.waitUntil(keepToShow());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (origin !== self.location.origin) return;
  if (request.method === 'POST' && pathname === SHARE) event.respondWith(takeShared(request));
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate') event.waitUntil(dropOldShares().catch(() => {}));
  const url = request.mode === 'navigate' && !files.has(pathname) ? PAGE : pathname;
  const integrity = files.get(url);
  if (integrity) event.respondWith(serve(url, integrity, request));
});
