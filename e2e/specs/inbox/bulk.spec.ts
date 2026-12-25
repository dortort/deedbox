import { expect, test } from '../../support/fixtures.ts';

const policy = (n: number) =>
  [
    'Aviva',
    'Home insurance policy schedule',
    `Policy number: HX-2048${n}`,
    'Period of cover: 1 April 2027 to 31 March 2028',
    `Schedule ${n}`,
  ].join('\n');

test('accept and delete in bulk, and file by hand what nobody recognizes @mobile', async ({
  app,
  google,
  me,
  page,
  seed,
}) => {
  test.setTimeout(90_000);
  await seed(me, {
    name: 'Rivers household',
    pages: [
      { type: 'family.person', title: 'Sam Rivers' },
      {
        type: 'insurance.home',
        title: 'Aviva home cover',
        fields: { insurer: 'Aviva', policyNumber: 'HX-20481' },
        files: [{ name: 'Old schedule.txt', content: policy(9) }],
      },
    ],
    inbox: [
      { name: 'Home policy.txt', content: policy(1) },
      { name: 'Same as before.txt', content: policy(9) },
      { name: 'Leaflet 1.txt', content: 'Pizza. Two for one on Tuesdays.' },
      { name: 'Leaflet 2.txt', content: 'Garden sale. Everything must go.' },
      { name: 'Note.txt', content: 'zzz' },
    ],
  });
  await app.open();
  await app.signIn();
  const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });

  await expect(page.getByRole('tab', { name: /^Inbox/ })).toHaveAttribute('aria-selected', 'true');
  await expect(row('Same as before.txt')).toContainText('Already filed in Aviva home cover');
  await expect(row('Note.txt')).toContainText('No suggestion', { timeout: 30_000 });
  await app.goto('/inbox');
  await app.axe();

  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
  await page.getByRole('checkbox', { name: 'Select all' }).check();
  await expect(page.getByText('5 selected')).toBeVisible();
  for (const name of ['Leaflet 1.txt', 'Leaflet 2.txt', 'Note.txt']) {
    await page.getByRole('checkbox', { name: `Select ${name}` }).uncheck();
  }
  await button('File 1 as suggested').click();
  await expect(page.getByText(/^Policy document.*\.txt is in Aviva home cover\.$/)).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(4);

  for (const name of ['Leaflet 1.txt', 'Leaflet 2.txt', 'Same as before.txt']) {
    await page.getByRole('checkbox', { name: `Select ${name}` }).check();
  }
  await page.locator('main').getByRole('button', { name: 'Delete', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete 3 documents?' });
  await expect(dialog).toBeVisible();
  await app.axe();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('3 documents deleted.')).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await button('Undo').click();
  await expect(page.getByRole('listitem')).toHaveCount(4);

  await page.getByRole('link', { name: 'Note.txt', exact: true }).click();
  await expect(app.heading).toHaveText('Note.txt');
  await expect(page.getByText(/^Deedbox does not recognize this document/)).toBeVisible();
  await app.axe();
  await button('File').click();
  await expect(page.getByText('Choose where this document belongs.')).toBeVisible();
  await page.getByLabel('Name of the document').fill('Boiler code');
  await page.getByRole('combobox', { name: 'Record' }).fill('sam');
  await page.getByRole('option', { name: 'Sam Rivers' }).click();
  await button('File').click();
  await expect(page.getByText('Boiler code.txt is in Sam Rivers.')).toBeVisible();

  const nameOf = (id: string) => google.files.get(id)?.name;
  const note = [...google.files.values()].find(({ name }) => name === 'Boiler code.txt');
  expect(nameOf(note?.parents[0] ?? '')).toBe('Sam Rivers');
  const filed = [...google.files.values()].find(({ name }) => name.startsWith('Policy document'));
  expect(nameOf(filed?.parents[0] ?? '')).toBe('Policy Document');
});
