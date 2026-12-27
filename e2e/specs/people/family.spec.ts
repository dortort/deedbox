import { writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { passport } from '../../fixtures/files/papers.ts';
import { expect, test } from '../../support/fixtures.ts';

const HOUSEHOLD = {
  name: 'Rivers household',
  pages: [
    { id: 'sam', type: 'family.person', title: 'Sam Rivers' },
    { id: 'lola', type: 'contacts.person', title: 'Lola García', notes: 'Met at school' },
    {
      id: 'house',
      type: 'insurance.home',
      title: 'House insurance',
      fields: { insurer: 'Harbour Mutual' },
    },
    {
      id: 'harbour',
      type: 'contacts.company',
      title: 'Harbour Mutual Ltd',
      files: [{ name: 'March bill.pdf' }, { name: 'Terms.pdf' }],
    },
  ],
};

async function act(page: Page, name: string): Promise<void> {
  await page
    .getByRole('main')
    .getByRole('button', { name: /more|actions/i })
    .first()
    .click();
  await page.getByRole('menuitem', { name }).click();
}

test.beforeEach(async ({ app, me, seed }) => {
  await seed(me, HOUSEHOLD);
  await app.open('/p/lola');
  await app.signIn();
});

test('a new person is offered folders for documents @mobile', async ({ app, page }) => {
  await app.goto('/c/family');
  await page.getByRole('button', { name: 'New record' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Family member' }).click();
  await dialog.getByLabel('Name').fill('Noor Rivers');
  await dialog.getByRole('button', { name: 'Create record' }).click();
  await expect(app.heading).toHaveText('Noor Rivers');
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByRole('region', { name: 'Folders for documents' })).toBeHidden();
});

test('a contact joins the family, gets folders and marries @mobile @docs', async ({
  app,
  google,
  page,
  picture,
}) => {
  await expect(app.heading).toHaveText('Lola García');
  await act(page, 'Move to Family');
  await expect(page.getByText(/^Lola García is now a family member/)).toBeVisible();
  await picture('Folders for a new family member', {
    docs: 'folders',
    of: page.getByRole('region', { name: 'Folders for documents' }),
  });
  await page.getByRole('button', { name: 'Add folders' }).click();
  await expect(page.getByRole('button', { name: 'Add folders' })).toBeHidden();
  const names = () => [...google.files.values()].map(({ name }) => name);
  expect(names()).toEqual(expect.arrayContaining(['Identity', 'Health', 'Life records']));

  await act(page, 'Add marriage or partnership');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Partner' }).fill('Sam');
  await page.keyboard.press('Enter');
  await dialog.getByRole('combobox', { name: /^Kind/ }).selectOption('Marriage');
  await picture('A marriage between two family members', { docs: 'marriage', of: dialog });
  await dialog.getByRole('button', { name: 'Create record' }).click();
  await expect(app.heading).toHaveText('Lola García and Sam Rivers');
  const connections = page.getByRole('region', { name: 'Connections' });
  await expect(connections.getByRole('link')).toHaveText(['Lola García', 'Sam Rivers']);
  await picture('The marriage connected to both partners', {
    docs: 'connections',
    of: connections,
  });
  await app.axe();
});

test('records are connected from either side and stay when that ends @mobile', async ({
  app,
  page,
}) => {
  await app.goto('/p/house');
  const connections = page.getByRole('region', { name: 'Connections' });
  await expect(connections.getByRole('heading', { name: 'Suggested' })).toBeVisible();
  await app.axe();
  await connections.getByRole('button', { name: 'Connect Harbour Mutual Ltd' }).click();
  await connections.getByRole('link', { name: 'Harbour Mutual Ltd' }).click();
  await expect(app.heading).toHaveText('Harbour Mutual Ltd');
  await expect(connections.getByRole('link', { name: 'House insurance' })).toBeVisible();

  await connections.getByRole('button', { name: 'Add connection' }).click();
  await page.getByRole('combobox', { name: 'Record' }).fill('Sam');
  await page.keyboard.press('Enter');
  await page.getByRole('textbox', { name: /^What connects them/ }).fill('Account holder');
  await app.axe();
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await connections.getByRole('link', { name: 'Sam Rivers' }).click();
  await expect(app.heading).toHaveText('Sam Rivers');
  await connections
    .getByRole('button', { name: 'Remove the connection to Harbour Mutual Ltd' })
    .click();
  await expect(page.getByText(/Both records are still there/)).toBeVisible();
  await app.goto('/p/harbour');
  await expect(connections.getByRole('link')).toHaveText(['House insurance']);
});

test('a service account keeps its number covered and its bills together @mobile', async ({
  app,
  google,
  page,
}, info) => {
  await app.goto('/p/harbour');
  const accounts = page.getByRole('region', { name: 'Service accounts' });
  await accounts.getByRole('button', { name: 'Add account' }).click();
  await page.getByRole('textbox', { name: 'Account name' }).fill('House policy');
  await page.getByRole('textbox', { name: /^Account number/ }).fill('HM 4471 90');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(accounts.getByRole('heading', { name: 'House policy' })).toBeVisible();
  await expect(page.getByText('HM 4471 90')).toBeHidden();
  await accounts.getByRole('button', { name: 'Show Account number' }).click();
  await expect(page.getByText('HM 4471 90')).toBeVisible();

  await accounts.getByRole('button', { name: 'Move files here, to House policy' }).click();
  await page.getByRole('checkbox', { name: 'March bill.pdf' }).check();
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(accounts.getByRole('link', { name: 'March bill.pdf' })).toBeVisible();
  await app.axe();

  const april = info.outputPath('April bill.pdf');
  writeFileSync(april, passport);
  await accounts.getByRole('button', { name: 'Add bill to House policy' }).click();
  await expect(app.heading).toHaveText('Add files');
  await expect(page.getByText('go to Harbour Mutual Ltd, in House policy.')).toBeVisible();
  await page.getByLabel('Choose files').setInputFiles(april);
  await expect(page.getByRole('main').getByRole('link', { name: 'April bill.pdf' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to the record' }).click();
  await expect(accounts.getByRole('link', { name: 'April bill.pdf' })).toBeVisible();

  const files = [...google.files.values()];
  const folder = files.find(({ name }) => name === 'House policy');
  for (const bill of ['March bill.pdf', 'April bill.pdf']) {
    expect(files.find(({ name }) => name === bill)?.parents).toEqual([folder?.id]);
  }
});
