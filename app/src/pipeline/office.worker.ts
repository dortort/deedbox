import { DocumentError } from '../preview/problem.ts';
import { officeText } from './office.ts';
import type { OfficeAnswer, OfficeRequest } from './office.ts';

declare const self: DedicatedWorkerGlobalScope;

async function answer({ file, kind, maxBytes }: OfficeRequest): Promise<OfficeAnswer> {
  try {
    return { text: await officeText(file, kind, maxBytes) };
  } catch (error) {
    return { problem: error instanceof DocumentError ? error.problem : 'broken' };
  }
}

self.addEventListener('message', ({ data }: MessageEvent<OfficeRequest>) => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has none
  void answer(data).then((found) => self.postMessage(found));
});
