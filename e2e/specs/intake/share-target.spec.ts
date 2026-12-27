import { writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { FakeGoogle } from '@deedbox/fake-google';
import { passport, writePapers } from '../../fixtures/files/papers.ts';
import { expect, test } from '../../support/fixtures.ts';
import { setWorkerClock, share } from '../../support/share.ts';
import { readStorage } from '../../support/storage.ts';

/** What was shared and is still on the device, taken over or not. */
const heldBack = async (page: Page) =>
  Object.keys(await readStorage(page)).filter((key) =>
    /^deedbox(-incoming\/|\/drafts\/)/.test(key),
  );

const filed = (google: FakeGoogle, name: string) =>
  [...google.files.values()].filter((file) => file.name === name && !file.trashed);

const HOUSEHOLD = {
  name: 'Rivers household',
  pages: [
    {
      type: 'family.person',
      title: 'Sam Rivers',
      files: [{ name: 'Old.pdf', content: passport }],
    },
  ],
};

test('files that another app shares wait for the sign-in and go to the Inbox @mobile @docs-phone', async ({
  app,
  google,
  me,
  page,
  picture,
  seed,
  site,
}, info) => {
  await seed(me, HOUSEHOLD);
  const folder = writePapers(info.outputPath());
  const schedule = `${folder}/Home insurance schedule.pdf`;
  const program = info.outputPath('setup.exe');
  writeFileSync(program, 'MZ');
  await setWorkerClock(page, site);
  await app.open();
  await page.evaluate(() => navigator.serviceWorker.ready);
  const main = page.getByRole('main');

  await share(page, site, [schedule, `${folder}/Passport copy.pdf`, program]);
  await app.signIn();
  await expect(app.heading).toHaveText('Files from another app');
  await expect(main.getByRole('checkbox', { name: 'Home insurance schedule.pdf' })).toBeChecked();
  await expect(main.getByRole('checkbox', { name: 'Passport copy.pdf' })).not.toBeChecked();
  await expect(main).toContainText('The same file is already in your household.');
  await expect(main.getByRole('listitem').filter({ hasText: 'setup.exe' })).toContainText(
    'does not take this kind of file',
  );
  await picture('Files that another app shares', { docs: 'shared' });
  await app.axe();

  await main.getByRole('button', { name: 'Add 1 file' }).click();
  await expect(page.getByText('Added 1 file to the Inbox')).toBeVisible();
  await expect(app.heading).toHaveText('Inbox');
  await expect(main).toContainText('Home insurance schedule.pdf');
  await picture('The shared file in the Inbox', { docs: 'inbox' });
  expect(filed(google, 'Home insurance schedule.pdf')).toMatchObject([
    { appProperties: { 'vf.src': 'share' } },
  ]);
  expect(filed(google, 'Passport copy.pdf')).toEqual([]);
  await expect.poll(() => heldBack(page)).toEqual([]);
});

test('files survive a session that has ended, and a sign-out leaves none behind', async ({
  app,
  google,
  me,
  page,
  seed,
  site,
}, info) => {
  await seed(me, HOUSEHOLD);
  const folder = writePapers(info.outputPath());
  await setWorkerClock(page, site);
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  await page.evaluate(() => navigator.serviceWorker.ready);
  const main = page.getByRole('main');

  // The page is new, so there is a household but no token.
  await share(page, site, [`${folder}/Home insurance schedule.pdf`]);
  await main.getByRole('button', { name: 'Add 1 file' }).click();
  await expect(app.heading).toHaveText('Inbox');
  await page.reload();
  const waiting = page.getByText('1 file from another app waits to be added.');
  await expect(waiting).toBeVisible();
  await app.axe();
  await page.getByRole('button', { name: 'Review' }).click();
  await expect(app.heading).toHaveText('Files from another app');
  await expect(waiting).toHaveCount(0);
  await app.google(page.getByRole('button', { name: 'Reconnect' }));
  await main.getByRole('button', { name: 'Add 1 file' }).click();
  await expect(page.getByText('Added 1 file to the Inbox')).toBeVisible();
  expect(filed(google, 'Home insurance schedule.pdf')).toHaveLength(1);

  await share(page, site, [`${folder}/Repairs/Roof quote.pdf`]);
  await expect(main.getByRole('checkbox', { name: 'Roof quote.pdf' })).toBeChecked();
  await app.google(page.getByRole('button', { name: 'Reconnect' }));
  expect(await heldBack(page)).toHaveLength(1);
  await app.signOut();
  expect(await heldBack(page)).toEqual([]);
  expect(filed(google, 'Roof quote.pdf')).toEqual([]);
});
