import type { PageDoc } from '@deedbox/app/src/vault/formats.ts';
import { scannedLetter } from '../../fixtures/scans/scans.ts';
import { expect, test } from '../../support/fixtures.ts';

test('File a scanned document from the Inbox @report @mobile', async ({
  app,
  chapter,
  google,
  me,
  page,
  picture,
  seed,
}) => {
  test.setTimeout(120_000);
  await seed(me, {
    name: 'Rivers household',
    pages: [
      { type: 'family.person', title: 'Sam Rivers' },
      {
        type: 'property.vehicle',
        title: 'Volvo V60',
        fields: { registration: 'KX21 ABD' },
      },
      { type: 'insurance.home', title: 'Home insurance' },
    ],
  });
  await app.open('/add');
  await app.signIn();

  await chapter('Add the scan of a car policy', async () => {
    await page.getByLabel('Choose files').setInputFiles({
      name: 'Scan 14.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(scannedLetter()),
    });
    await expect(page.getByText('Added 1 file to the Inbox')).toBeVisible({ timeout: 20_000 });
  });

  await chapter('Deedbox reads it on this device and suggests a place', async () => {
    await app.goto('/inbox');
    await expect(app.heading).toHaveText('Inbox');
    await expect(page.getByRole('listitem').filter({ hasText: 'Scan 14.pdf' })).toContainText(
      'Policy document for a new record, “Vehicle insurance”',
      { timeout: 60_000 },
    );
    await picture('A suggestion for the scan', { docs: 'suggestion' });
    await app.axe();
  });

  await chapter('Compare the suggestion with the document', async () => {
    await page.getByRole('link', { name: 'Review: Scan 14.pdf' }).click();
    await expect(app.heading).toHaveText('Scan 14.pdf');
    await expect(page.getByRole('combobox', { name: 'Document type' })).toHaveValue(
      'Policy document',
    );
    await expect(page.getByRole('combobox', { name: 'Kind of record' })).toHaveValue(
      'Vehicle insurance',
    );
    await expect(page.getByLabel('Renewal date', { exact: true })).toHaveValue('2028-03-11');
    await page.getByRole('button', { name: 'Page 1 for Renewal date' }).click();
    await expect(page.locator('[data-preview] canvas')).toBeVisible();
    await picture('The suggestion beside the document', { docs: 'review' });
    await app.axe();
  });

  await chapter('Correct what is not right, and add what is missing', async () => {
    await page.getByLabel('Name of the document').fill('Car policy 2027');
    await page.getByLabel('Name of the new record').fill('Car insurance');
    // The day after the cover ends.
    await page.getByLabel('Renewal date', { exact: true }).fill('2028-03-12');
    await expect(
      page.getByRole('checkbox', { name: 'Policy renewal on 12 Mar 2028' }),
    ).toBeChecked();
    await picture('The reminder follows the date');
    for (const [label, value] of [
      ['Insurer', 'Harbour Mutual'],
      ['Policy number', 'HM-7731902'],
    ] as const) {
      await page.getByRole('combobox', { name: 'Add another detail' }).fill(label);
      await page.getByRole('option', { name: label, exact: true }).click();
      await page.getByRole('textbox', { name: label }).fill(value);
    }
    await expect(page.getByRole('checkbox', { name: 'Connect to Sam Rivers' })).toBeChecked();
    await picture('Corrected and ready to file', { docs: 'corrected' });
  });

  await chapter('File it', async () => {
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await expect(page.getByText('Car policy 2027.pdf is in Car insurance.')).toBeVisible({
      timeout: 20_000,
    });
    await expect(app.heading).toHaveText('Inbox');
    await expect(page.getByText('Your Inbox is empty')).toBeVisible();
  });

  await chapter('See the new record with its document and its connection', async () => {
    await page.getByRole('button', { name: 'Open', exact: true }).last().click();
    await expect(app.heading).toHaveText('Car insurance');
    const main = page.getByRole('main');
    await expect(main).toContainText('Harbour Mutual');
    await expect(main.getByRole('link', { name: /Sam Rivers/ })).toBeVisible();
    await expect(main).toContainText('Policy Document');
  });

  const files = [...google.files.values()];
  const pdf = files.find(({ name }) => name === 'Car policy 2027.pdf');
  const folder = google.files.get(pdf?.parents[0] ?? '');
  expect(folder?.name).toBe('Policy Document');
  const stored = files.find(
    ({ name, parents }) => name === 'page.json' && parents[0] === folder?.parents[0],
  );
  const record = JSON.parse(Buffer.from(stored?.content ?? []).toString()) as PageDoc;
  expect(record.reminders['auto:renewal']?.v).toMatchObject({
    title: 'Policy renewal',
    due: '2028-03-12',
  });
});
