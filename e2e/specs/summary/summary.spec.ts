import type { VaultSpec } from '@deedbox/app/test/seed.ts';
import { readPdf } from '@deedbox/app/test/pdf.ts';
import { expect, test } from '../../support/fixtures.ts';

const household: VaultSpec = {
  name: 'Rivers household',
  pages: [
    {
      type: 'family.person',
      title: 'Sam Rivers',
      fields: { relationship: 'Me', birthDate: '1980-05-04', passportNumber: '533380006' },
      files: [{ name: 'Passport.pdf', docType: 'family.passport' }],
    },
    {
      type: 'insurance.home',
      title: 'Home insurance',
      fields: { insurer: 'Harbour Mutual', policyNumber: 'HM-7731902' },
      files: [{ name: 'Policy 2027.pdf', docType: 'insurance.policy' }],
    },
    {
      id: 'car',
      type: 'property.vehicle',
      title: 'Volvo V60',
      fields: { registration: 'KX21 ABD' },
      notes: 'The second key is in the hall drawer.',
    },
    { type: 'passwords.code', title: 'House alarm', fields: { opens: 'Alarm', code: '4711' } },
    {
      type: 'contacts.person',
      title: 'Dr Lena Okafor',
      fields: { phone: '+44 20 7946 0018', email: 'lena@example.com' },
    },
  ],
  inbox: [{ name: 'Scan 14.pdf' }],
};

test('Family summary @report @mobile', async ({
  app,
  chapter,
  google,
  me,
  page,
  picture,
  seed,
}) => {
  test.setTimeout(120_000);
  await seed(me, household);
  await app.open('/');
  await app.signIn();
  const saved = page.getByRole('region', { name: 'Saved summary' });
  const summaries = () =>
    [...google.files.values()].filter(({ name }) => name === 'Family summary.pdf');
  const content = async () => readPdf(new Blob([Buffer.from(summaries()[0]?.content ?? [])]));

  await chapter('Open the Family summary', async () => {
    await app.goto('/summary');
    await expect(app.heading).toHaveText('Family summary');
    await expect(saved).toContainText('You have not saved a summary yet');
    await app.axe();
  });

  await chapter('Leave out the sensitive details', async () => {
    const box = page.getByRole('checkbox', { name: 'Include sensitive details' });
    await expect(box).toBeChecked();
    await box.uncheck();
    await picture('Without the sensitive details', { docs: 'options', of: page.getByRole('main') });
  });

  await chapter('Save the summary to the vault', async () => {
    await page.getByRole('button', { name: 'Save to the vault' }).click();
    await expect(page.getByText('The summary is saved.')).toBeVisible({ timeout: 60_000 });
    await expect(saved).toContainText('Up to date');
    await app.axe();
  });
  const id = summaries()[0]?.id;
  const { pages, title } = await content();
  const text = pages.map((one) => one.text).join('\n');
  expect(title).toBe('Family summary');
  for (const { title: name } of household.pages ?? []) expect(text).toContain(name);
  expect(text).toContain('Scan 14.pdf');
  expect(text).not.toMatch(/533380006|4711|HM-7731902/);

  await chapter('Read it in Deedbox', async () => {
    await saved.getByRole('link', { name: 'Open the summary' }).click();
    await expect(app.heading).toHaveText('Family summary.pdf');
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 20_000 });
    await picture('The summary in Deedbox', { docs: 'pdf', of: page.getByRole('main') });
  });

  await chapter('See that it is out of date after a change', async () => {
    await app.goto('/p/car');
    const notes = page.getByRole('textbox', { name: 'Notes' });
    await notes.fill('The second key is with Dr Okafor.');
    await notes.blur();
    await app.goto('/summary');
    await expect(saved).toContainText('Out of date');
    await picture('Out of date', { docs: 'out-of-date', of: saved });
  });

  await chapter('Save it again, this time with everything', async () => {
    await page.getByRole('button', { name: 'Save to the vault' }).click();
    await expect(saved).toContainText('Up to date', { timeout: 60_000 });
  });
  expect(summaries().map((file) => file.id)).toEqual([id]);
  const whole = (await content()).pages.map((one) => one.text).join('\n');
  expect(whole).toContain('The second key is with Dr Okafor.');
  expect(whole).toMatch(/533380006 +\(sensitive\)/);
});

test('download the summary', async ({ app, me, page, seed }) => {
  test.setTimeout(90_000);
  await seed(me, household);
  await app.open('/summary');
  await app.signIn();
  const downloading = page.waitForEvent('download', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Download' }).click();
  expect((await downloading).suggestedFilename()).toBe('Family summary.pdf');
});
