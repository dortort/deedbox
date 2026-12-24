import { createReusable, untilAborted } from '../../core/reusable.ts';
import { spawnWorker } from '../../core/spawnWorker.ts';
import { formatBytes } from '../../i18n/format.ts';
import { AiError, checkShape } from '../types.ts';
import type { AiProvider, ProviderDef } from '../types.ts';
import { CONTEXT_TOKENS, LIBRARY, MODEL_BYTES, MODEL_ID, MODEL_URL } from './webgpu/model.ts';
import type { EngineAnswer, EngineMessage } from './webgpu/model.ts';
import { t } from './webgpu/strings.ts';

/** The build makes the worker and copies the library beside it. */
const ENGINE = import.meta.env.DEV
  ? { worker: 'src/ai/providers/webgpu/engine.worker.ts', library: LIBRARY.url }
  : { worker: 'vendor/webllm/engine.js', library: `vendor/webllm/${LIBRARY.file}` };

/** It holds two gigabytes of graphics memory, and takes some seconds to load again. */
const IDLE_MS = 5 * 60_000;

/** The names are those of the engine. The browser removes all or none of them. */
const CACHES = ['webllm/model', 'webllm/config', 'webllm/wasm'];
/** Written after the last file, so a download that broke off does not count as one. */
const COMPLETE = { cacheName: 'webllm/config', url: `${MODEL_URL}complete` };

const isDownloaded = async () =>
  (await caches.match(COMPLETE.url, { cacheName: COMPLETE.cacheName })) !== undefined;

/** Why this device cannot run the model, or null. */
async function findObstacle(): Promise<string | null> {
  // Browsers without WebGPU leave this out, whatever its type says.
  const gpu = navigator.gpu as GPU | undefined;
  if (!gpu) return t('noWebGpu');
  const adapter = await gpu.requestAdapter().catch(() => null);
  if (!adapter) return t('noAdapter');
  if (!adapter.features.has('shader-f16')) return t('noHalfPrecision');
  if (await isDownloaded()) return null;
  const { quota = 0, usage = 0 } = await navigator.storage.estimate();
  return quota - usage < MODEL_BYTES ? t('noSpace', { size: formatBytes(MODEL_BYTES) }) : null;
}

function asAiError(name: string, message: string): AiError {
  if (name === 'ContextWindowSizeExceededError') return new AiError('too-long', message);
  if (name === 'TypeError' || /fetch|network/i.test(message))
    return new AiError('offline', message);
  console.warn(name, message);
  return new AiError('browser-blocked', t('failed'));
}

function ask(
  worker: Worker,
  message: EngineMessage,
  onProgress?: (fraction: number) => void,
): Promise<string> {
  const settled = new AbortController();
  const { signal } = settled;
  const answer = new Promise<string>((resolve, reject) => {
    const receive = ({ data }: MessageEvent<EngineAnswer>) => {
      if (data.type === 'progress') onProgress?.(data.fraction);
      else if (data.type === 'done') resolve(data.text);
      else reject(asAiError(data.name, data.message));
    };
    worker.addEventListener('message', receive, { signal });
    worker.addEventListener('error', () => reject(new AiError('offline')), { signal });
  });
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has none
  worker.postMessage(message);
  return answer.finally(() => settled.abort());
}

let download: ((fraction: number) => void) | null = null;

async function start(): Promise<Worker> {
  const base = new URL(import.meta.env.BASE_URL, document.baseURI).href;
  const worker = spawnWorker(`${base}${ENGINE.worker}`);
  let reached = 0;
  try {
    const library = new URL(ENGINE.library, base).href;
    await ask(worker, { type: 'load', library }, (fraction) => {
      // It counts from nothing again when it brings the files from the disk to the graphics memory.
      reached = Math.max(reached, fraction);
      download?.(reached);
    });
    const cache = await caches.open(COMPLETE.cacheName);
    await cache.put(COMPLETE.url, new Response());
    return worker;
  } catch (error) {
    worker.terminate();
    throw error;
  }
}

const engine = createReusable({ start, end: (worker) => worker.terminate(), idleMs: IDLE_MS });

async function generate(
  worker: Worker,
  { signal, ...request }: Parameters<AiProvider['generateStructured']>[0],
): Promise<unknown> {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has none
  const stop = () => worker.postMessage({ type: 'stop' } satisfies EngineMessage);
  signal.addEventListener('abort', stop);
  try {
    const answer = parsed(await ask(worker, { type: 'generate', request }));
    if (!checkShape(request.schema, answer)) throw new AiError('bad-output');
    return answer;
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new AiError('bad-output');
  }
}

/** Who gives up need not wait, but the next question does: the engine stops only between two words. */
const generateStructured: AiProvider['generateStructured'] = (r) =>
  untilAborted(
    engine.use((worker) => generate(worker, r), r.signal),
    r.signal,
  );

const webgpu: ProviderDef = {
  id: 'webgpu',
  get label() {
    return t('label');
  },
  defaultModel: MODEL_ID,
  needsKey: false,
  async state() {
    if (download) return 'downloading';
    if (await findObstacle()) return 'unavailable';
    return (await isDownloaded()) ? 'ready' : 'downloadable';
  },
  async create(o) {
    const obstacle = await findObstacle();
    if (obstacle) throw new AiError('browser-blocked', obstacle);
    // A model that is here already is loaded with the first question, not with every start of the app.
    if (!(await isDownloaded())) {
      download = (fraction) => o.onProgress?.(fraction);
      try {
        await engine.use(async () => {});
      } finally {
        download = null;
      }
    }
    // At about four characters a token, this leaves half of the window to instructions and answer.
    return { id: 'webgpu', maxInputChars: CONTEXT_TOKENS * 2, generateStructured };
  },
  async remove() {
    engine.end();
    await Promise.all(CACHES.map((name) => caches.delete(name)));
  },
};

export default [webgpu];
