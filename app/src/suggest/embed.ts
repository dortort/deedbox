import { signal } from '@preact/signals';
import type { ReadonlySignal, Signal } from '@preact/signals';
import { spawnWorker } from '../core/spawnWorker.ts';
import { MODEL } from './vectors.ts';
import type { FromWorker } from './vectors.ts';

/** One vector of length 1 per text. Texts about the same subject have similar ones. */
export type Embed = (texts: readonly string[]) => Promise<Float32Array[]>;

/** Null until the model has loaded. */
export const embedder: Signal<Embed | null> = signal(null);

export type ModelState =
  | { status: 'idle' | 'ready' | 'failed' }
  /** From 0 to 1. */
  | { status: 'loading'; progress: number };

const state = signal<ModelState>({ status: 'idle' });
export const modelState: ReadonlySignal<ModelState> = state;

type Port = Pick<Worker, 'postMessage' | 'terminate'> & {
  addEventListener(type: 'message', on: (e: { data: FromWorker }) => void): void;
  addEventListener(type: 'error', on: () => void): void;
};

export const modelFolder = (): string => {
  const base = new URL(import.meta.env.BASE_URL, document.baseURI).href;
  return `${base}vendor/potion/${MODEL.folder}/`;
};

async function startWorker(): Promise<Port> {
  const { default: url } = await import('./embed.worker.ts?worker&url');
  return spawnWorker(url);
}

function connect(port: Port, folder: string): Promise<Embed> {
  const waiting = new Map<number, (vectors: Float32Array[]) => void>();
  let sent = 0;
  const embed: Embed = (texts) =>
    new Promise((resolve) => {
      sent += 1;
      waiting.set(sent, resolve);
      port.postMessage({ id: sent, texts });
    });
  return new Promise((resolve, reject) => {
    port.addEventListener('message', ({ data }) => {
      if ('progress' in data) state.value = { status: 'loading', progress: data.progress };
      else if ('ready' in data) resolve(embed);
      else if ('failed' in data) reject(new Error(data.failed));
      else {
        waiting.get(data.id)?.(data.vectors);
        waiting.delete(data.id);
      }
    });
    port.addEventListener('error', () => reject(new Error('the worker did not start')));
    port.postMessage({ load: folder });
  });
}

let loading: Promise<void> | null = null;

async function load(start: () => Promise<Port>, folder: () => string): Promise<void> {
  state.value = { status: 'loading', progress: 0 };
  let port: Port | undefined;
  try {
    port = await start();
    embedder.value = await connect(port, folder());
    state.value = { status: 'ready' };
  } catch (error) {
    console.warn('The model for filing suggestions did not load.', error);
    port?.terminate();
    state.value = { status: 'failed' };
    loading = null;
  }
}

/**
 * Loads the model once, 8 MB from this site, and resolves when that is over. After a failure the
 * next call tries again. Until then suggestions compare words only.
 */
export function loadModel(start = startWorker, folder = modelFolder): Promise<void> {
  if (embedder.peek()) return Promise.resolve();
  loading ??= load(start, folder);
  return loading;
}
