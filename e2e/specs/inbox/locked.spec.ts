import { samplePdf } from '@deedbox/app/src/preview/testing.ts';
import { expect, test } from '../../support/fixtures.ts';
import { lockAll } from '../../support/lockedFields.ts';

const PASSPHRASE = 'heron under the harbour roof';
const NUMBER = 'L898902C3';

const passport = samplePdf([
  {
    title: 'PASSPORT',
    lines: [
      'Republic of Utopia',
      'Passport No. L898902C3',
      'Surname ERIKSSON',
      'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
      'L898902C36UTO7408122F1204159ZE184226B<<<<<10',
    ],
  },
]);

test('a sensitive detail that is found is unlocked in the review, and filed locked @mobile', async ({
  app,
  google,
  load,
  me,
  page,
  seed,
}) => {
  test.setTimeout(120_000);
  const ref = await seed(me, {
    name: 'Rivers household',
    pages: [{ type: 'family.person', title: 'Anna Eriksson' }],
    inbox: [{ name: 'Passport.pdf', content: passport }],
  });
  await lockAll({ google, load, page }, me.user, ref, PASSPHRASE);
  await app.open('/inbox');
  await app.signIn();
  await page.getByRole('link', { name: 'Passport.pdf', exact: true }).click();
  const details = page.getByRole('region', { name: 'Details', exact: true });
  const banner = details.getByRole('status').filter({ hasText: 'Passport number: ' });
  const file = page.getByRole('button', { name: 'File', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Unlock sensitive details' });
  const unlock = async () => {
    await dialog.getByLabel('Passphrase').fill(PASSPHRASE);
    await dialog.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };

  await expect(banner).toContainText('Passport number: left out', { timeout: 30_000 });
  await app.axe();
  await banner.getByRole('button', { name: 'Unlock' }).click();
  await unlock();
  await banner.getByRole('button', { name: 'Read again' }).click();
  const show = details.getByRole('button', { name: 'Show Passport number' });
  await expect(show).toBeVisible({ timeout: 30_000 });
  await expect(banner).toHaveCount(0);

  // After a reload the key is gone, and what was found is there, but locked.
  await page.reload();
  await app.signIn();
  await expect(banner).toContainText('Passport number: found in the document, but locked');
  await banner.getByRole('button', { name: 'Unlock' }).click();
  await unlock();
  await show.click();
  await expect(details.getByText(NUMBER)).toBeVisible();
  await file.click();
  await expect(page.getByText('Your Inbox is empty')).toBeVisible({ timeout: 20_000 });

  const documents = [...google.files.values()].filter(
    ({ mimeType }) => mimeType === 'application/json',
  );
  const texts = documents.map(({ content }) => new TextDecoder().decode(content));
  expect(texts.some((text) => text.includes('passportNumber'))).toBe(true);
  expect(texts.filter((text) => text.includes(NUMBER))).toEqual([]);
});
