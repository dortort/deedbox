import type { Page } from '@playwright/test';
import { expect, test } from '../../support/fixtures.ts';
import { expectScreensKept } from '../../support/offline.ts';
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

test.beforeEach(async ({ allowErrors, app, me, page, seed, site }) => {
  allowErrors(/ERR_INTERNET_DISCONNECTED/);
  await seed(me, HOUSEHOLD);
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  // Nobody has opened the passport. It is there because of its type.
  await expect.poll(() => kept(page, /^deedbox\/blobs/)).toContain(PASSPORT);
  await expectScreensKept(page, site);
});

test('important documents and every screen stay on the device @mobile', async ({
  app,
  context,
  page,
}) => {
  expect(await kept(page, /^deedbox\/blobs/)).not.toContain('School report');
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

test('a record and a passport can be read offline, and changed only online @mobile @docs', async ({
  app,
  context,
  page,
  picture,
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
  const files = main.getByRole('region', { name: 'Files' }).getByRole('listitem');
  await expect(files.filter({ hasText: 'Passport' })).toContainText('Available offline');
  await expect(files.filter({ hasText: 'School' })).not.toContainText('Available offline');
  await picture('A record read offline', { docs: 'offline' });
  await picture('The passport is kept on the device', {
    docs: 'files',
    of: main.getByRole('region', { name: 'Files' }),
  });

  await passport.first().click();
  await expect(main.getByText(PASSPORT)).toBeVisible();
  await page.goBack();

  await context.setOffline(false);
  await app.google(page.getByRole('button', { name: 'Reconnect' }));
  await expect(banner(page)).toBeHidden();
  await expect(app.heading).toContainText('Sam Rivers');
  await expect(change.first()).toBeVisible();
});
