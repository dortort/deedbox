import { createHash } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '../../support/fixtures.ts';
import { expectScreensKept } from '../../support/offline.ts';

const HOUSEHOLD = { name: 'Rivers household' };
const OFFLINE = /ERR_INTERNET_DISCONNECTED/;

const sri = (text: string) => `sha256-${createHash('sha256').update(text).digest('base64')}`;

/** Tabs forward until this control has the focus, as somebody without a mouse would. */
async function tabTo(page: Page, name: string | RegExp): Promise<void> {
  const target = page.getByRole('link', { name }).or(page.getByRole('button', { name }));
  for (let presses = 0; presses < 100; presses++) {
    await page.keyboard.press('Tab');
    if (await target.filter({ visible: true }).evaluate((e) => e === document.activeElement))
      return;
  }
  throw new Error(`${String(name)} cannot be reached with the Tab key`);
}

test('works with the keyboard alone @mobile', async ({ app, page, seed, me, isMobile }) => {
  await seed(me, HOUSEHOLD);
  await app.open('/nowhere');
  await tabTo(page, 'Continue with Google');
  const opening = page.waitForEvent('popup');
  await page.keyboard.press('Enter');
  await app.answer(await opening);
  await expect(app.heading).toHaveText('Page not found');

  await tabTo(page, 'Skip to content');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await tabTo(page, 'Go to Home');
  await page.keyboard.press('Enter');
  await expect(app.heading).toHaveText('Rivers household');

  const account = isMobile ? 'More' : /sam@example\.com/;
  await tabTo(page, account);
  await page.keyboard.press('Enter');
  const items = page.getByRole('menuitem').filter({ visible: true });
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('Escape');
  const button = page.getByRole('button', { name: account });
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('ArrowDown');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('End');
  await expect(items.filter({ hasText: 'Sign out' })).toBeFocused();
  // The navigation comes first, and then what is about the account.
  await expect(items.nth(-2)).toHaveText('Switch household');
  if (isMobile) await expect(items.nth(-3)).toHaveText('Settings');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
});

test('a new screen takes the focus and names the document @mobile', async ({
  app,
  me,
  page,
  seed,
}) => {
  await seed(me, HOUSEHOLD);
  await app.open();
  await expect(page).toHaveTitle('Your household’s records, in your own Drive · Deedbox');
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  await expect(app.heading).toBeFocused();
  await app.goto('/nowhere');
  await expect(page).toHaveTitle('Page not found · Deedbox');
  await page.goBack();
  await expect(app.heading).toHaveText('Rivers household');
  await expect(app.heading).toBeFocused();
  await expect(page).toHaveTitle('Rivers household · Deedbox');
});

test('every screen passes axe in both themes @mobile', async ({ advance, app, page }) => {
  await app.open();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
  await app.axe();
  await app.signIn();
  await expect(app.heading).toHaveText('Create your household');
  await app.axe();
  await page.getByLabel('Household name').fill('');
  await page.getByRole('button', { name: 'Create household' }).click();
  await expect(page.getByText('Give your household a name.')).toBeVisible();
  await app.axe();
  await page.getByLabel('Household name').fill('Rivers household');
  await page.getByRole('button', { name: 'Create household' }).click();
  await expect(app.heading).toHaveText('Rivers household');
  await app.axe();
  await app.openMenu();
  await app.axe();
  await page.keyboard.press('Escape');
  await app.goto('/nowhere');
  await app.axe();
  await advance(61 * 60_000);
  await expect(page.getByRole('button', { name: 'Reconnect' })).toBeEnabled();
  await app.axe();
});

test('the website passes axe in both themes @mobile', async ({ allowErrors, app, page, site }) => {
  allowErrors(/status of 404 .*\/nowhere/);
  for (const [path, title] of [
    ['/', 'Deedbox'],
    ['/privacy/', 'Privacy'],
    ['/nowhere', 'Page not found'],
  ] as const) {
    await page.goto(`${site.origin}${path}`);
    await expect(page).toHaveTitle(new RegExp(title));
    await app.axe();
  }
});

test('opens the household without a connection @mobile', async ({
  allowErrors,
  app,
  context,
  me,
  page,
  seed,
  site,
}) => {
  allowErrors(OFFLINE);
  await seed(me, HOUSEHOLD);
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  await expectScreensKept(page, site);
  await context.setOffline(true);
  await page.reload();
  await expect(app.heading).toHaveText('Rivers household');
  await expect(page.getByText('Deedbox cannot reach Google.')).toBeVisible();

  await context.setOffline(false);
  await app.google(page.getByRole('button', { name: 'Reconnect' }));
  await expect(page.getByText('Google has ended this session.')).toBeHidden();
});

test('a new version waits until the person reloads @mobile', async ({ app, page, site }) => {
  await app.open();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await app.signIn();
  await page.getByRole('button', { name: 'Create household' }).click();
  await expect(app.heading).toHaveText('Rivers household');

  const now = site.read('/app/');
  const next = now.replace('<html lang="en">', '<html lang="en" data-release="next">');
  site.replace('/app/', next);
  const worker = site.read('/app/sw.js');
  expect(worker).toContain(sri(now));
  site.replace('/app/sw.js', worker.replaceAll(sri(now), sri(next)));

  const document = page.locator('html');
  await page.reload();
  const banner = page.getByRole('status').filter({ hasText: 'A new version of Deedbox is ready.' });
  await expect(banner).toBeVisible();
  await expect(document).not.toHaveAttribute('data-release');
  await page.reload();
  await expect(banner).toBeVisible();
  await expect(document).not.toHaveAttribute('data-release');

  await banner.getByRole('button', { name: 'Reload' }).click();
  await expect(document).toHaveAttribute('data-release', 'next');
  await expect(app.heading).toHaveText('Rivers household');
  await expect(banner).toBeHidden();
});
