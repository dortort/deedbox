import { createHash } from 'node:crypto';
import { expect, test } from '../../support/fixtures.ts';

const UNLISTED = 'https://collector.example/';

test('runs clean, and only what Deedbox needs is contacted', async ({ app, google, page }) => {
  // The fixtures fail this on any console error and on any host nobody modelled.
  await app.open();
  await app.signIn();
  await page.getByRole('button', { name: 'Create household' }).click();
  await expect(app.heading).toHaveText('Rivers household');
  await app.signOut();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
  const hosts = new Set(google.requests.map(({ url }) => new URL(url).hostname));
  expect([...hosts].toSorted()).toEqual(['accounts.google.com', 'www.googleapis.com']);
});

test('refuses to run inside another page', async ({ page, site }) => {
  // The other name of this machine makes it another site, as it would be in an attack.
  const other = site.origin.replace('localhost', '127.0.0.1');
  site.replace(
    '/other.html',
    `<!doctype html><title>Other</title><iframe src="${site.origin}/app/"></iframe>`,
  );
  await page.goto(`${other}/other.html`);
  const framed = page.frameLocator('iframe');
  await expect(framed.getByText('Deedbox does not run inside another page.')).toBeVisible();
  await expect(framed.getByRole('button')).toHaveCount(0);
  const opening = page.waitForEvent('popup');
  await framed.getByRole('link', { name: 'Open Deedbox in its own tab' }).click();
  const tab = await opening;
  await expect(tab.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
});

test('neither the page nor a worker it starts can reach an unlisted host', async ({
  allowErrors,
  app,
  inPage,
  page,
  site,
}) => {
  allowErrors(/collector\.example.*Content Security Policy/);
  const urls = [UNLISTED, 'https://www.googleapis.com/drive/v3/about?fields=user'];
  site.replace(
    '/app/probe.js',
    `const ask = (url) => fetch(url).then(() => 'answered', () => 'refused');
    postMessage(await Promise.all(${JSON.stringify(urls)}.map(ask)));`,
  );
  await app.open();
  const worker = await inPage<typeof import('@deedbox/app/src/core/spawnWorker.ts')>(
    'app/src/core/spawnWorker.ts',
  );
  const inWorker = await worker.evaluate(
    ({ spawnWorker }) =>
      new Promise((resolve, reject) => {
        // Relative to the page, as the build writes it.
        const started = spawnWorker('probe.js');
        started.addEventListener('message', ({ data }) => resolve(data));
        started.addEventListener('error', () => reject(new Error('the worker did not start')));
      }),
  );
  const onPage = await page.evaluate(
    (url) =>
      fetch(url).then(
        () => 'answered',
        () => 'refused',
      ),
    UNLISTED,
  );
  // Google answers that a token is missing, which is an answer. The proxy saw nothing of the other
  // host, or the fixtures would fail this test.
  expect({ onPage, inWorker }).toEqual({ onPage: 'refused', inWorker: ['refused', 'answered'] });
});

test('refuses a chunk that is not the one that was built', async ({ allowErrors, page, site }) => {
  allowErrors(/Failed to find a valid digest/, /Failed to fetch dynamically imported module/);
  const map = /<script type="importmap">([^<]*)</.exec(site.read('/app/'))?.[1] ?? '';
  const { integrity } = JSON.parse(map) as { integrity: Record<string, string> };
  const boot = Object.keys(integrity).find((path) => path.includes('/boot-')) ?? '';
  const built = createHash('sha256').update(site.read(boot)).digest('base64');
  expect(integrity[boot]).toBe(`sha256-${built}`);

  site.replace(boot, `${site.read(boot)}\nwindow.tampered = true;`);
  await page.goto(`${site.origin}/app/`);
  await expect(page.getByRole('heading', { name: 'Deedbox could not start' })).toBeVisible();
  expect(await page.evaluate(() => 'tampered' in window)).toBe(false);

  site.restore();
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
});
