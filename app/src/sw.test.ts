import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openIncoming } from './store/db.ts';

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
  await (await openIncoming('deedbox')).clear('files');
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
  const response = await dispatch('fetch', { request, waitUntil: () => {} });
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

const pdf = (name: string, size = 3) =>
  new File([new Uint8Array(size)], name, { type: 'application/pdf' });

/** What the browser sends when somebody shares files to the installed app. */
async function share(...parts: (File | string)[]): Promise<string> {
  const form = new FormData();
  for (const part of parts) form.append('files', part);
  const url = `${ORIGIN}/app/share`;
  const request = { url, method: 'POST', mode: 'navigate', formData: async () => form };
  const response = (await dispatch('fetch', { request })) as Response;
  expect(response.status).toBe(303);
  return response.headers.get('location') ?? '';
}
const held = async () => (await openIncoming('deedbox')).getAll('files');

it('keeps shared files until the app takes them over, and opens the app', async () => {
  const location = await share(pdf('Policy.pdf'), pdf('', 5), pdf('Empty.pdf', 0), 'no file');
  const [first, ...others] = await held();
  expect(others).toEqual([]);
  expect(first).toMatchObject({ kind: 'shared', meta: { names: ['Policy.pdf', ''] } });
  expect(first?.parts.map(({ size, type }) => [size, type])).toEqual([
    [3, 'application/pdf'],
    [5, 'application/pdf'],
  ]);
  expect(location).toBe(`${ORIGIN}/app/#/inbox/shared/${first?.id}`);
});

it.each<[string, () => Promise<string>]>([
  ['too-large', () => share(pdf('Film.pdf', 60 * 1024 ** 2), pdf('Film 2.pdf', 60 * 1024 ** 2))],
  ['too-large', () => share(...Array.from({ length: 101 }, (_, i) => pdf(`${i}.pdf`)))],
  ['empty', () => share('only words')],
])('keeps nothing of a share that is %s', async (word, sharing) => {
  expect(await sharing()).toBe(`${ORIGIN}/app/#/inbox/shared/${word}`);
  expect(await held()).toEqual([]);
});

it('says so when the browser cannot keep shared files', async () => {
  vi.stubGlobal('indexedDB', {
    open: () => {
      throw new Error('no room');
    },
  });
  expect(await share(pdf('Policy.pdf'))).toBe(`${ORIGIN}/app/#/inbox/shared/failed`);
});

it('drops shared files that nobody came for in a day, whenever the app is opened', async () => {
  const db = await openIncoming('deedbox');
  const hours = (n: number) => new Date(Date.now() - n * 3_600_000).toISOString();
  for (const [id, ago] of [
    ['a', 25],
    ['b', 23],
    ['c', 48],
  ] as const) {
    await db.put('files', { id, kind: 'shared', createdAt: hours(ago), meta: {}, parts: [] });
  }
  const pending: Promise<unknown>[] = [];
  listeners['fetch']?.({
    request: { url: `${ORIGIN}/app/`, method: 'GET', mode: 'navigate' },
    respondWith: () => {},
    waitUntil: (promise: Promise<unknown>) => pending.push(promise),
  });
  await Promise.all(pending);
  expect((await held()).map(({ id }) => id)).toEqual(['b']);
});
