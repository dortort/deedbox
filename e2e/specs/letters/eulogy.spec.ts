import { anthropicAnswer, routeAi } from '../../support/aiHosts.ts';
import { AiSettings } from '../../support/aiSettings.ts';
import { expect, test } from '../../support/fixtures.ts';

const DRAFT = 'Thank you all for coming.\n\nRosa taught half of **Vigo** to read.';

const spec = {
  name: 'Rivers household',
  pages: [
    {
      type: 'resources.eulogy',
      title: 'Eulogy for Rosa',
      id: 'eulogy',
      fields: { about: 'Rosa Rivers', speaker: 'Sam' },
    },
    {
      type: 'family.person',
      title: 'Rosa Rivers',
      id: 'rosa',
      fields: { birthPlace: 'Vigo', jobTitle: 'Teacher', nationalId: '12345678Z' },
    },
  ],
};

test('drafts a eulogy with a provider, edits it and saves it as a PDF', async ({
  app,
  fake,
  google,
  me,
  page,
  seed,
}) => {
  await seed(me, spec);
  const requests = routeAi(fake, 'api.anthropic.com', ({ body }) =>
    anthropicAnswer(JSON.stringify(body).includes('Rosa') ? { text: DRAFT } : { ok: true }),
  );
  const settings = new AiSettings(page, app);
  await app.open('/settings');
  await app.signIn();
  await settings.turnOn('Anthropic', 'key-of-sam');
  await expect(settings.section.getByText('Anthropic works.')).toBeVisible();
  requests.length = 0;

  await app.goto('/letters/eulogy');
  await page.getByRole('button', { name: 'Help me write' }).click();
  const dialog = page.getByRole('dialog', { name: 'Write a eulogy' });
  await dialog.getByLabel('Tone').selectOption({ label: 'Light, with some humour' });
  await dialog.getByLabel('Length').selectOption({ label: 'Short, about 2 minutes' });
  await app.axe();
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByLabel('What were they like?').fill('Patient, and very funny');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByRole('checkbox', { name: 'Job title: Teacher' }).uncheck();
  await expect(dialog.getByText('the ticked facts are sent to Anthropic')).toBeVisible();
  expect(requests).toEqual([]);
  await dialog.getByRole('button', { name: 'Write a draft' }).click();

  const text = page.getByRole('textbox', { name: 'Text of the letter' });
  await expect(text).toHaveValue(DRAFT);
  expect(requests).toHaveLength(1);
  const sent = JSON.stringify(requests[0]?.body);
  expect(sent).toContain('Patient, and very funny');
  expect(sent).toContain('Vigo');
  expect(sent).not.toMatch(/Teacher|12345678Z/);

  await text.press('ControlOrMeta+End');
  await text.pressSequentially(' She taught me too.');
  await page.getByRole('button', { name: 'Save as PDF' }).click();
  await expect(page.getByText('“Eulogy for Rosa.pdf” is in the record.')).toBeVisible();
  await page.getByRole('status').getByRole('button', { name: 'Open' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Eulogy for Rosa/);
  await expect(page.locator('canvas').first()).toBeVisible();
  await expect(page.getByRole('main').getByText('She taught me too.')).toBeAttached();
  const letter = [...google.files.values()].find(({ name }) => name === 'Letter.md');
  expect(new TextDecoder().decode(letter?.content)).toBe(`${DRAFT} She taught me too.`);
});
