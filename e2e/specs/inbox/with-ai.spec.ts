import { samplePdf } from '@deedbox/app/src/preview/testing.ts';
import { anthropicAnswer, routeAi } from '../../support/aiHosts.ts';
import { AiSettings } from '../../support/aiSettings.ts';
import { expect, test } from '../../support/fixtures.ts';

const reading = {
  documentTypeId: 'insurance.policy',
  typeId: 'insurance.vehicle',
  title: 'Car policy of Sam',
  summary: 'Comprehensive cover for a year.',
  keywords: ['car'],
  fields: [
    { key: 'insurer', value: 'Harbour Mutual', page: 1, quote: 'Harbour Mutual' },
    { key: 'policyNumber', value: 'HM-7731902', page: 2, quote: 'Policy number HM-7731902' },
  ],
  reminders: [],
};

test('a service fills in the details and names the pages they are on', async ({
  app,
  fake,
  me,
  page,
  seed,
}) => {
  test.slow();
  await seed(me, {
    name: 'Rivers household',
    inbox: [
      {
        name: 'Schedule.pdf',
        content: samplePdf([
          { title: 'Car insurance', lines: ['Harbour Mutual', 'Policy schedule'] },
          { title: 'Your policy', lines: ['Policy number HM-7731902'] },
        ]),
      },
    ],
  });
  const requests = routeAi(fake, 'api.anthropic.com', ({ body }) =>
    anthropicAnswer(JSON.stringify(body).includes('tests the connection') ? { ok: true } : reading),
  );
  await app.open('/settings');
  await app.signIn();
  await new AiSettings(page, app).turnOn('Anthropic', 'key-of-sam');

  await app.goto('/inbox');
  await page.getByRole('link', { name: 'Schedule.pdf', exact: true }).click();
  await page.getByRole('button', { name: 'Read again' }).click();
  await expect(page.getByLabel('Name of the document')).toHaveValue('Car policy of Sam');
  await expect(page.getByLabel('Summary')).toHaveValue('Comprehensive cover for a year.');
  await expect(page.getByRole('textbox', { name: 'Insurer' })).toHaveValue('Harbour Mutual');
  expect(JSON.stringify(requests)).toContain('Policy number HM-7731902');

  await page.getByRole('button', { name: 'Page 2 for Policy number' }).click();
  await expect(page.getByRole('combobox', { name: 'Page' })).toHaveValue('2');
  await app.axe();

  await page.getByLabel('Name of the new record').fill('Car insurance');
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(app.heading).toHaveText('Car insurance');
  await expect(page.getByRole('main')).toContainText('Harbour Mutual');
});
