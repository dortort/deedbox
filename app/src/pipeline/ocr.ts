import { createReusable, untilAborted } from '../core/reusable.ts';
import { DocumentError } from '../preview/problem.ts';

export interface OcrEngine<Picture> {
  recognise(picture: Picture, signal: AbortSignal): Promise<string>;
  end(): void;
}

export type Recognise<Picture> = (picture: Picture, signal: AbortSignal) => Promise<string>;

/** It holds some hundred megabytes. */
const IDLE_MS = 60_000;

/** One engine for all documents. It starts with the first picture and ends when it is idle. */
export function createOcr<Picture>(start: () => Promise<OcrEngine<Picture>>): Recognise<Picture> {
  const engine = createReusable({
    start: () =>
      start().catch((error: unknown) => {
        throw new DocumentError('unavailable', error);
      }),
    end: (running) => running.end(),
    idleMs: IDLE_MS,
  });
  return (picture, signal) =>
    engine.use(async (running) => {
      try {
        return await untilAborted(running.recognise(picture, signal), signal);
      } catch (error) {
        // It cannot be stopped within a page, and after a failure its memory cannot be trusted.
        engine.end();
        throw error;
      }
    }, signal);
}
