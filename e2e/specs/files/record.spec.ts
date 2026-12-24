import { writeFileSync } from 'node:fs';
import { drag, passport } from '../../fixtures/files/papers.ts';
import { expect, test } from '../../support/fixtures.ts';

const RIVERS = {
  name: 'Rivers household',
  pages: [{ type: 'family.person', title: 'Sam Rivers', id: 'sam' }],
};

test('a document that is missing is added from its record and deleted again @mobile', async ({
  app,
  google,
  me,
  page,
  seed,
}, info) => {
  const path = info.outputPath('Scan 12.pdf');
  writeFileSync(path, passport);
  await seed(me, RIVERS);
  await app.open('/p/sam');
  await app.signIn();
  const suggested = page.getByRole('region', { name: 'Suggested documents' });
  const files = page.getByRole('region', { name: 'Files', exact: true });
  await suggested.getByRole('link', { name: /Passport/ }).click();
  await expect(app.heading).toHaveText('Add files');
  await page.getByLabel('Choose files').setInputFiles(path);
  await expect(page.getByRole('main').getByRole('link', { name: 'Scan 12.pdf' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to the record' }).click();
  await expect(app.heading).toHaveText('Sam Rivers');
  await expect(files.getByRole('listitem').filter({ hasText: 'Scan 12.pdf' })).toContainText(
    'Passport',
  );
  await expect(suggested.getByText('Passport')).toBeHidden();
  await app.axe();

  await files.getByRole('link', { name: 'Scan 12.pdf' }).click();
  await expect(app.heading).toHaveText('Scan 12.pdf');
  await page.getByRole('button', { name: 'Actions for Scan 12.pdf' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(app.heading).toHaveText('Sam Rivers');
  await expect(files.getByRole('link', { name: 'Scan 12.pdf' })).toBeHidden();
  await expect(suggested.getByText('Passport')).toBeVisible();
  expect([...google.files.values()].find(({ name }) => name === 'Scan 12.pdf')?.trashed).toBe(true);
});

test('a file dropped on a record goes into it', async ({ app, google, me, page, seed }, info) => {
  const path = info.outputPath('School report.pdf');
  writeFileSync(path, passport);
  await seed(me, RIVERS);
  await app.open('/p/sam');
  await app.signIn();
  await expect(app.heading).toHaveText('Sam Rivers');
  const dragged = await drag(page, [path]);
  await expect(page.getByText('Drop to add to Sam Rivers')).toBeVisible();
  await dragged.drop();
  const files = page.getByRole('region', { name: 'Files', exact: true });
  await expect(files.getByRole('link', { name: 'School report.pdf' })).toBeVisible();
  const stored = [...google.files.values()].find(({ name }) => name === 'School report.pdf');
  expect(google.files.get(stored?.parents[0] ?? '')?.name).toBe('Sam Rivers');
});
