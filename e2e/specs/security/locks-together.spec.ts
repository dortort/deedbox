import type { Page } from '@playwright/test';
import { writePapers } from '../../fixtures/files/papers.ts';
import { expect, test } from '../../support/fixtures.ts';
import { lockAll } from '../../support/lockedFields.ts';
import { fitReader } from '../../support/passkeys.ts';
import { setWorkerClock, share } from '../../support/share.ts';

const MINUTE = 60_000;
const PASSPHRASE = 'heron under the harbour roof';
const HOUSEHOLD = {
  name: 'Rivers household',
  pages: [
    {
      id: 'sam',
      type: 'family.person',
      title: 'Sam Rivers',
      fields: { passportNumber: '533380006' },
    },
  ],
};

const section = (page: Page) => page.getByRole('region', { name: 'App lock' });
const locked = (page: Page) => page.getByRole('heading', { name: 'Deedbox is locked' });
const unlockApp = (page: Page) => page.getByRole('button', { name: 'Unlock', exact: true }).click();

for (const { secret, name } of [
  { secret: true, name: 'a passkey that encrypts' },
  { secret: false, name: 'a screen lock' },
]) {
  test(`${name} and locked fields go together, by hand and by themselves`, async ({
    advance,
    app,
    google,
    load,
    me,
    page,
    seed,
  }) => {
    test.setTimeout(120_000);
    const ref = await seed(me, HOUSEHOLD);
    await lockAll({ google, load, page }, me.user, ref, PASSPHRASE);
    await fitReader(page, { secret });
    await app.open('/settings');
    await app.signIn();
    await section(page).getByRole('button', { name: 'Turn on App lock' }).click();
    await page.getByRole('button', { name: 'Create the passkey' }).click();
    if (!secret) await page.getByRole('button', { name: 'Use the screen lock' }).click();
    await expect(section(page).getByText('App lock is on.')).toBeVisible();
    const minutes = section(page).getByLabel('Lock when I have not used Deedbox for');
    await minutes.selectOption({ label: '15 minutes' });

    const details = page.getByRole('region', { name: 'Details', exact: true });
    const unlockField = details.getByRole('button', { name: 'Unlock Passport number' });
    const dialog = page.getByRole('dialog', { name: 'Unlock sensitive details' });
    const showNumber = async () => {
      await unlockField.click();
      await dialog.getByLabel('Passphrase').fill(PASSPHRASE);
      await dialog.getByRole('button', { name: 'Unlock', exact: true }).click();
      await details.getByRole('button', { name: 'Show Passport number' }).click();
      await expect(details.getByText('533380006')).toBeVisible();
    };

    await app.goto('/p/sam');
    await showNumber();
    const menu = await app.openMenu();
    await menu.getByRole('menuitem', { name: 'Lock' }).click();
    await expect(locked(page)).toBeVisible();
    await unlockApp(page);
    await expect(app.heading).toHaveText('Sam Rivers');
    await expect(unlockField).toBeVisible();

    // The fields lock first, and the app a while later.
    await showNumber();
    await advance(11 * MINUTE);
    await expect(app.heading).toHaveText('Sam Rivers');
    await expect(unlockField).toBeVisible();
    await expect(details.getByText('533380006')).toHaveCount(0);
    await unlockField.click();
    await dialog.getByLabel('Passphrase').fill('heron under');
    await advance(16 * MINUTE);
    await expect(locked(page)).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await unlockApp(page);
    await expect(app.heading).toHaveText('Sam Rivers');
    await expect(unlockField).toBeVisible();
  });
}

test('a file shared while Deedbox is locked waits behind the lock @mobile', async ({
  app,
  google,
  me,
  page,
  seed,
  site,
}, info) => {
  await seed(me, HOUSEHOLD);
  await fitReader(page, { secret: true });
  const folder = writePapers(info.outputPath());
  await setWorkerClock(page, site);
  await app.open('/settings');
  await app.signIn();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await section(page).getByRole('button', { name: 'Turn on App lock' }).click();
  await page.getByRole('button', { name: 'Create the passkey' }).click();
  await expect(section(page).getByText('App lock is on.')).toBeVisible();

  await share(page, site, [`${folder}/Home insurance schedule.pdf`]);
  await expect(locked(page)).toBeVisible();
  await expect(page.getByText('1 shared file is waiting.')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Home insurance schedule');
  await unlockApp(page);
  await expect(app.heading).toHaveText('Files from another app');
  await app.google(page.getByRole('button', { name: 'Reconnect' }));
  await page.getByRole('button', { name: 'Add 1 file' }).click();
  await expect(app.heading).toHaveText('Inbox');
  await expect(page.getByRole('main')).toContainText('Home insurance schedule.pdf');
  const added = [...google.files.values()].filter(
    ({ name }) => name === 'Home insurance schedule.pdf',
  );
  expect(added).toMatchObject([{ appProperties: { 'vf.src': 'share' } }]);
});
