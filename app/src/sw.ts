export {};

declare const self: ServiceWorkerGlobalScope;

type Files = readonly (readonly [url: string, integrity: string])[];

/** Written in by the build. */
declare const SHELL_FILES: Files;
declare const FILES_ON_USE: Files;

const PAGE = '/app/';
const CACHE = 'deedbox-files';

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
  if (request.method !== 'GET' || origin !== self.location.origin) return;
  const url = request.mode === 'navigate' && !files.has(pathname) ? PAGE : pathname;
  const integrity = files.get(url);
  if (integrity) event.respondWith(serve(url, integrity, request));
});
