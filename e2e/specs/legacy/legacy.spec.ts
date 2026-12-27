import { readFile } from 'node:fs/promises';
import type { AccessDoc } from '@deedbox/app/src/vault/formats.ts';
import type { VaultSpec } from '@deedbox/app/test/seed.ts';
import { readPdf } from '@deedbox/app/test/pdf.ts';
import type { FakeGoogle } from '@deedbox/fake-google';
import { expect, test } from '../../support/fixtures.ts';

const YEAR = 366 * 86_400_000;

const household: VaultSpec = {
  name: 'Rivers household',
  pages: [
    {
      id: 'cleo',
      type: 'family.person',
      title: 'Cleo Rivers',
      fields: { relationship: 'Daughter', email: 'cleo@example.com' },
    },
    {
      type: 'insurance.home',
      title: 'Mill Lane home policy',
      fields: { insurer: 'Harbour Mutual', policyNumber: 'HM-7731902' },
      files: [{ name: 'Policy 2027.pdf', docType: 'insurance.policy' }],
    },
    { type: 'legal.will', title: 'Will of Sam Rivers', files: [{ name: 'Will.pdf' }] },
  ],
};

function designee(google: FakeGoogle) {
  const file = [...google.files.values()].find(({ name }) => name === 'access.json');
  const doc = JSON.parse(new TextDecoder().decode(file?.content)) as AccessDoc;
  return Object.values(doc.members).find(({ v }) => v?.role === 'legacy')?.v;
}

test('legacy access: name somebody, set it up, print the kit @mobile @docs', async ({
  advance,
  app,
  chapter,
  google,
  me,
  page,
  picture,
  record,
  seed,
}) => {
  test.setTimeout(record ? 240_000 : 120_000);
  const { id: vaultId } = await seed(me, household);
  const who = page.getByRole('region', { name: 'Who it is for' });
  const setup = page.getByRole('region', { name: 'Set it up with Google' });
  const kit = page.getByRole('region', { name: 'Print the kit' });

  await chapter('Open Legacy access in the menu', async () => {
    await app.open('/');
    await app.signIn();
    await expect(app.heading).toHaveText('Rivers household');
    await expect(page.getByRole('region', { name: 'Check your legacy access' })).toHaveCount(0);
    await app.goto('/legacy');
    await expect(app.heading).toHaveText('Legacy access');
    await app.axe();
  });

  await chapter('Name a daughter from her record', async () => {
    await page.getByRole('button', { name: 'Name somebody' }).click();
    const dialog = page.getByRole('dialog', { name: 'Name somebody' });
    await dialog.getByRole('combobox', { name: 'Their record' }).click();
    await dialog.getByRole('option', { name: /Cleo Rivers/ }).click();
    await expect(dialog.getByRole('textbox', { name: 'Email address' })).toHaveValue(
      'cleo@example.com',
    );
    await picture('Name somebody', { docs: 'name', of: dialog });
    await app.axe();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(who).toContainText('No access now');
  });

  await chapter('Tick the steps done with Google, and the time it waits', async () => {
    await expect(
      setup.getByRole('link', { name: 'Open Inactive Account Manager (opens in a new tab)' }),
    ).toHaveAttribute('href', 'https://myaccount.google.com/inactive');
    for (const box of await setup.getByRole('checkbox').all()) await box.check();
    await setup.getByRole('combobox', { name: 'How long does Google wait?' }).selectOption('6');
    await picture('The steps at Google', { docs: 'setup', of: setup });
    await setup.getByRole('button', { name: 'I have set this up' }).click();
    await expect(setup).toContainText('Google waits 6 months.');
    await app.axe();
  });

  const downloading = page.waitForEvent('download', { timeout: 60_000 });
  await chapter('Make the kit to print', async () => {
    await kit.getByRole('button', { name: 'Make the kit' }).click();
    await downloading;
    await expect(kit).toContainText('Last made on');
    await picture('The kit is made', { docs: 'kit', of: kit });
  });
  const saved = await downloading;
  expect(saved.suggestedFilename()).toBe('Legacy kit.pdf');
  const { pages, title } = await readPdf(new Blob([await readFile(await saved.path())]));
  const text = pages.map((one) => one.text.replaceAll(/\s+/g, ' '));
  expect(title).toBe('Legacy kit');
  expect(text).toHaveLength(2);
  expect(text[0]).toContain('For Sam Rivers: what to set up');
  expect(text[1]).toContain('For Cleo Rivers: how to get the documents');
  // The number of the step stands between them, because it is drawn at the end of its line.
  expect(text[1]).toMatch(/not been used for 6(1\.)? months/);
  const summary = [...google.files.values()].find(({ name }) => name === 'Family summary.pdf');
  expect(summary?.parents).toEqual([vaultId]);

  // Nobody was given access, and nobody was told.
  expect(google.outbox).toEqual([]);
  const shared = google.requests.filter(
    ({ method, url }) => method === 'POST' && url.includes('/permissions'),
  );
  expect(shared).toEqual([]);
  await expect.poll(() => designee(google)?.legacy?.kitPrintedAt).toBeTruthy();

  await chapter('A yearly reminder on her record', async () => {
    await app.goto('/p/cleo');
    // The history of the record names it as well.
    await expect(page.getByText('Yearly look at your arrangements', { exact: true })).toBeVisible();
  });

  await chapter('A year later Home asks to check it again', async () => {
    await advance(YEAR);
    await app.open('/');
    await app.signIn();
    const review = page.getByRole('region', { name: 'Check your legacy access' });
    await expect(review).toContainText('It is a year since you checked that Cleo Rivers');
    await picture('The yearly check on Home', { docs: 'yearly', of: review });
    await app.axe();
    await review.getByRole('link', { name: 'Check it now' }).click();
    await page.getByRole('button', { name: 'Everything is still right' }).click();
    await expect(page.getByText('Confirmed for another year.')).toBeVisible();
    await app.goto('/');
    await expect(review).toHaveCount(0);
  });
});
