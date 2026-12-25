import { createReusable, untilAborted } from '../core/reusable.ts';
import { spawnWorker } from '../core/spawnWorker.ts';
import type { Quad } from './geometry.ts';
import type { PageOptions, PagePicture, ScanAnswer, ScanRequest } from './photo.ts';
import { NotAPhoto } from './problem.ts';
// oxlint-disable-next-line import/default -- Vite makes this module, which holds the address.
import url from './scan.worker.ts?worker&url';

/** Somebody who takes the next page is back within this time. */
const IDLE_MS = 60_000;

const running = createReusable<Worker>({
  start: async () => spawnWorker(url),
  end: (worker) => worker.terminate(),
  idleMs: IDLE_MS,
});

async function ask(request: ScanRequest, signal?: AbortSignal): Promise<ScanAnswer> {
  return running.use(async (worker) => {
    const done = new AbortController();
    const o = { signal: done.signal };
    const answer = new Promise<ScanAnswer>((resolve, reject) => {
      worker.addEventListener('message', ({ data }: MessageEvent<ScanAnswer>) => resolve(data), o);
      worker.addEventListener('error', ({ message }) => reject(new Error(message)), o);
    });
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has none
    worker.postMessage(request);
    try {
      return await untilAborted(answer, signal);
    } catch (error) {
      // Its late answer would be taken for that to the next request.
      running.end();
      throw error;
    } finally {
      done.abort();
    }
  }, signal);
}

function failure(answer: { failed: string; isPhoto: boolean }): Error {
  return answer.isPhoto ? new Error(answer.failed) : new NotAPhoto(answer.failed);
}

/** Null when it is not clear where the page is. Rejects with `NotAPhoto`. */
export async function findCorners(photo: Blob, signal?: AbortSignal): Promise<Quad | null> {
  const answer = await ask({ photo }, signal);
  if ('failed' in answer) throw failure(answer);
  return 'quad' in answer ? answer.quad : null;
}

export async function pictureOf(
  photo: Blob,
  page: PageOptions,
  signal?: AbortSignal,
): Promise<PagePicture> {
  const answer = await ask({ photo, page }, signal);
  if ('page' in answer) return answer.page;
  throw 'failed' in answer ? failure(answer) : new Error('no page');
}
