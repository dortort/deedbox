import type { FakeGoogle } from '@deedbox/fake-google';
import { photo, service } from '../../fixtures/gmail/gmail.ts';
import { AppPage } from '../../support/app.ts';
import { expect, expectAccessible, test } from './browser.ts';

const EMAIL = 'https://mail.google.com/mail/u/0/#inbox/FMfcgz';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const household = { name: 'Rivers household', pages: [] };

/** The files that came from the extension, by name. */
const captured = (google: FakeGoogle) =>
  [...google.files.values()]
    .filter(({ appProperties }) => appProperties?.['vf.src'] === 'extension')
    .toSorted((a, b) => a.name.localeCompare(b.name));
const same = (content: Uint8Array | undefined, expected: Uint8Array) =>
  content !== undefined && Buffer.from(content).equals(expected);

test('a screenshot and the attachments of an email reach the Inbox @extension @docs', async ({
  app,
  chapter,
  context,
  film,
  google,
  mail: _mail,
  me,
  picture,
  popup,
  record: filming,
  seed,
  stopFilming,
}) => {
  // A long way through several tabs.
  test.setTimeout(filming ? 240_000 : 90_000);
  await seed(me, household);
  const email = await context.newPage();
  let extension = me.page;
  let tab = me.page;

  await chapter('Deedbox in a tab waits for what the extension collects', async () => {
    await app.open('/extension');
    await app.signIn();
    await expect(me.page.getByRole('main')).toContainText('Nothing is waiting');
    await app.axe();
    await email.goto(EMAIL);
    extension = await popup(email);
    await film(extension, 'popup');
    // The film of a popup gets its first frame when the popup next paints.
    if (filming) await extension.getByRole('button', { name: 'Screenshot this tab' }).hover();
  });
  const said = extension.getByRole('status');
  const waiting = extension.getByRole('listitem');

  await chapter(
    'Take a screenshot of the tab, and the attachments of the email',
    async () => {
      await extension.getByRole('button', { name: 'Screenshot this tab' }).click();
      await expect(said).toContainText('1 item added');
      await extension.getByRole('button', { name: 'Attachments from this email' }).click();
      await expect(said).toContainText('2 items added');
      await expect(waiting).toHaveCount(3);
      await expect(waiting.nth(1)).toContainText('Boiler service: 2027.pdf');
      await picture('Three items wait in the extension', {
        docs: 'popup',
        of: extension.locator('body > *').first(),
      });
      // It would make the film flicker between the themes, and the usual run checks it.
      if (!filming) await expectAccessible(extension);
    },
    extension,
  );

  await chapter(
    'Nothing is taken twice, and what is not wanted can go',
    async () => {
      await extension.getByRole('button', { name: 'Attachments from this email' }).click();
      await expect(said).toContainText('in the list already');
      await extension.getByRole('button', { name: 'Screenshot this tab' }).click();
      await expect(waiting).toHaveCount(4);
      await waiting.last().getByRole('button').click();
      await expect(waiting).toHaveCount(3);
      await expect(extension.getByRole('heading', { name: 'Waiting for Deedbox' })).toBeFocused();
    },
    extension,
  );

  await chapter(
    'Send them to Deedbox',
    async () => {
      const opening = context.waitForEvent('page');
      await stopFilming(extension);
      await extension.getByRole('button', { name: 'Send 3 items to Deedbox' }).click();
      tab = await opening;
      await film(tab, 'tab');
    },
    extension,
  );

  const deedbox = new AppPage(tab, me.user, '', Boolean(filming));
  const main = tab.getByRole('main');
  await chapter(
    'Sign in, and Deedbox adds them to Google Drive',
    async () => {
      await expect(main).toContainText('Until then everything stays in the extension');
      await deedbox.signIn();
      await expect(main).toContainText('3 of 3 added', { timeout: 20_000 });
      await picture('The items added to the household', { docs: 'added', of: main });
      await deedbox.axe();
    },
    tab,
  );
  await chapter(
    'They wait in the Inbox to be filed',
    async () => {
      await main.getByRole('link', { name: 'Go to the Inbox' }).click();
      await expect(deedbox.heading).toHaveText('Inbox');
      for (const name of [/^Boiler service 2027/, /^New valve/, /^Your boiler service/]) {
        await expect(main.getByRole('link', { name }).first()).toBeVisible();
      }
      await picture('What the extension sent, in the Inbox', { docs: 'inbox', of: main });
    },
    tab,
  );

  const [record, valve, shot, ...others] = captured(google);
  expect(others).toEqual([]);
  expect(same(record?.content, Buffer.from(service))).toBe(true);
  expect(same(valve?.content, photo)).toBe(true);
  expect(same(shot?.content?.slice(0, 4), PNG)).toBe(true);
  for (const file of captured(google)) {
    expect(file.appProperties).toMatchObject({ 'vf.status': 'inbox', 'vf.src': 'extension' });
  }
  await expect
    .poll(async () => {
      const again = await popup(email);
      const count = await again.getByText('Nothing is waiting').count();
      await again.close();
      return count;
    })
    .toBe(1);
});

