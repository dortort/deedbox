import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import type { VaultSpec } from '@deedbox/app/test/seed.ts';
import { expect, test } from '../../support/fixtures.ts';

const HOUR = 3_600_000;
const household: VaultSpec = {
  name: 'Rivers household',
  pages: [
    {
      id: 'will',
      type: 'legal.will',
      title: 'Last will of Sam Rivers',
      files: [
        { name: 'Will 2026.pdf', content: 'I leave my house to Pat.', docType: 'legal.will' },
        { name: 'Letter to the executor.pdf' },
      ],
    },
    { type: 'passwords.code', title: 'House alarm', files: [{ name: 'Alarm code 4711.pdf' }] },
  ],
};

/** Opens the dialog from the menu of a file, as it is in the list of all files. */
async function share(page: Page, name: string) {
  await page.getByRole('button', { name: `Actions for ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Share link' }).click();
  return page.getByRole('dialog', { name: 'Share link' });
}

const file = (name: string, buffer: Buffer) => ({
  name,
  mimeType: 'application/octet-stream',
  buffer,
});

test('Send and revoke a passphrase link @report @mobile', async ({
  advance,
  allowErrors,
  app,
  chapter,
  google,
  me,
  page,
  person,
  picture,
  seed,
}, info) => {
  test.setTimeout(150_000);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await seed(me, household);
  await app.open('/p/will');
  await app.signIn();
  await expect(app.heading).toHaveText('Last will of Sam Rivers');
  const ready = page.getByRole('dialog', { name: 'Your link is ready' });
  const main = page.getByRole('main');

  await chapter('Choose Share link in the menu of a document', async () => {
    const dialog = await share(page, 'Will 2026.pdf');
    await expect(dialog).toContainText('Will 2026.pdf');
    await app.axe();
  });

  await chapter('Make a link for one day that needs a passphrase', async () => {
    await page.getByRole('radio', { name: /Anyone with the link/ }).check();
    await page.getByLabel('How long').selectOption('1 day');
    await page.getByRole('checkbox', { name: 'Lock with a passphrase' }).check();
    await picture('Who, how long and a passphrase', { docs: 'make', of: page.getByRole('dialog') });
    await page.getByRole('button', { name: 'Make link' }).click();
    await expect(ready).toBeVisible({ timeout: 30_000 });
    await picture('The link and its passphrase', { docs: 'ready', of: ready });
    await app.axe();
  });
  const url = (await ready.getByText(/^https:\/\/drive/).textContent()) ?? '';
  const passphrase = (await ready.getByText(/^(\w{4}-){4}\w{4}$/).textContent()) ?? '';
  expect(
    [...google.files.values()].some(({ content }) => Buffer.from(content).includes(passphrase)),
  ).toBe(false);

  await chapter('Copy the link and the passphrase', async () => {
    await ready.getByRole('button', { name: 'Copy link' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
    await ready.getByRole('button', { name: 'Copy passphrase' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(passphrase);
    await ready.getByRole('button', { name: 'Done' }).click();
    await expect(ready).toHaveCount(0);
  });

  // The solicitor has no Google Account.
  const lena = await person('lena@example.com');
  const locked = info.outputPath('locked.dbx');
  await chapter(
    'The solicitor downloads the locked file without an account',
    async () => {
      await lena.page.goto(url);
      const downloading = lena.page.waitForEvent('download');
      await picture('What the solicitor sees in Google Drive', { page: lena.page });
      await lena.page.getByRole('link', { name: 'Download' }).click();
      const download = await downloading;
      expect(download.suggestedFilename()).toMatch(/^Deedbox share [\w-]+\.dbx$/);
      await download.saveAs(locked);
      expect((await readFile(locked)).includes('Will 2026')).toBe(false);
    },
    lena.page,
  );

  await chapter(
    'The solicitor unlocks it with the passphrase',
    async () => {
      await lena.page.goto(new URL('/unlock/', page.url()).href);
      await lena.page.getByLabel('Locked file').setInputFiles(locked);
      await lena.page.getByLabel('Passphrase').fill(passphrase.toLowerCase().replaceAll('-', ' '));
      const downloading = lena.page.waitForEvent('download');
      await lena.page.getByRole('button', { name: 'Unlock and save' }).click();
      const download = await downloading;
      expect(download.suggestedFilename()).toBe('Will 2026.pdf');
      expect(await readFile(await download.path(), 'utf8')).toBe('I leave my house to Pat.');
      await expect(lena.page.getByText('“Will 2026.pdf” is unlocked.')).toBeVisible();
      await picture('What the solicitor sees after unlocking', {
        docs: 'unlock',
        of: lena.page.getByRole('main'),
      });
    },
    lena.page,
  );

  await chapter('See the link in Share links', async () => {
    await app.goto('/links');
    await expect(app.heading).toHaveText('Share links');
    await expect(main.getByRole('listitem')).toContainText('Will 2026.pdf');
    await expect(main.getByText('Active', { exact: true })).toBeVisible();
    await app.axe();
  });

  await chapter('A day later the link is overdue', async () => {
    await advance(25 * HOUR);
    await expect(main.getByText('Overdue', { exact: true })).toBeVisible({ timeout: 40_000 });
    await picture('An overdue link', { docs: 'overdue', of: main.getByRole('listitem') });
    await app.axe();
  });

  await chapter('End the link', async () => {
    const reconnect = page.getByRole('button', { name: 'Reconnect' });
    if (await reconnect.isVisible()) await app.google(reconnect);
    await main.getByRole('button', { name: 'End now: Will 2026.pdf' }).click();
    await page
      .getByRole('dialog', { name: 'End this link?' })
      .getByRole('button', { name: 'End now' })
      .click();
    await expect(main.getByText('No active links')).toBeVisible();
    await app.axe();
  });

  await chapter(
    'The link is dead',
    async () => {
      allowErrors(/status of 404 .*https:\/\/drive\.google\.com\//);
      const answer = await lena.page.goto(url);
      expect(answer?.status()).toBe(404);
      await picture('What the solicitor sees now', { page: lena.page });
    },
    lena.page,
  );
});

test('a link for one person, made with the keyboard, ends by itself', async ({
  advance,
  allowErrors,
  app,
  google,
  me,
  page,
  person,
  seed,
}) => {
  test.setTimeout(90_000);
  // Google refuses the date on a free account.
  allowErrors(
    /status of 40[34] .*https:\/\/drive\.google\.com\//,
    /status of 403 .*\/permissions\?/,
  );
  await seed(me, household);
  await app.open('/files');
  await app.signIn();
  const actions = page.getByRole('button', { name: 'Actions for Letter to the executor.pdf' });
  await actions.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Share link' }).focus();
  await page.keyboard.press('Enter');
  const email = page.getByLabel('Their email address');
  await page.getByRole('radio', { name: /One person/ }).focus();
  await page.keyboard.press('Tab');
  await expect(email).toBeFocused();

  // Ending a link would change nothing for them.
  await page.keyboard.type('Sam@Example.com');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('can open this document already');

  await email.fill('');
  await email.focus();
  await page.keyboard.type('pat@example.com');
  await page.getByLabel('How long').selectOption('1 hour');
  await page.getByRole('button', { name: 'Make link' }).focus();
  await page.keyboard.press('Enter');
  const ready = page.getByRole('dialog', { name: 'Your link is ready' });
  await expect(ready).toContainText('pat@example.com can open the document until');
  await expect(ready.locator(':focus')).toHaveCount(1);
  const url = (await ready.getByText(/^https:\/\/drive/).textContent()) ?? '';
  expect(google.outbox).toMatchObject([
    { to: 'pat@example.com', message: expect.stringContaining('I am sharing a document') },
  ]);
  await page.keyboard.press('Escape');
  await expect(ready).toHaveCount(0);
  await expect(actions).toBeFocused();

  const pat = await person('pat@example.com');
  expect((await pat.page.goto(url))?.status()).toBe(403);
  await pat.page.getByRole('link', { name: 'Sign in' }).click();
  await pat.page.getByRole('button', { name: 'pat@example.com' }).click();
  await expect(pat.page.getByRole('link', { name: 'Download' })).toBeVisible();

  // Nobody ends it by hand. Opening Deedbox after its time is enough.
  await page.goto('about:blank');
  await advance(2 * HOUR);
  await app.open('/links');
  const reconnect = page.getByRole('main').getByRole('button', { name: 'Reconnect' });
  await expect(reconnect.or(page.getByText('No active links'))).toBeVisible();
  if (await reconnect.isVisible()) await app.signIn();
  await expect(page.getByText('No active links')).toBeVisible({ timeout: 20_000 });
  expect((await pat.page.goto(url))?.status()).toBe(404);
});

test('the unlock page says what is wrong, without a connection @mobile', async ({
  app,
  context,
  load,
  page,
  site,
}) => {
  const { sealDbx } = await load<typeof import('@deedbox/app/src/core/dbx.ts')>('/src/core/dbx.ts');
  const passphrase = 'K7QM-2XVD-9RTB-4HNC-W3ZE';
  const bytes = new TextEncoder().encode('Everything about the boiler.');
  const document = { name: 'Boiler: 2027.html', type: 'text/html', bytes };
  const locked = Buffer.from(await sealDbx(document, passphrase));

  await page.goto(`${site.origin}/unlock/`);
  await context.setOffline(true);
  const input = page.getByLabel('Locked file');
  const typed = page.getByLabel('Passphrase');
  const unlock = page.getByRole('button', { name: 'Unlock and save' });
  await app.axe();

  await unlock.click();
  await expect(page.getByText('Choose the locked file.')).toBeVisible();
  await expect(input).toBeFocused();
  await input.setInputFiles(file('Boiler.pdf', Buffer.from('%PDF-1.7')));
  await expect(page.getByText(/not a document that Deedbox has locked/)).toBeVisible();
  await input.setInputFiles(file('Deedbox share.dbx', locked.subarray(0, 40)));
  await expect(page.getByText(/damaged or incomplete/)).toBeVisible();
  await app.axe();

  await input.setInputFiles(file('Deedbox share.dbx', locked));
  await expect(page.getByText(/damaged or incomplete/)).toHaveCount(0);
  await typed.fill('K7QM-2XVD-9RTB-4HNC-W3ZZ');
  await unlock.click();
  await expect(page.getByText(/passphrase does not fit/)).toBeVisible();
  await expect(typed).toBeFocused();
  await app.axe();

  await typed.fill(passphrase);
  const downloading = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('Boiler  2027.html');
  expect(await readFile(await download.path())).toEqual(Buffer.from(bytes));
  await expect(page.getByText(/is unlocked/)).toBeVisible();
  await app.axe();
});
