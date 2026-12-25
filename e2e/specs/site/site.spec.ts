import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from '../../support/fixtures.ts';
import type { Site } from '../../support/site.ts';

const pathsOf = (site: Site) =>
  [...site.read('/sitemap.xml').matchAll(/<loc>https:\/\/[^/]+([^<]+)<\/loc>/g)].map(
    ([, path = '']) => path,
  );

/** Every request that leaves the website. */
function watch(page: Page, site: Site): string[] {
  const outside: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== site.origin) outside.push(request.url());
  });
  return outside;
}

test('the sitemap lists the pages of every part of the website @smoke', ({ site }) => {
  expect(pathsOf(site)).toEqual(
    expect.arrayContaining([
      '/',
      '/changelog/',
      '/docs/',
      '/docs/getting-started/',
      '/docs/record-types/',
      '/docs/self-hosting/',
      '/docs/your-account/',
      '/privacy/',
      '/security/',
    ]),
  );
});

// One test for all pages takes longer with every guide that is added, until it runs out of time.
const PARTS = 4;
for (let part = 0; part < PARTS; part++) {
  test(`every page is accessible, fits a phone and asks no other host, part ${part + 1} of ${PARTS} @smoke`, async ({
    page,
    site,
  }) => {
    test.slow();
    const outside = watch(page, site);
    const paths = [...pathsOf(site), '/404.html'].filter((_, at) => at % PARTS === part);
    for (const path of paths) {
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        // 320 pixels is the narrowest window that WCAG 1.4.10 asks a page to fit.
        await page.setViewportSize({ width: colorScheme === 'light' ? 1280 : 320, height: 740 });
        await page.goto(`${site.origin}${path}`);
        await expect(page.locator('h1')).toHaveCount(1);
        const { violations } = await new AxeBuilder({ page }).analyze();
        const found = violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`);
        expect.soft(found, `${path} in ${colorScheme}`).toEqual([]);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect.soft(overflow, `${path} is wider than the ${colorScheme} window`).toBe(0);
      }
    }
    expect(outside).toEqual([]);
  });
}

test('a table that is wider than a phone scrolls inside the page @smoke', async ({
  page,
  site,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(`${site.origin}/docs/your-account/`);
  // Not every browser has hyphens for English. Without a language, none hyphenates.
  await page.evaluate(() => {
    document.documentElement.lang = '';
  });
  const table = page.getByRole('group', { name: 'Sign out, disconnect or delete?' });
  await expect
    .poll(() => table.evaluate((box) => box.scrollWidth - box.clientWidth))
    .toBeGreaterThan(0);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  await table.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => table.evaluate((box) => box.scrollLeft)).toBeGreaterThan(0);
});

test('every link inside the website leads somewhere @smoke', async ({ page, site }) => {
  const targets = new Map<string, string>();
  for (const path of pathsOf(site)) {
    await page.goto(`${site.origin}${path}`);
    const links = await page
      .locator('a[href]')
      .evaluateAll((all) => all.map((link) => (link as HTMLAnchorElement).href));
    for (const link of links) {
      const url = new URL(link.replace('https://deedbox.dortort.dev', site.origin));
      if (url.origin === site.origin) targets.set(url.pathname + url.hash, path);
    }
  }
  expect(targets.size).toBeGreaterThan(10);
  for (const [target, from] of targets) {
    const [path = '', id] = target.split('#');
    const response = await page.request.get(`${site.origin}${path}`);
    expect.soft(response.status(), `${target} on ${from}`).toBe(200);
    if (id) expect.soft(await response.text(), `${target} on ${from}`).toContain(`id="${id}"`);
  }
});

test('the homepage links the exact address of the privacy policy @smoke', async ({
  page,
  site,
}) => {
  await page.goto(`${site.origin}/`);
  // Google compares this link with the address on the consent screen.
  await expect(page.locator('a[href="https://deedbox.dortort.dev/privacy/"]')).toBeVisible();
  await expect(page.getByRole('main')).toContainText('asks for access to Google Drive');
});

test('search finds a guide @smoke', async ({ page, site }) => {
  await page.goto(`${site.origin}/docs/`);
  await page.getByRole('searchbox', { name: 'Search the docs' }).fill('api key');
  await page.getByRole('search').getByRole('link', { name: 'Host your own copy' }).click();
  await expect(page.locator('h1')).toHaveText('Host your own copy');
});