test('a tab that is closed during the upload loses nothing @extension', async ({
  allowErrors,
  app,
  context,
  google,
  mail: _mail,
  me,
  page,
  popup,
  seed,
}) => {
  test.setTimeout(90_000);
  allowErrors(/net::ERR_/);
  await seed(me, household);
  const email = await context.newPage();
  await email.goto(EMAIL);
  const extension = await popup(email);
  await extension.getByRole('button', { name: 'Attachments from this email' }).click();
  await expect(extension.getByRole('listitem')).toHaveCount(2);
  await extension.close();

  google.delay((r) => r.method === 'PUT', 4000);
  await app.open('/extension');
  await app.signIn();
  await expect(page.getByRole('main')).toContainText('Uploading to Google Drive');
  await page.close({ runBeforeUnload: false });

  const tab = await context.newPage();
  const deedbox = new AppPage(tab, me.user, 'https://deedbox.dortort.dev');
  await deedbox.open('/extension');
  await deedbox.signIn();
  const main = tab.getByRole('main');
  await expect(main).toContainText('2 of 2 added', { timeout: 30_000 });
  await expect
    .poll(() => captured(google).map(({ name }) => name))
    .toEqual(['Boiler service 2027.pdf', 'New valve.jpg']);
  await main.getByRole('button', { name: 'Look again' }).click();
  await expect(main.getByRole('listitem')).toHaveCount(2);
});

test('says what to do when an email cannot be read @extension', async ({
  allowErrors,
  context,
  mail,
  popup,
  page,
  site,
}) => {
  // Chromium reports the address that Gmail's own page may not read.
  allowErrors(/mail-attachment\.googleusercontent\.com/);
  await page.goto(`${site.origin}/docs/`);
  const elsewhere = await popup(page);
  await elsewhere.getByRole('button', { name: 'Attachments from this email' }).click();
  await expect(elsewhere.getByRole('status')).toContainText('Open an email in Gmail first');
  await elsewhere.close();

  const email = await context.newPage();
  await email.goto(EMAIL);
  mail.redirect = true;
  const extension = await popup(email);
  const take = extension.getByRole('button', { name: 'Attachments from this email' });
  const said = extension.getByRole('status');
  await take.click();
  await expect(said).toContainText('Deedbox needs your permission');
  await expect(extension.getByRole('listitem')).toHaveCount(1);
  await expect(said.getByRole('button', { name: 'Allow and try again' })).toBeVisible();
  await expectAccessible(extension);
  // No test can answer the question that Chrome asks here.
  await extension.evaluate('chrome.permissions.request = async () => false');
  await said.getByRole('button', { name: 'Allow and try again' }).press('Enter');
  await expect(said).toContainText('Not allowed.');
  await expect(take).toBeFocused();

  mail.redirect = false;
  mail.signedOut = true;
  await take.click();
  await expect(said).toContainText('Could not fetch New valve.jpg');

  await email.evaluate(() => document.querySelectorAll('.aQH').forEach((e) => e.remove()));
  await take.click();
  await expect(said).toContainText('choose Upload files');
});

test.describe('once the second address of Gmail is allowed', () => {
  test.use({ isAllowed: true });

  test('fetches what the page of Gmail may not read @extension', async ({
    allowErrors,
    context,
    mail,
    me: _me,
    popup,
  }) => {
    allowErrors(/mail-attachment\.googleusercontent\.com/);
    mail.redirect = true;
    const email = await context.newPage();
    await email.goto(EMAIL);
    const extension = await popup(email);
    await extension.getByRole('button', { name: 'Attachments from this email' }).click();
    await expect(extension.getByRole('status')).toContainText('2 items added');
    await expect(extension.getByRole('listitem')).toContainText(['912 bytes', '9 MB']);
  });
});

test('answers no page but Deedbox @extension', async ({ context, mail: _mail, me: _me }) => {
  const email = await context.newPage();
  await email.goto(EMAIL);
  const canAsk = await email.evaluate(
    () => (globalThis as { chrome?: { runtime?: unknown } }).chrome?.runtime !== undefined,
  );
  expect(canAsk).toBe(false);
});
