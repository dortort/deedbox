import { anthropicAnswer, routeAi } from '../../support/aiHosts.ts';
import type { AiRequest } from '../../support/aiHosts.ts';
import { AiSettings } from '../../support/aiSettings.ts';
import { expect, test } from '../../support/fixtures.ts';
import { calls, idOf, messagesOf, says } from './model.ts';

const LICENCE = 'DRIVING LICENCE\nRivers, Rosa\nValid until 14 May 2031';

function reply(request: AiRequest): object {
  const texts = messagesOf(request);
  // The Inbox asks as well, and what it gets here is no answer to that, so it keeps its own.
  const file = idOf('file', 'Licence\\.txt', texts);
  if (!file) return calls({ tool: 'search', argument: 'licence', page: 0 });
  return says('It is a driving licence. You can file it for Rosa.', { toFile: [file] });
}

test('a file added to a question goes from the answer through the Inbox to a record @mobile', async ({
  app,
  fake,
  me,
  page,
  seed,
}) => {
  test.slow();
  await seed(me, {
    name: 'Rivers household',
    pages: [{ id: 'rosa', type: 'family.person', title: 'Rosa Rivers' }],
  });
  routeAi(fake, 'api.anthropic.com', (r) =>
    anthropicAnswer(
      JSON.stringify(r.body).includes('tests the connection') ? { ok: true } : reply(r),
    ),
  );
  const main = page.getByRole('main');
  await app.open('/settings');
  await app.signIn();
  await new AiSettings(page, app).turnOn('Anthropic', 'key-of-sam');

  await app.goto('/ask');
  await page.getByLabel('Add a file').setInputFiles({
    name: 'Licence.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(LICENCE),
  });
  await page.getByLabel('Your question').fill('What is this? Please file it.');
  await main.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(main.getByText('Waiting in your Inbox')).toBeVisible();

  await main.getByRole('link', { name: 'Review and file Licence.txt' }).click();
  await expect(app.heading).toHaveText('Licence.txt');
  const record = page.getByRole('combobox', { name: 'Record' });
  await expect(record).toHaveValue('Rosa Rivers', { timeout: 30_000 });
  await main.getByRole('button', { name: 'File', exact: true }).click();
  await expect(page.getByText(/is in Rosa Rivers\.$/)).toBeVisible();

  // On a phone it covers the end of the list.
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await app.goto('/ask');
  await main.getByRole('link', { name: /What is this/ }).click();
  await main.getByRole('link', { name: /is filed/ }).click();
  await expect(app.heading).toHaveText(/^Driving licence, Rosa Rivers/);
  await expect(main.getByRole('link', { name: 'Rosa Rivers' }).first()).toBeVisible();
});
