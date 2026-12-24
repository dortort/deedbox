import type { Page } from '@playwright/test';
import { expect, test } from '../../support/fixtures.ts';
import { readStorage } from '../../support/storage.ts';

const PASSPORT = 'Passport of Sam Rivers, number 533380006';
const HOUSEHOLD = {
  name: 'Rivers household',
  pages: [
    {
      type: 'family.person',
      title: 'Sam Rivers',
      id: 'page-sam',
      files: [
        { name: 'Passport.txt', docType: 'family.passport', content: PASSPORT },
        { name: 'School.txt', docType: 'family.education-record', content: 'School report' },
      ],
    },
  ],
};

const banner = (page: Page) => page.getByRole('status').filter({ hasText: 'You are offline.' });

/** What this browser keeps under names that match, unsealed. */
async function kept(page: Page, name: RegExp): Promise<string> {
  const entries = Object.entries(await readStorage(page));
  return entries
    .filter(([key]) => name.test(key))
    .map(([key, value]) => `${key} ${value}`)
    .join('\n');
}

test.beforeEach(async ({ allowErrors, app, me, page, seed }) => {
  allowErrors(/ERR_INTERNET_DISCONNECTED/);
  await seed(me, HOUSEHOLD);
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  // Nobody has opened the passport. It is there because of its type.
  await expect.poll(() => kept(page, /^deedbox\/blobs/)).toContain(PASSPORT);
});

test('important documents and every screen stay on the device @mobile', async ({
  app,
  context,
  page,
  site,
}) => {
  expect(await kept(page, /^deedbox\/blobs/)).not.toContain('School report');
  const list = /"?\/app\/(?:assets|vendor\/pdfjs)\/[^`"']+/g;
  const files = (site.read('/app/sw.js').match(list) ?? []).map((path) => path.replace('"', ''));
  expect(files.length).toBeGreaterThan(20);
  await expect
    .poll(async () => {
      const names = await page.evaluate(async () => {
        const cache = await caches.open('deedbox-files');
        return (await cache.keys()).map(({ url }) => new URL(url).pathname);
      });
      return files.filter((file) => !names.includes(file));
    })
    .toEqual([]);

  await expect(banner(page)).toBeHidden();
  await context.setOffline(true);
  await expect(banner(page)).toBeVisible();
  await app.axe();
  await page.reload();
  await expect(app.heading).toHaveText('Rivers household');
  await expect(banner(page)).toBeVisible();

  await context.setOffline(false);
  await expect(banner(page)).toBeHidden();
});

test('a record and a passport can be read offline, and changed only online @mobile', async ({
  app,
  context,
  page,
}) => {
  const main = page.getByRole('main');
  // A form that stands open, or the button that opens it.
  const fields = main.locator('input, textarea').and(page.locator(':enabled:not([readonly])'));
  const change = fields.or(main.getByRole('button', { name: /^(Edit|Add|Save)/, disabled: false }));
  const passport = main.getByRole('link', { name: /Passport/ });

  await context.setOffline(true);
  await page.reload();
  await expect(app.heading).toHaveText('Rivers household');
  await app.goto('/p/page-sam');
  await expect(app.heading).toContainText('Sam Rivers');
  await expect(banner(page)).toBeVisible();
  await expect(change).toHaveCount(0);

  await passport.first().click();
  await expect(main.getByText(PASSPORT)).toBeVisible();
  await page.goBack();

  await context.setOffline(false);
  await app.google(page.getByRole('button', { name: 'Reconnect' }));
  await expect(banner(page)).toBeHidden();
  await expect(app.heading).toContainText('Sam Rivers');
  await expect(change.first()).toBeVisible();
});
