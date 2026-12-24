import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FromWorker, ToWorker } from './vectors.ts';

const FOLDER = 'https://deedbox.test/app/vendor/potion/x/';

function fakeWorker() {
  const listeners = new Map<string, (e: { data: FromWorker }) => void>();
  const sent: ToWorker[] = [];
  return {
    sent,
    terminate: vi.fn(),
    postMessage: (message: ToWorker) => void sent.push(message),
    addEventListener: (type: string, on: (e: { data: FromWorker }) => void) =>
      void listeners.set(type, on),
    say: (data: FromWorker) => listeners.get('message')?.({ data }),
    break: () => listeners.get('error')?.({ data: { failed: '' } }),
  };
}

let embed: typeof import('./embed.ts');

beforeEach(async () => {
  vi.resetModules();
  embed = await import('./embed.ts');
});
afterEach(() => vi.restoreAllMocks());

function start() {
  const worker = fakeWorker();
  const spawn = vi.fn(async () => worker);
  const done = embed.loadModel(spawn, () => FOLDER);
  return { worker, spawn, done };
}

it('loads once, says how far it is, and answers each question with its own vectors', async () => {
  const { worker, spawn, done } = start();
  expect(embed.modelState.value).toEqual({ status: 'loading', progress: 0 });
  expect(embed.loadModel(spawn)).toBe(done);
  await vi.waitFor(() => expect(worker.sent).toEqual([{ load: FOLDER }]));
  worker.say({ progress: 0.5 });
  expect(embed.modelState.value).toEqual({ status: 'loading', progress: 0.5 });
  expect(embed.embedder.value).toBeNull();
  worker.say({ ready: true });
  await done;
  expect(embed.modelState.value).toEqual({ status: 'ready' });
  expect(spawn).toHaveBeenCalledTimes(1);

  const first = embed.embedder.value?.(['a']);
  const second = embed.embedder.value?.(['b', 'c']);
  expect(worker.sent.slice(1)).toEqual([
    { id: 1, texts: ['a'] },
    { id: 2, texts: ['b', 'c'] },
  ]);
  const [a, b, c] = [1, 2, 3].map((n) => new Float32Array([n]));
  worker.say({ id: 2, vectors: [b, c] as Float32Array<ArrayBuffer>[] });
  worker.say({ id: 1, vectors: [a] as Float32Array<ArrayBuffer>[] });
  expect(await first).toEqual([a]);
  expect(await second).toEqual([b, c]);
});

it.each([
  [
    'the files are missing',
    (worker: ReturnType<typeof fakeWorker>) => worker.say({ failed: '404' }),
  ],
  ['the worker does not start', (worker: ReturnType<typeof fakeWorker>) => worker.break()],
])('goes on without the model when %s, and tries again when asked', async (_, fail) => {
  const warn = vi.spyOn(console, 'warn').mockReturnValue();
  const { worker, done } = start();
  await vi.waitFor(() => expect(worker.sent).toHaveLength(1));
  fail(worker);
  await done;
  expect(embed.modelState.value).toEqual({ status: 'failed' });
  expect(embed.embedder.value).toBeNull();
  expect(worker.terminate).toHaveBeenCalled();
  expect(warn).toHaveBeenCalled();

  const again = start();
  await vi.waitFor(() => expect(again.worker.sent).toHaveLength(1));
  again.worker.say({ ready: true });
  await again.done;
  expect(embed.modelState.value).toEqual({ status: 'ready' });
});
