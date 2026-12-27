import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { readPdf } from '@deedbox/app/test/pdf.ts';
import type { VaultSpec } from '@deedbox/app/test/seed.ts';
import { unpack } from '@deedbox/app/test/zip.ts';
import type { FakeGoogle } from '@deedbox/fake-google';
import { expect, test } from '../../support/fixtures.ts';

const household: VaultSpec = {
  name: 'Rivers household',
  pages: [
    {
      type: 'family.person',
      title: 'Sam Rivers',
      fields: { relationship: 'Me', birthDate: '1980-05-04', passportNumber: '533380006' },
      files: [
        { name: 'Passport.pdf', docType: 'family.passport' },
        { name: 'Birth certificate.pdf', docType: 'family.birth-certificate' },
      ],
    },
    {
      type: 'insurance.home',
      title: 'Home insurance',
      fields: { insurer: 'Harbour Mutual', policyNumber: 'HM-7731902' },
      files: [
        { name: 'Policy 2027.pdf', docType: 'insurance.policy' },
        { name: 'Policy 2027.pdf', docType: 'insurance.policy', content: 'The second page' },
      ],
    },
    {
      type: 'property.vehicle',
      title: 'Volvo V60',
      fields: { registration: 'KX21 ABD' },
      files: [{ name: 'Registration.jpg' }],
    },
    {
      type: 'passwords.code',
      title: 'House alarm',
      fields: { opens: 'Alarm', code: '4711' },
      files: [{ name: 'Alarm manual.pdf' }],
    },
    {
      type: 'contacts.person',
      title: 'Dr Lena Okafor',
      fields: { phone: '+44 20 7946 0018', email: 'lena@example.com' },
    },
  ],
  inbox: [{ name: 'Scan 14.pdf' }],
};

const documents = [
  'Family/Sam Rivers/Birth certificate.pdf',
  'Family/Sam Rivers/Passport.pdf',
  'Inbox/Scan 14.pdf',
  'Insurance/Home insurance/Policy 2027 (2).pdf',
  'Insurance/Home insurance/Policy 2027.pdf',
  'Passwords/House alarm/Alarm manual.pdf',
  'Property/Volvo V60/Registration.jpg',
];

/** The window of the system to choose a file cannot be reached from a test. */
const withoutPicker = (page: Page) =>
  page.addInitScript(() => Reflect.deleteProperty(window, 'showSaveFilePicker'));

const contentsOf = (google: FakeGoogle, name: string) =>
  [...google.files.values()]
    .filter((file) => file.name === name)
    .map(({ content }) => Buffer.from(content ?? []).toString('hex'))
    .toSorted();

test('Export everything @report @mobile', async ({
  app,
  chapter,
  google,
  me,
  page,
  picture,
  seed,
}) => {
  test.setTimeout(120_000);
  await withoutPicker(page);
  await seed(me, household);
  await app.open('/');
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  const section = page.getByRole('region', { name: 'Export' });
  const start = section.getByRole('button', { name: 'Export as ZIP' });

  await chapter('Find the export in the settings', async () => {
    await app.goto('/settings');
    await section.scrollIntoViewIfNeeded();
    await expect(section).toContainText('7 documents');
    await picture('The export in the settings', { docs: 'settings', of: section });
    await app.axe();
  });

  const downloading = page.waitForEvent('download', { timeout: 60_000 });
  await chapter('Export the household as a ZIP', async () => {
    google.delay((r) => r.url.includes('alt=media'), 600);
    await start.click();
    await expect(section.getByText(/^Documents: \d of 7/)).toBeVisible({ timeout: 60_000 });
    await picture('The documents on their way', { docs: 'progress', of: section });
    await expect(section).toContainText('The export is done.', { timeout: 60_000 });
    await app.axe();
  });
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('Rivers household 2027-03-01.zip');
  const files = await unpack(await readFile(await download.path()));

  await chapter('See it in the activity of the household', async () => {
    await app.goto('/activity');
    await expect(page.getByText('downloaded a copy of the household')).toBeVisible();
    await picture('The export in the activity', { docs: 'activity', of: page.getByRole('main') });
  });

  const more = ['Contacts.vcf', 'Family summary.pdf', 'Records.json'];
  expect([...files.keys()].toSorted()).toEqual([...documents, ...more].toSorted());
  for (const path of documents) {
    const original = path.split('/').at(-1)?.replace(' (2)', '') ?? '';
    expect(contentsOf(google, original)).toContain(files.get(path)?.toString('hex'));
  }
  const summary = await readPdf(new Blob([Buffer.from(files.get(more[1] ?? '') ?? [])]));
  expect(summary.pages.map(({ text }) => text).join('\n')).toContain('Home insurance');
  expect(files.get('Records.json')?.toString()).toContain('HM-7731902');
  expect(files.get('Contacts.vcf')?.toString()).toContain('FN:Dr Lena Okafor');
});

