import { expect, test } from '../../support/fixtures.ts';

const NUMBER = '99 1234 5678';
const bill = (month: string, amount: string) =>
  [
    'Octopus Energy',
    'Your electricity bill',
    `Bill date: 12 ${month} 2027`,
    `Account number: ${NUMBER}`,
    `Amount due: ${amount} GBP`,
  ].join('\n');

test('bills from the Inbox find their service account @mobile @docs', async ({
  app,
  chapter,
  google,
  me,
  page,
  picture,
  record,
  seed,
}) => {
  test.setTimeout(record ? 180_000 : 90_000);
  await seed(me, {
    name: 'Rivers household',
    pages: [{ type: 'family.person', title: 'Sam Rivers' }],
    inbox: [
      { name: 'May bill.txt', content: bill('May', '48.20') },
      { name: 'June bill.txt', content: bill('June', '51.75') },
    ],
  });
  await app.open('/inbox');
  await app.signIn();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const choice = page.getByRole('combobox', { name: /^Bill or statement for/ });
  const part = page.getByRole('region', { name: 'Service account', exact: true });
  const review = async (name: string) => {
    await expect(page.getByRole('listitem').filter({ hasText: name })).toContainText('Octopus', {
      timeout: 30_000,
    });
    await page.getByRole('link', { name: `Review: ${name}` }).click();
    await expect(app.heading).toHaveText(name);
  };

  await chapter('The first bill proposes a new account', async () => {
    await review('May bill.txt');
    await expect(page.getByLabel('Name of the new record')).toHaveValue('Octopus Energy');
    await expect(choice.locator('option:checked')).toHaveText('New account');
    await expect(page.getByRole('button', { name: 'Change Account number' })).toBeVisible();
    await app.axe();
    await page.getByLabel('Name of the document').fill('May bill');
    await page.getByRole('textbox', { name: /^Account name/ }).fill('Mill Lane');
    await picture('A new account from the bill', { docs: 'new-account', of: part });
    await button('File').click();
    await expect(page.getByText('May bill.txt is in Octopus Energy.')).toBeVisible();
  });

  await chapter('The next bill finds the account by its number', async () => {
    await review('June bill.txt');
    await expect(choice.locator('option:checked')).toHaveText('Mill Lane');
    await expect(page.getByText('The account has this already: Account number.')).toBeVisible();
    await picture('The account that the bill belongs to', { docs: 'found', of: part });
    await app.axe();
    await page.getByLabel('Name of the document').fill('June bill');
    await button('File').click();
    await expect(page.getByText('June bill.txt is in Octopus Energy.')).toBeVisible();
  });

  await chapter('Both bills are in the account on the record of the company', async () => {
    await page.getByRole('button', { name: 'Open', exact: true }).last().click();
    await expect(app.heading).toHaveText('Octopus Energy');
    const accounts = page.getByRole('region', { name: 'Service accounts' });
    await expect(accounts.getByRole('heading', { level: 3 })).toHaveText(['Mill Lane']);
    await expect(accounts.getByRole('link', { name: 'May bill.txt' })).toBeVisible();
    await expect(accounts.getByRole('link', { name: 'June bill.txt' })).toBeVisible();
    await expect(page.getByText(NUMBER)).toBeHidden();
    await accounts.getByRole('button', { name: 'Show Account number' }).click();
    await expect(page.getByText(NUMBER)).toBeVisible();
    await picture('The account with its bills', { docs: 'accounts', of: accounts });
    await app.axe();
  });

  const files = [...google.files.values()];
  const [folder, ...others] = files.filter(({ name }) => name === 'Mill Lane');
  expect(others).toEqual([]);
  for (const name of ['May bill.txt', 'June bill.txt']) {
    expect(files.find((file) => file.name === name)?.parents).toEqual([folder?.id]);
  }

  // By what it is for, which its name does not say.
  await app.open('/files');
  await page.getByLabel('Search names, summaries and details').fill('electricity');
  for (const name of ['May bill.txt', 'June bill.txt']) {
    await expect(page.getByRole('link', { name })).toBeVisible();
  }
});
