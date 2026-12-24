import { untilAborted } from '../core/reusable.ts';
import { spawnWorker } from '../core/spawnWorker.ts';
import { previewKind } from '../preview/kind.ts';
import { DocumentError } from '../preview/problem.ts';
import { textOfPage } from '../preview/text.ts';
import { createOcr } from './ocr.ts';
import { startTesseract } from './ocrTesseract.ts';
import type { OfficeAnswer, OfficeText } from './office.ts';
// oxlint-disable-next-line import/default -- Vite makes this module, which holds the address.
import officeWorker from './office.worker.ts?worker&url';
import type { ReadTools } from './read.ts';

/** A sheet of A4 at about 260 dots per inch. More makes recognition slower, not better. */
const MAX_PIXELS = 6_500_000;
/** Small print gains nothing from being drawn larger than 300 dots per inch. */
const MAX_PDF_SCALE = 300 / 72;

/** Large workbooks take some seconds. What takes longer has been made to. */
const OFFICE_MS = 60_000;

const scaleFor = (width: number, height: number, max: number) =>
  Math.min(max, Math.sqrt(MAX_PIXELS / (width * height)));

const openPdf: ReadTools<HTMLCanvasElement>['openPdf'] = async (file) => {
  const { loadPdf, paintPage } = await import('../preview/pdf.ts').catch((error: unknown) => {
    throw new DocumentError('unavailable', error);
  });
  const pdf = await loadPdf(file);
  return {
    count: pdf.numPages,
    text: async (n) => textOfPage(await pdf.getPage(n)),
    async picture(n, signal) {
      const page = await pdf.getPage(n);
      const { width, height } = page.getViewport({ scale: 1 });
      const scale = scaleFor(width, height, MAX_PDF_SCALE);
      // Drawn as for a printer, which does not stand still while the tab is in the background.
      const o = { width: width * scale, density: 1, signal, intent: 'print' } as const;
      const { canvas } = await paintPage(pdf, n, o);
      page.cleanup();
      return canvas;
    },
    close: () => void pdf.loadingTask.destroy(),
  };
};

const draw: ReadTools<HTMLCanvasElement>['draw'] = async (file, type) => {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) {
    if (previewKind(type) === 'image') throw new DocumentError('broken');
    return null;
  }
  const scale = scaleFor(bitmap.width, bitmap.height, 1);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  }
  bitmap.close();
  return canvas;
};

const office: ReadTools<HTMLCanvasElement>['office'] = async ({ signal, ...request }) => {
  const worker = spawnWorker(officeWorker);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const answer = new Promise<OfficeText>((resolve, reject) => {
    worker.addEventListener('message', ({ data }: MessageEvent<OfficeAnswer>) => {
      if ('text' in data) resolve(data.text);
      else reject(new DocumentError(data.problem));
    });
    worker.addEventListener('error', ({ message }) =>
      reject(new DocumentError('unavailable', message)),
    );
    timer = setTimeout(() => reject(new DocumentError('broken', 'it took too long')), OFFICE_MS);
  });
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has none
  worker.postMessage(request);
  try {
    return await untilAborted(answer, signal);
  } finally {
    clearTimeout(timer);
    worker.terminate();
  }
};

export const browserTools: ReadTools<HTMLCanvasElement> = {
  openPdf,
  draw,
  recognise: createOcr(startTesseract),
  office,
};
