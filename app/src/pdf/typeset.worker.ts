import { typeset } from './typeset.ts';
import type { TypesetAnswer, TypesetRequest } from './typeset.ts';

declare const self: DedicatedWorkerGlobalScope;

// oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has none
const send = (answer: TypesetAnswer) => self.postMessage(answer);

self.addEventListener('message', ({ data }: MessageEvent<TypesetRequest>) => {
  typeset(data, (progress) => send({ progress })).then(
    (pdf) => send({ pdf }),
    (error: unknown) => send({ failed: String(error) }),
  );
});
