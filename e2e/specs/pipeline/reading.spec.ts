import type { JSHandle, Page } from '@playwright/test';
import type { DocText } from '@deedbox/app/src/pipeline/types.ts';
import { samplePdf } from '@deedbox/app/src/preview/testing.ts';
import { letter, lockedPdf, scannedLetter } from '../../fixtures/scans/scans.ts';
import { expect, test } from '../../support/fixtures.ts';

type Reader = typeof import('@deedbox/app/src/pipeline/read.ts');

const PDF = 'application/pdf';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Puts bytes from here into the page. Playwright sends no binary data of its own accord. */
const fileIn = (page: Page, bytes: Uint8Array, type: string) =>
  page.evaluateHandle(
    ([data, mime]) =>
      new Blob([Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0))], { type: mime }),
    [Buffer.from(bytes).toString('base64'), type] as const,
  );

/** What the page asked of the site for text recognition. */
function assetsAsked(page: Page): string[] {
  const asked: string[] = [];
  page.context().on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/app/vendor/')) asked.push(pathname);
  });
  return asked;
}

const read = (reader: JSHandle<Reader>, file: JSHandle<Blob>): Promise<DocText> =>
  reader.evaluate(
    ({ readDocument }, blob) =>
      readDocument(blob, blob.type, { signal: new AbortController().signal }),
    file,
  );

const problemOf = (reader: JSHandle<Reader>, file: JSHandle<Blob>) =>
  reader.evaluate(
    ({ readDocument }, blob) =>
      readDocument(blob, blob.type, { signal: new AbortController().signal }).then(
        () => 'none',
        (error: { problem?: string }) => error.problem,
      ),
    file,
  );

test('a scan and a photo are read in the browser, with nothing but the files of the site', async ({
  app,
  google,
  inPage,
  page,
}) => {
  test.setTimeout(90_000);
  const asked = assetsAsked(page);
  await app.open();
  const reader = await inPage<Reader>('app/src/pipeline/read.ts');

  const scan = await read(reader, await fileIn(page, scannedLetter(), PDF));
  expect(scan.pages.map(({ from }) => from)).toEqual(['ocr']);
  expect(scan.pages[0]?.text).toMatch(/Policy number\s+HM-7731902/);
  expect(scan.pages[0]?.text).toMatch(/12 March 2027 to 11 March 2028/);

  const photo = await read(reader, await fileIn(page, letter, 'image/jpeg'));
  expect(photo.pages[0]?.text).toContain('Harbour Mutual Insurance');

  // The fixtures fail this for any request to a host that nobody modelled. Google was asked for
  // the script of its sign-in, as at every start.
  expect(google.requests.map(({ url }) => url)).toEqual(['https://accounts.google.com/gsi/client']);
  const recognition = asked.filter((path) => path.startsWith('/app/vendor/tesseract/'));
  expect(recognition.toSorted()).toEqual([
    '/app/vendor/tesseract/eng.traineddata.gz',
    expect.stringMatching(/^\/app\/vendor\/tesseract\/tesseract-core\S*-lstm\.wasm\.js$/),
    '/app/vendor/tesseract/worker.min.js',
  ]);
});

test('a PDF with text, an office file and files that cannot be read', async ({
  app,
  inPage,
  page,
}) => {
  const asked = assetsAsked(page);
  await app.open();
  const reader = await inPage<Reader>('app/src/pipeline/read.ts');
  const lines = ['Policy number: HX-20481', 'Period of cover: 1 April 2027 to 31 March 2028'];
  const text = samplePdf([{ title: 'Home insurance schedule', lines }]);
  expect(await read(reader, await fileIn(page, text, PDF))).toEqual({
    pages: [{ n: 1, text: ['Home insurance schedule', ...lines].join('\n'), from: 'text' }],
    truncated: false,
  });
  expect(asked.filter((path) => path.includes('tesseract'))).toEqual([]);

  expect(await problemOf(reader, await fileIn(page, lockedPdf, PDF))).toBe('password');
  const nonsense = new TextEncoder().encode('nonsense');
  expect(await problemOf(reader, await fileIn(page, nonsense, PDF))).toBe('broken');
  expect(await problemOf(reader, await fileIn(page, nonsense, DOCX))).toBe('broken');
});

test('reading stops within a page when it is cancelled, and works again after', async ({
  app,
  inPage,
  page,
}) => {
  test.setTimeout(90_000);
  await app.open();
  const reader = await inPage<Reader>('app/src/pipeline/read.ts');
  const file = await fileIn(page, scannedLetter(5), PDF);
  const stopped = await reader.evaluate(async ({ readDocument }, blob) => {
    const abort = new AbortController();
    const done: number[] = [];
    let cancelledAt = 0;
    const outcome = await readDocument(blob, blob.type, {
      signal: abort.signal,
      onProgress: (n) => {
        done.push(n);
        cancelledAt = performance.now();
        // The next page is on its way by then.
        setTimeout(() => abort.abort(new Error('cancelled')), 200);
      },
    }).catch((error: Error) => error.message);
    return { outcome, done, ms: performance.now() - cancelledAt };
  }, file);
  expect(stopped).toMatchObject({ outcome: 'cancelled', done: [1] });
  expect(stopped.ms).toBeLessThan(1000);
  const again = await read(reader, await fileIn(page, letter, 'image/jpeg'));
  expect(again.pages[0]?.text).toContain('Sam Rivers');
});

test('without its files, text recognition says that it is unavailable', async ({
  allowErrors,
  app,
  inPage,
  page,
}) => {
  allowErrors(/404 .*eng\.traineddata\.gz/);
  await app.open();
  const reader = await inPage<Reader>('app/src/pipeline/read.ts');
  const file = await fileIn(page, letter, 'image/jpeg');
  await page.route('**/eng.traineddata.gz', (route) => route.fulfill({ status: 404 }));
  expect(await problemOf(reader, file)).toBe('unavailable');
});

test('a quote is marked on its page, and a scan shows only the page @mobile', async ({
  app,
  inPage,
  page,
}) => {
  await app.open();
  const viewer = await inPage<typeof import('@deedbox/app/src/preview/Preview.testing.tsx')>(
    'app/src/preview/Preview.testing.tsx',
  );
  const pdf = samplePdf([
    { title: 'Home insurance schedule', lines: ['Policyholder: Sam Rivers'] },
    { title: 'What is covered', lines: ['Theft from the home', 'Excess for each claim: 250 GBP'] },
  ]);
  const show = async (bytes: Uint8Array, quote: string, at: number) =>
    viewer.evaluate(
      ({ show: display }, o) =>
        display({ blob: o.blob, highlight: { page: o.at, quote: o.quote } }),
      { blob: await fileIn(page, bytes, PDF), quote, at },
    );
  await show(pdf, 'Excess  for each claim:\n250', 2);
  await expect(page.locator('mark')).toHaveText('Excess for each claim: 250');
  await expect(page.locator('mark')).toBeInViewport();
  await expect(page.getByRole('combobox', { name: 'Page' })).toHaveValue('2');
  await app.axe();

  await show(scannedLetter(2), 'HM-7731902', 2);
  await expect(page.getByRole('combobox', { name: 'Page' })).toHaveValue('2');
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.locator('mark')).toHaveCount(0);
});
