import { expect, test } from '../../support/fixtures.ts';

const HOST = 'api.anthropic.com';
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
  load,
  me,
  page,
  seed,
}) => {
  await seed(me, spec);
  const { openApp } = await load<typeof import('@deedbox/app/test/device.ts')>('/test/device.ts');
  const { testClock } =
    await load<typeof import('@deedbox/app/src/core/testing.ts')>('/src/core/testing.ts');
  const clock = testClock(await page.evaluate(() => Date.now()));
  const elsewhere = await openApp(google, me.user, { clock });
  await elsewhere.private.doc('ai.json', { cache: false }).edit((e) => {
    e.set(['provider'], 'anthropic');
    e.set(['model'], 'any-model');
    e.set(['key'], 'key-of-sam');
  });
  await page.addInitScript(() => localStorage.setItem('deedbox.ai', 'anthropic'));

  const asked: string[] = [];
  fake.route(HOST, async (request) => {
    const headers = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Content-Type': 'application/json',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    expect(request.headers.get('x-api-key')).toBe('key-of-sam');
    asked.push(await request.text());
    return new Response(
      JSON.stringify({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'any-model',
        content: [{ type: 'text', text: JSON.stringify({ text: DRAFT }) }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
      { headers },
    );
  });

  await app.open('/letters/eulogy');
  await app.signIn();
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
  expect(asked).toEqual([]);
  await dialog.getByRole('button', { name: 'Write a draft' }).click();

  const text = page.getByRole('textbox', { name: 'Text of the letter' });
  await expect(text).toHaveValue(DRAFT);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain('Patient, and very funny');
  expect(asked[0]).toContain('Vigo');
  expect(asked[0]).not.toMatch(/Teacher|12345678Z/);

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
