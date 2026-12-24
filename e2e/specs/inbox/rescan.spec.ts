import { samplePdf } from '@deedbox/app/src/preview/testing.ts';
import type { PageDoc } from '@deedbox/app/src/vault/formats.ts';
import { expect, test } from '../../support/fixtures.ts';

const schedule = (renewal: string) =>
  Buffer.from(
    samplePdf([
      {
        title: 'Aviva home insurance policy schedule',
        lines: ['Policy number: HX-20481', `Renewal date: ${renewal}`],
      },
    ]),
  );

test('replace a scan and keep what was edited', async ({ app, google, me, page, seed }) => {
  test.setTimeout(90_000);
  await seed(me, {
    name: 'Rivers household',
    pages: [
      {
        type: 'insurance.home',
        title: 'Home insurance',
        fields: { insurer: 'Aviva Direct', renewalDate: '2027-04-01' },
        files: [
          {
            name: 'Schedule.pdf',
            content: schedule('1 April 2027'),
            docType: 'insurance.policy',
          },
        ],
      },
    ],
  });
  const stored = () => {
    const files = [...google.files.values()];
    const doc = files.find(
      ({ name, parents }) =>
        name === 'page.json' && google.files.get(parents[0] ?? '')?.name === 'Home insurance',
    );
    return JSON.parse(Buffer.from(doc?.content ?? []).toString()) as PageDoc;
  };
  await app.open('/files');
  await app.signIn();
  await page.getByRole('button', { name: 'Actions for Schedule.pdf' }).click();
  await page.getByRole('menuitem', { name: 'Replace scan…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Replace the scan of Schedule.pdf?' });
  await dialog.getByLabel('Choose the new scan').setInputFiles({
    name: 'Better scan.pdf',
    mimeType: 'application/pdf',
    buffer: schedule('1 April 2028'),
  });
  await expect(dialog.getByText(/^Better scan\.pdf/)).toBeVisible();
  await app.axe();
  await dialog.getByRole('button', { name: 'Replace' }).click();

  await expect(app.heading).toHaveText('Read again: Schedule.pdf');
  await expect(page.getByRole('radio', { name: 'Keep 1 Apr 2027' })).toBeVisible({
    timeout: 30_000,
  });
  await app.axe();
  await page.getByRole('radio', { name: 'Use 1 Apr 2028' }).check();
  // The person's own name for the insurer stays.
  const insurer = page.getByRole('radio', { name: 'Keep Aviva Direct' });
  if (await insurer.isVisible()) await insurer.check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(app.heading).toHaveText('Home insurance');

  await expect.poll(() => stored().fields['renewalDate']?.v).toBe('2028-04-01');
  expect(stored().fields['insurer']?.v).toBe('Aviva Direct');
  const scan = [...google.files.values()].filter(({ mimeType }) => mimeType === 'application/pdf');
  expect(scan).toHaveLength(1);
  expect(scan[0]?.name).toBe('Schedule.pdf');
  expect(Buffer.from(scan[0]?.content ?? []).equals(schedule('1 April 2028'))).toBe(true);
});
