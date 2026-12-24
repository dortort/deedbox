import { getDocument, PasswordException, PDFWorker, TextLayer } from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { spawnWorker } from '../core/spawnWorker.ts';

/** The build copies these files out of the package. The development server has them in place. */
const ASSETS = import.meta.env.DEV
  ? { worker: 'node_modules/pdfjs-dist/build/', data: 'node_modules/pdfjs-dist/' }
  : { worker: 'vendor/pdfjs/', data: 'vendor/pdfjs/' };

export type PdfProblem = 'password' | 'broken' | 'unavailable';

export class PdfError extends Error {
  override name = 'PdfError';
  problem: PdfProblem;

  constructor(problem: PdfProblem) {
    super(problem);
    this.problem = problem;
  }
}

interface Running {
  worker: PDFWorker;
  failed: Promise<never>;
}

let running: Running | null = null;

/** One for all documents, because it takes a moment to start. */
function pdfWorker(): Running {
  if (running) return running;
  const base = new URL(import.meta.env.BASE_URL, document.baseURI).href;
  const port = spawnWorker(`${base}${ASSETS.worker}pdf.worker.min.mjs`);
  const failed = new Promise<never>((_, reject) => {
    port.addEventListener('error', () => {
      running = null;
      reject(new PdfError('unavailable'));
    });
  });
  // Nobody may be waiting for a document when it fails.
  failed.catch(() => {});
  running = { worker: PDFWorker.create({ port }), failed };
  return running;
}

/** Rejects with a `PdfError`. The caller ends it with `loadingTask.destroy()`. */
export async function loadPdf(file: Blob): Promise<PDFDocumentProxy> {
  const { worker, failed } = pdfWorker();
  const data = `${new URL(import.meta.env.BASE_URL, document.baseURI).href}${ASSETS.data}`;
  const task = getDocument({
    data: await file.arrayBuffer(),
    worker,
    cMapUrl: `${data}cmaps/`,
    iccUrl: `${data}iccs/`,
    standardFontDataUrl: `${data}standard_fonts/`,
    wasmUrl: `${data}wasm/`,
    verbosity: 0,
  });
  try {
    return await Promise.race([task.promise, failed]);
  } catch (error) {
    void task.destroy();
    if (error instanceof PdfError) throw error;
    throw new PdfError(error instanceof PasswordException ? 'password' : 'broken');
  }
}

/** Beyond this, some phones draw nothing at all. */
const MAX_PIXELS = 16_000_000;

export interface PaintedPage {
  canvas: HTMLCanvasElement;
  /** In CSS pixels. */
  width: number;
  height: number;
}

/** Draws page `n`, `width` CSS pixels wide, with `density` real pixels for each of them. */
export async function paintPage(
  pdf: PDFDocumentProxy,
  n: number,
  o: { width: number; density: number; signal: AbortSignal; intent?: 'print' },
): Promise<PaintedPage> {
  const page = await pdf.getPage(n);
  o.signal.throwIfAborted();
  const natural = page.getViewport({ scale: 1 });
  const height = (natural.height / natural.width) * o.width;
  const density = Math.min(o.density, Math.sqrt(MAX_PIXELS / (o.width * height)));
  const viewport = page.getViewport({ scale: (o.width / natural.width) * density });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const task = page.render({ canvas, viewport, intent: o.intent ?? 'display' });
  const stop = () => task.cancel();
  o.signal.addEventListener('abort', stop);
  try {
    await task.promise;
  } finally {
    o.signal.removeEventListener('abort', stop);
  }
  return { canvas, width: o.width, height };
}

/** Lays the words of page `n` invisibly over its picture, to be selected, searched and read out. */
export async function layText(
  pdf: PDFDocumentProxy,
  n: number,
  container: HTMLElement,
  width: number,
): Promise<void> {
  const page = await pdf.getPage(n);
  const scale = width / page.getViewport({ scale: 1 }).width;
  container.style.setProperty('--total-scale-factor', String(scale));
  const viewport = page.getViewport({ scale });
  const textContentSource = await page.getTextContent();
  await new TextLayer({ textContentSource, container, viewport }).render();
}
