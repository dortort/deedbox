import { findInPhoto, makePage } from './photo.ts';
import { NotAPhoto } from './problem.ts';
import type { ScanAnswer, ScanRequest } from './photo.ts';

declare const self: DedicatedWorkerGlobalScope;

// oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has none
const send = (answer: ScanAnswer) => self.postMessage(answer);

self.addEventListener('message', ({ data }: MessageEvent<ScanRequest>) => {
  const { photo, page } = data;
  const work = async (): Promise<ScanAnswer> =>
    page ? { page: await makePage(photo, page) } : { quad: await findInPhoto(photo) };
  work().then(send, (error: unknown) =>
    send({ failed: String(error), isPhoto: !(error instanceof NotAPhoto) }),
  );
});
