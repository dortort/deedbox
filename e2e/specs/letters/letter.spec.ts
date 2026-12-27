import { expect, test } from '../../support/fixtures.ts';

const spec = {
  name: 'Rivers household',
  pages: [
    { type: 'resources.letter', title: 'To Lola, on her wedding day', id: 'lola' },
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
      fields: { birthDate: '1931-05-04', birthPlace: 'Vigo', nationalId: '12345678Z' },
    },
  ],
};

test('writes a letter and saves it as a PDF @mobile @docs', async ({
  app,
  google,
  me,
  page,
  picture,
  seed,
}) => {
  await seed(me, spec);
  await app.open('/p/lola');
  await app.signIn();
  await page.getByRole('link', { name: 'Start writing' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('To Lola, on her wedding day');

  const text = page.getByRole('textbox', { name: 'Text of the letter' });
  await text.fill('# Dear Lola\n\nToday is your day.');
  await text.press('Enter');
  await text.press('Enter');
  await page.getByRole('button', { name: 'Bold' }).click();
  await text.pressSequentially('With love');
  await expect(text).toHaveValue('# Dear Lola\n\nToday is your day.\n\n**With love**');
  await page.getByLabel('Meant for').fill('Lola Rivers');
  await picture('Writing a letter', { docs: 'write', of: page.getByRole('main') });
  await app.axe();

  await page.getByRole('tab', { name: 'Preview' }).click();
  await expect(page.getByRole('heading', { name: 'Dear Lola' })).toBeVisible();
  await expect(page.locator('strong')).toHaveText('With love');
  await expect(page.getByRole('main').getByText('Saved', { exact: true })).toBeVisible();
  await picture('The preview of the letter', { docs: 'preview', of: page.getByRole('main') });
  await app.axe();

  await page.getByRole('button', { name: 'Save as PDF' }).click();
  await expect(page.getByText('“To Lola, on her wedding day.pdf” is in the record.')).toBeVisible();
  await page.getByRole('status').getByRole('button', { name: 'Open' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^To Lola, on her wedding day/);
  await expect(page.locator('canvas').first()).toBeVisible();

  const files = [...google.files.values()];
  const letter = files.find(({ name }) => name === 'Letter.md');
  expect(new TextDecoder().decode(letter?.content)).toContain('**With love**');
  const pdf = files.find(({ name }) => name === 'To Lola, on her wedding day.pdf');
  expect(pdf?.parents).toEqual(letter?.parents);
  await app.goto('/p/lola');
  await expect(page.getByText('Lola Rivers', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the letter' })).toBeVisible();
});

test('makes an outline of a eulogy without a provider @mobile', async ({ app, me, page, seed }) => {
  await seed(me, spec);
  await app.open('/letters/eulogy');
  await app.signIn();
  await page.getByRole('button', { name: 'Help me write' }).click();
  const dialog = page.getByRole('dialog', { name: 'Write a eulogy' });
  await expect(dialog.getByLabel('Who is it about?')).toHaveValue('Rosa Rivers');
  await app.axe();
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByLabel('What were they like?').fill('Patient, and very funny');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await expect(dialog.getByRole('checkbox', { name: 'Place of birth: Vigo' })).toBeChecked();
  await expect(dialog.getByText('12345678Z')).toHaveCount(0);
  await app.axe();
  await dialog.getByRole('button', { name: 'Make an outline' }).click();
  await expect(page.getByRole('textbox', { name: 'Text of the letter' })).toHaveValue(
    /# Remembering Rosa Rivers[^]*Vigo[^]*Patient, and very funny/,
  );
});
