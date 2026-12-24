import { expect, it, vi } from 'vitest';
import { createOcr } from './ocr.ts';
import { startTesseract } from './ocrTesseract.ts';

function drawn(words: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 200;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, 900, 200);
  context.fillStyle = '#000';
  context.font = '60px sans-serif';
  context.fillText(words, 40, 120);
  return canvas;
}

it(
  'sends no page to an engine that was ended while the page was encoded',
  { timeout: 60_000 },
  async () => {
    const unhandled: unknown[] = [];
    const note = (event: PromiseRejectionEvent) => {
      event.preventDefault();
      unhandled.push(event.reason);
    };
    addEventListener('unhandledrejection', note);
    const post = vi.spyOn(Worker.prototype, 'postMessage');
    const terminate = vi.spyOn(Worker.prototype, 'terminate');
    try {
      const ocr = createOcr(startTesseract);
      const abort = new AbortController();
      const page = drawn('Gate code 4471');
      let finishEncoding = () => {};
      const encoding = new Promise<void>((resolve) => {
        page.toBlob = (done, ...how) => {
          finishEncoding = () => HTMLCanvasElement.prototype.toBlob.call(page, done, ...how);
          resolve();
        };
      });
      const given = ocr(page, abort.signal).catch((error: unknown) => error);
      await encoding;
      abort.abort('enough');
      expect(await given).toBe('enough');
      await vi.waitFor(() => expect(terminate).toHaveBeenCalledTimes(1));
      const [ended] = terminate.mock.contexts;

      finishEncoding();
      // The next page takes far longer than the rest of the first one would.
      const { signal } = new AbortController();
      expect((await ocr(drawn('Gate code 4471'), signal)).trim()).toBe('Gate code 4471');
      expect(unhandled).toEqual([]);
      const pictures = post.mock.calls.flatMap(([message], i) =>
        message.action === 'recognize' ? [post.mock.contexts[i]] : [],
      );
      expect(pictures).toHaveLength(1);
      expect(pictures).not.toContain(ended);
    } finally {
      removeEventListener('unhandledrejection', note);
      vi.restoreAllMocks();
    }
  },
);
