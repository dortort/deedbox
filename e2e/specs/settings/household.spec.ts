import type { FakeGoogle } from '@deedbox/fake-google';
import type { Page } from '@playwright/test';
import { expect, test } from '../../support/fixtures.ts';
import { readStorage } from '../../support/storage.ts';

const PAGES = [{ type: 'family.person', title: 'Ann Rivers', files: [{ name: 'Birth.pdf' }] }];

const folder = (google: FakeGoogle, name: string) =>
  [...google.files.values()].find((file) => file.name === name && file.space === 'drive');

/** Without the shell of the app itself, which stays for the next person. */
async function kept(page: Page): Promise<string> {
  const found = Object.entries(await readStorage(page));
  return found
    .filter(([key]) => !key.startsWith('caches/'))
    .map(([, value]) => value)
    .join('\n');
}

test('renames a household, then deletes it into the trash of Drive @mobile', async ({
  app,
  google,
  me,
  page,
  seed,
}) => {
  await seed(me, { name: 'Rivers household', pages: PAGES });
  await seed(me, { name: 'Lake house' });
  await app.open();
  await app.signIn();
  await page.getByRole('main').getByRole('button', { name: 'Rivers household' }).click();
  await expect(app.heading).toHaveText('Rivers household');

  await app.goto('/settings');
  await expect(page.getByText(/ in 1 document$/)).toBeVisible();
  await expect(page.getByText(/^Your Google account uses/)).toBeVisible();
  await app.axe();
  const name = page.getByRole('textbox', { name: 'Household name' });
  await name.fill('Rivers and Moss');
  await name.press('Enter');
  await expect(page.getByRole('status').getByText('Name changed')).toBeVisible();
  await expect.poll(() => folder(google, 'Rivers and Moss')).toBeTruthy();

  await page.getByRole('button', { name: 'Delete household' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete “Rivers and Moss”?' });
  const sure = dialog.getByRole('button', { name: 'Delete household' });
  await expect(sure).toBeDisabled();
  await dialog.getByRole('textbox').fill('Rivers');
  await expect(sure).toBeDisabled();
  await app.axe();
  await dialog.getByRole('textbox').fill('rivers and moss');
  await sure.click();

  await expect(app.heading).toHaveText('Choose a household');
  await expect(page.getByRole('main').getByRole('button', { name: 'Lake house' })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('Rivers and Moss');
  await expect(page.getByText(/^Household deleted/)).toBeVisible();
  const root = folder(google, 'Rivers and Moss');
  expect(root?.trashed).toBe(true);
  await expect.poll(() => kept(page)).not.toContain('Ann Rivers');
});

test('a household that was trashed on another device can be closed', async ({
  app,
  google,
  load,
  me,
  page,
  seed,
}) => {
  const { id } = await seed(me, { name: 'Rivers household', pages: PAGES });
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  const { openApp } = await load<typeof import('@deedbox/app/test/device.ts')>('/test/device.ts');
  const { testClock } =
    await load<typeof import('@deedbox/app/src/core/testing.ts')>('/src/core/testing.ts');
  const clock = testClock(await page.evaluate(() => Date.now()));
  // Closed meanwhile, because an open one could learn of it now and say so before it is opened again.
  await page.goto('about:blank');
  await (await openApp(google, me.user, { clock })).drive.update(id, { trashed: true });

  await app.open();
  await app.signIn();
  await page.getByRole('button', { name: 'Close household' }).click();
  await expect(app.heading).toHaveText('Create your household');
});

test('disconnects, returns to the sign-in and leaves nothing on the device @docs', async ({
  app,
  google,
  me,
  page,
  picture,
  seed,
}) => {
  await seed(me, { name: 'Rivers household', pages: PAGES });
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  await app.goto('/settings');
  await picture('Your Google account in Settings', {
    docs: 'account',
    of: page.getByRole('region', { name: 'Google account' }),
  });

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download chats and preferences' }).click();
  expect((await downloading).suggestedFilename()).toBe('Deedbox 2027-03-01.json');

  await page.getByRole('button', { name: 'Disconnect Deedbox' }).click();
  const dialog = page.getByRole('dialog', { name: 'Disconnect Deedbox from Google?' });
  await expect(dialog).toContainText('stay in Google Drive');
  await picture('What disconnecting deletes', { docs: 'disconnect', of: dialog });
  await app.axe();
  await dialog.getByRole('button', { name: 'Disconnect Deedbox' }).click();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await expect(page.getByText('Deedbox no longer has access')).toBeVisible();

  const text = await kept(page);
  expect(text).not.toContain('Rivers');
  expect(text).not.toContain(me.user.email);
  expect(folder(google, 'Rivers household')?.trashed).toBe(false);
  expect([...google.files.values()].filter(({ space }) => space === 'appDataFolder')).toEqual([]);
});

test('says so when Google does not confirm that access has ended', async ({
  allowErrors,
  app,
  google,
  me,
  page,
  seed,
}) => {
  allowErrors(/oauth2\.googleapis\.com\/revoke/);
  await seed(me, { name: 'Rivers household' });
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  await app.goto('/settings');
  google.fail((r) => r.url.includes('oauth2.googleapis.com/revoke'), 'network');
  await page.getByRole('button', { name: 'Disconnect Deedbox' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect Deedbox' }).click();
  const result = page.getByRole('dialog', { name: 'Could not confirm that access has ended' });
  await expect(result).toBeVisible({ timeout: 20_000 });
  await expect(result.getByRole('link', { name: 'Open your Google permissions' })).toHaveAttribute(
    'href',
    'https://myaccount.google.com/permissions',
  );
  await app.axe();
  await result.getByRole('button', { name: 'Close' }).last().click();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  expect(await kept(page)).not.toContain('Rivers');
});

test('a partial member chooses a theme, but changes nothing of the household', async ({
  app,
  me,
  page,
  seed,
}) => {
  await seed(me, { name: 'Rivers household', pages: PAGES }, { as: 'partial-view' });
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  await app.goto('/settings');
  await expect(page.getByRole('region', { name: 'Household', exact: true })).toContainText(
    'Rivers household',
  );
  await expect(page.getByRole('textbox', { name: 'Household name' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete household' })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('Dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('combobox', { name: 'Language' })).toHaveCount(0);
});
