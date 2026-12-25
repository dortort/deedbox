import { samplePdf } from '@deedbox/app/src/preview/testing.ts';
import type { PageDoc } from '@deedbox/app/src/vault/formats.ts';
import { expect, test } from '../../support/fixtures.ts';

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

test('a document filed under the wrong person goes to the right one, with its details @mobile', async ({
  app,
  google,
  me,
  page,
  seed,
}) => {
  test.setTimeout(90_000);
  await seed(me, {
    name: 'Eriksson household',
    pages: [
      { id: 'anna', type: 'family.person', title: 'Anna Eriksson' },
      {
        id: 'maja',
        type: 'family.person',
        title: 'Maja Eriksson',
        fields: { relationship: 'Daughter' },
      },
    ],
    inbox: [{ name: 'Passport.pdf', content: passport }],
  });
  const stored = (title: string) => {
    const docs = [...google.files.values()].filter(({ name }) => name === 'page.json');
    const all = docs.map(({ content }) => JSON.parse(Buffer.from(content ?? []).toString()));
    return (all as PageDoc[]).find((doc) => doc.title.v === title);
  };
  const filled = (title: string) =>
    Object.entries(stored(title)?.fields ?? {}).flatMap(([key, { del }]) => (del ? [] : [key]));
  const record = page.getByRole('combobox', { name: 'Record', exact: true });
  const choose = async (name: string) => {
    await record.fill(name);
    await page.getByRole('option', { name: new RegExp(`^${name}`) }).click();
    await expect(record).toHaveValue(name);
  };
  const expires = page.getByLabel('Passport expires', { exact: true });

  await app.open('/inbox');
  await app.signIn();
  await page.getByRole('link', { name: 'Passport.pdf', exact: true }).click();
  await expect(expires).toHaveValue('2012-04-15', { timeout: 30_000 });
  await choose('Maja Eriksson');
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await expect(page.getByText('Your Inbox is empty')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => filled('Maja Eriksson')).toContain('passportNumber');
  expect(filled('Anna Eriksson')).toEqual([]);

  await app.goto('/files');
  await page.getByRole('button', { name: /^Actions for/ }).click();
  await page.getByRole('menuitem', { name: 'Read again' }).click();
  await expect(app.heading).toHaveText(/^Read again: /);
  await expect(record).toHaveValue('Maja Eriksson', { timeout: 30_000 });
  await choose('Anna Eriksson');
  await expect(expires).toHaveValue('2012-04-15');
  const forget = page.getByRole('checkbox', {
    name: 'Take the details that came from this document out of Maja Eriksson',
  });
  await expect(forget).toBeChecked();
  await app.axe();
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  await expect(app.heading).toHaveText('Anna Eriksson');
  const details = page.getByRole('region', { name: 'Details', exact: true });
  const document = page
    .getByRole('region', { name: 'Files', exact: true })
    .getByRole('link', { name: /\.pdf/ });
  await expect(details).toContainText('15 Apr 2012');
  await expect(document).toBeVisible();
  await expect.poll(() => filled('Anna Eriksson')).toContain('passportNumber');
  await expect.poll(() => filled('Maja Eriksson')).toEqual(['relationship']);

  await app.goto('/p/maja');
  await expect(app.heading).toHaveText('Maja Eriksson');
  await expect(details).toContainText('Daughter');
  await expect(details).not.toContainText('15 Apr 2012');
  await expect(document).toHaveCount(0);
});
