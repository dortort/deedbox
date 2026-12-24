import type { OcrEngine } from './ocr.ts';

/** The build copies these files out of the packages. The development server has them in place. */
const ASSETS = import.meta.env.DEV
  ? {
      worker: 'node_modules/tesseract.js/dist/worker.min.js',
      core: 'node_modules/tesseract.js-core',
      language: 'node_modules/@tesseract.js-data/eng/4.0.0_best_int',
    }
  : {
      worker: 'vendor/tesseract/worker.min.js',
      core: 'vendor/tesseract',
      language: 'vendor/tesseract',
    };

const LSTM_ONLY = 1;

export async function startTesseract(): Promise<OcrEngine<HTMLCanvasElement>> {
  const { createWorker } = await import('tesseract.js');
  const base = new URL(import.meta.env.BASE_URL, document.baseURI).href;
  const worker = await new Promise<Awaited<ReturnType<typeof createWorker>>>((resolve, reject) => {
    const options = {
      // Left out, each of these three would point at a public server.
      workerPath: `${base}${ASSETS.worker}`,
      corePath: `${base}${ASSETS.core}`,
      langPath: `${base}${ASSETS.language}`,
      // The service worker keeps the files, checked against their hashes.
      cacheMethod: 'none',
      // Without it, a language file that cannot be loaded would leave this waiting for ever.
      errorHandler: reject,
    };
    // Its notes about a page would go to the console as errors.
    createWorker('eng', LSTM_ONLY, options, 'debug_file /dev/null').then(resolve, reject);
  });
  return {
    async recognise(picture) {
      const { data } = await worker.recognize(picture, { rotateAuto: true });
      return data.text;
    },
    end: () => void worker.terminate(),
  };
}
