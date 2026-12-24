import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// Not a literal, because the worker compiles against other globals than this test.
const WORKER: string = './sw.ts';
const ORIGIN = 'https://deedbox.test';
const SHELL = [
  ['/app/', 'sha256-page'],
  ['/app/assets/boot-1.js', 'sha256-boot'],
] as const;
const ON_USE = [
  ['/app/assets/PageScreen-1.js', 'sha256-screen'],
  ['/app/vendor/pdfjs/worker.mjs', 'sha256-worker'],
  ['/app/vendor/tesseract/core.wasm', 'sha256-core'],
] as const;

type Listener = (event: unknown) => void;

let listeners: Record<string, Listener>;
let store: Map<string, Response>;
let requests: { path: string; integrity: string }[];
let answer: (path: string) => Response;
const skipWaiting = vi.fn<() => Promise<void>>(async () => {});

beforeEach(async () => {
  listeners = {};
  store = new Map();
  requests = [];
  answer = (path) => new Response(`network ${path}`);
  const cache = {
    match: async (key: string) => store.get(key)?.clone(),
    put: async (key: string, response: Response) => void store.set(key, response),
    keys: async () => [...store.keys()].map((key) => ({ url: ORIGIN + key, key })),
    delete: async ({ key }: { key: string }) => store.delete(key),
  };
  vi.stubGlobal('SHELL_FILES', SHELL);
  vi.stubGlobal('FILES_ON_USE', ON_USE);
  vi.stubGlobal('caches', { open: async () => cache });
  vi.stubGlobal('self', {
    location: new URL(ORIGIN),
    skipWaiting,
    addEventListener: (type: string, listener: Listener) => (listeners[type] = listener),
  });
  vi.stubGlobal(
    'Request',
    class {
      url: string;
      integrity: string;
      constructor(url: string, o: { integrity: string }) {
        this.url = ORIGIN + url;
        this.integrity = o.integrity;
      }
    },
  );
  vi.stubGlobal('fetch', async (request: { url: string; integrity?: string }) => {
    const path = request.url.slice(ORIGIN.length);
    requests.push({ path, integrity: request.integrity ?? '' });
    return answer(path);
  });
  vi.resetModules();
  await import(WORKER);
});

afterEach(() => vi.unstubAllGlobals());

async function dispatch(type: string, event: object = {}): Promise<unknown> {
  let result: Promise<unknown> | undefined;
  const keep = (promise: Promise<unknown>) => (result = promise);
  listeners[type]?.({ waitUntil: keep, respondWith: keep, ...event });
  return result;
}

async function get(url: string, o: { mode?: string; method?: string } = {}) {
  const request = { url: new URL(url, ORIGIN).href, method: 'GET', mode: 'cors', ...o };
  const response = await dispatch('fetch', { request });
  return response instanceof Response ? response.text() : 'not handled';
}

it('precaches the shell, checked against its hashes', async () => {
  await dispatch('install');
  expect(requests).toEqual(SHELL.map(([path, integrity]) => ({ path, integrity })));
  expect(store.size).toBe(2);
});

it('stores nothing when one file of the shell fails', async () => {
  answer = (path) => new Response('', { status: path === '/app/' ? 200 : 404 });
  await expect(dispatch('install')).rejects.toThrow('404');
  expect(store.size).toBe(0);
});

it('answers every navigation in the app from the cached page', async () => {
  await dispatch('install');
  requests = [];
  expect(await get('/app/', { mode: 'navigate' })).toBe('network /app/');
  expect(await get('/app/index.html?state=1', { mode: 'navigate' })).toBe('network /app/');
  expect(requests).toEqual([]);
});

it('opens a known file as itself, also in its own tab', async () => {
  expect(await get('/app/vendor/pdfjs/worker.mjs', { mode: 'navigate' })).toContain('worker.mjs');
});

it('caches other files on first use', async () => {
  await get('/app/vendor/pdfjs/worker.mjs');
  await get('/app/vendor/pdfjs/worker.mjs');
  expect(requests).toEqual([{ path: '/app/vendor/pdfjs/worker.mjs', integrity: 'sha256-worker' }]);
});

it('goes to the network for the page if the browser dropped the cache', async () => {
  expect(await get('/app/', { mode: 'navigate' })).toBe('network /app/');
  expect(requests).toEqual([{ path: '/app/', integrity: '' }]);
});

it('leaves other origins, writes and unknown files alone', async () => {
  expect(await get('https://www.googleapis.com/drive/v3/files')).toBe('not handled');
  expect(await get('/app/', { method: 'POST' })).toBe('not handled');
  expect(await get('/app/unknown.js')).toBe('not handled');
});

it('keeps the running version while another waits, then removes what is old', async () => {
  store.set('/app/?sha256-older', new Response('old'));
  await dispatch('install');
  expect(store.has('/app/?sha256-older')).toBe(true);
  await dispatch('activate');
  expect([...store.keys()].toSorted()).toEqual([
    '/app/?sha256-page',
    '/app/assets/boot-1.js?sha256-boot',
  ]);
});

it('takes over only when told to', async () => {
  await dispatch('install');
  await dispatch('message', { data: 'activate' });
  expect(skipWaiting).not.toHaveBeenCalled();
  await dispatch('message', { data: { type: 'activate' } });
  expect(skipWaiting).toHaveBeenCalledOnce();
});

it('keeps every screen and the document viewer when told to, but not text recognition', async () => {
  answer = (path) => new Response(path, { status: path.includes('PageScreen') ? 503 : 200 });
  await dispatch('message', { data: { type: 'keep' } });
  expect([...store.keys()]).toEqual(['/app/vendor/pdfjs/worker.mjs?sha256-worker']);

  answer = (path) => new Response(path);
  requests = [];
  await dispatch('message', { data: { type: 'keep' } });
  expect(requests).toEqual([{ path: '/app/assets/PageScreen-1.js', integrity: 'sha256-screen' }]);
  requests = [];
  expect(await get('/app/assets/PageScreen-1.js')).toBe('/app/assets/PageScreen-1.js');
  expect(requests).toEqual([]);
});