test('write the ZIP to a chosen file, from the command and with the keyboard', async ({
  app,
  me,
  page,
  seed,
}) => {
  test.setTimeout(90_000);
  // A file in the browser's own storage stands in for one that the person chooses.
  await page.addInitScript(() => {
    Object.assign(window, {
      async showSaveFilePicker() {
        const folder = await navigator.storage.getDirectory();
        return folder.getFileHandle('Chosen.zip', { create: true });
      },
    });
  });
  await seed(me, household);
  await app.open('/');
  await app.signIn();
  // The shortcut works once the household is open.
  await expect(app.heading).toHaveText('Rivers household');
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox')).toBeFocused();
  await page.keyboard.type('export the household');
  const command = page.getByRole('option', { name: 'Export the household as a ZIP file' });
  await expect(command).toBeVisible();
  // The commands come last.
  await page.keyboard.press('ArrowUp');
  await expect(command).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  const start = page.getByRole('button', { name: 'Export as ZIP' });
  await expect(start).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Space');
  await expect(page.getByLabel('Include sensitive details')).not.toBeChecked();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByText('It is saved as Chosen.zip.')).toBeVisible({ timeout: 60_000 });
  const bytes = await page.evaluate(async () => {
    const folder = await navigator.storage.getDirectory();
    const file = await (await folder.getFileHandle('Chosen.zip')).getFile();
    return [...new Uint8Array(await file.arrayBuffer())];
  });
  const files = await unpack(Uint8Array.from(bytes));
  expect(files.has('Passwords/House alarm/Alarm manual.pdf')).toBe(false);
  expect(files.get('Not included.txt')?.toString()).toContain('Alarm manual.pdf');
  expect(files.get('Records.json')?.toString()).not.toMatch(/533380006|4711|HM-7731902/);
});

test('cancel an export, then list what cannot be downloaded @mobile', async ({
  allowErrors,
  app,
  google,
  me,
  page,
  seed,
}) => {
  test.setTimeout(120_000);
  await withoutPicker(page);
  await seed(me, household);
  await app.open('/settings');
  await app.signIn();
  // Deedbox may have kept a copy of the more important ones by then.
  const manual = [...google.files.values()].find(({ name }) => name === 'Alarm manual.pdf');
  const isManual = (r: Request) =>
    r.url.includes(`/files/${manual?.id}`) && r.url.includes('alt=media');
  const section = page.getByRole('region', { name: 'Export' });
  const start = section.getByRole('button', { name: 'Export as ZIP' });
  google.delay((r) => r.url.includes('alt=media'), 1500);
  await start.click();
  await expect(section.getByText(/^Documents: \d of 7/)).toBeVisible({ timeout: 60_000 });
  await section.getByRole('button', { name: 'Cancel' }).click();
  await expect(section.getByRole('progressbar')).toBeHidden();
  await expect(start).toBeFocused();

  allowErrors(/status of 403/, /cannotDownloadAbusiveFile/);
  const refusal = { error: { errors: [{ reason: 'cannotDownloadAbusiveFile' }] } };
  google.fail(isManual, Response.json(refusal, { status: 403 }));
  const downloading = page.waitForEvent('download', { timeout: 90_000 });
  await start.click();
  const files = await unpack(await readFile(await (await downloading).path()));
  await expect(section.getByRole('list', { name: 'Not in the ZIP' })).toContainText(
    'Passwords/House alarm/Alarm manual.pdf',
  );
  await app.axe();
  expect(files.has('Passwords/House alarm/Alarm manual.pdf')).toBe(false);
  expect(files.has('Family/Sam Rivers/Birth certificate.pdf')).toBe(true);
  expect(files.get('Not included.txt')?.toString()).toContain(
    'Passwords/House alarm/Alarm manual.pdf',
  );
});
