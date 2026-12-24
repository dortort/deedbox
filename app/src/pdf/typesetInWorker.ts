import { untilAborted } from '../core/reusable.ts';
import { spawnWorker } from '../core/spawnWorker.ts';
import type { TypesetAnswer, TypesetRequest } from './typeset.ts';
// oxlint-disable-next-line import/default -- Vite makes this module, which holds the address.
import url from './typeset.worker.ts?worker&url';

/** The worker ends with the document, so that stopping takes no time and it keeps no copy. */
export async function typesetInWorker(
  request: TypesetRequest,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  signal?.throwIfAborted();
  const worker = spawnWorker(url);
  const answer = new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    worker.addEventListener('message', ({ data }: MessageEvent<TypesetAnswer>) => {
      if ('progress' in data) onProgress(data.progress);
      else if ('pdf' in data) resolve(data.pdf);
      else reject(new Error(data.failed));
    });
    worker.addEventListener('error', ({ message }) => reject(new Error(message)));
  });
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has none
  worker.postMessage(request);
  try {
    return await untilAborted(answer, signal);
  } finally {
    worker.terminate();
  }
}
