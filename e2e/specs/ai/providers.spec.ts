import type { Page } from '@playwright/test';
import { anthropicAnswer, anthropicError, openAiAnswer, routeAi } from '../../support/aiHosts.ts';
import type { AiRequest } from '../../support/aiHosts.ts';
import { expect, test } from '../../support/fixtures.ts';
import { AiSettings } from '../../support/aiSettings.ts';
import { readStorage } from '../../support/storage.ts';

const KEY = 'sk-ant-e2e-secret';

/** Whether the policy of the page lets a request out at all. */
const canReach = (page: Page, url: string) =>
  page.evaluate(
    (address) =>
      fetch(address, { method: 'POST', body: '{}' }).then(
        () => true,
        () => false,
      ),
    url,
  );

test('says where the text goes before a service is turned on, and can be cancelled @mobile', async ({
  allowErrors,
  app,
  me,
  page,
  seed,
}) => {
  // The browser prints each request that the policy stops.
  allowErrors(/violates the document's Content Security Policy/, /api\.anthropic\.com/);
  await seed(me, { name: 'Rivers household' });
  const settings = new AiSettings(page, app);
  await app.open('/settings');
  await app.signIn();
  await expect(settings.button('Set up Anthropic')).toBeVisible();
  await app.axe();
  expect(await canReach(page, 'https://api.anthropic.com/v1/messages')).toBe(false);

  await settings.button('Set up Anthropic').click();
  const dialog = page.getByRole('dialog', { name: 'Turn on Anthropic' });
  await expect(dialog).toContainText('goes from your browser to api.anthropic.com');
  await app.axe();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(settings.button('Set up Anthropic')).toBeFocused();
  await settings.button('Set up Anthropic').click();
  await expect(dialog).toBeVisible();
});

test('sets a key, tries it out and turns the service off again @mobile', async ({
  allowErrors,
  app,
  fake,
  me,
  page,
  seed,
}) => {
  // The browser prints each request that the policy stops, and each answer that is an error.
  allowErrors(/violates the document's Content Security Policy/, /api\.anthropic\.com/);
  const answer = (r: AiRequest) =>
    r.headers['x-api-key'] === KEY
      ? anthropicAnswer({ ok: true })
      : anthropicError(401, 'authentication_error', 'invalid x-api-key');
  const requests = routeAi(fake, 'api.anthropic.com', answer);
  await seed(me, { name: 'Rivers household' });
  const settings = new AiSettings(page, app);
  await app.open('/settings');
  await app.signIn();
  await settings.turnOn('Anthropic', 'sk-ant-wrong');
  await expect(settings.section.getByRole('alert')).toContainText('did not accept the request');
  await expect(settings.section.getByRole('alert')).toBeInViewport();
  await app.axe();

  await settings.button('Change key or model').click();
  const change = page.getByRole('dialog', { name: 'Change Anthropic' });
  await change.getByLabel('API key').fill(KEY);
  await change.getByRole('button', { name: 'Save' }).click();
  await expect(settings.section.getByText('Anthropic works.')).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toMatchObject({
    method: 'POST',
    path: '/v1/messages',
    headers: { 'anthropic-dangerous-direct-browser-access': 'true' },
    body: { model: 'claude-sonnet-5-6', output_config: { format: { type: 'json_schema' } } },
  });
  for (const host of ['api.openai.com/v1', 'openrouter.ai/api', 'huggingface.co/x']) {
    expect(await canReach(page, `https://${host}`), host).toBe(false);
  }
  const kept = await readStorage(page);
  expect(kept['localStorage/deedbox.ai']).toBe('anthropic');
  expect(JSON.stringify(kept)).not.toContain('sk-ant');

  await settings.andReload(() => settings.button('Turn off on this device').click());
  await expect(settings.button('Turn on Anthropic on this device')).toBeVisible();
  expect(await canReach(page, 'https://api.anthropic.com/v1/messages')).toBe(false);

  await settings.button('Delete key').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete key' }).click();
  await expect(settings.button('Set up Anthropic')).toBeVisible();
  expect(requests).toHaveLength(2);
});

test('says when an organization may not be used from a browser', async ({
  allowErrors,
  app,
  fake,
  me,
  page,
  seed,
}) => {
  allowErrors(/status of 401 .*api\.anthropic\.com/);
  routeAi(fake, 'api.anthropic.com', () =>
    anthropicError(
      401,
      'authentication_error',
      'CORS requests are not allowed for this Organization because of its settings.',
    ),
  );
  await seed(me, { name: 'Rivers household' });
  const settings = new AiSettings(page, app);
  await app.open('/settings');
  await app.signIn();
  await settings.turnOn('Anthropic', KEY);
  await expect(settings.section.getByRole('alert')).toContainText(
    'does not accept requests from a browser for your organization',
  );
});

test('stays off on another device of the same person until it is turned on there', async ({
  app,
  fake,
  me,
  page,
  person,
  seed,
}) => {
  const requests = routeAi(fake, 'api.openai.com', () => openAiAnswer({ ok: true }));
  await seed(me, { name: 'Rivers household' });
  const settings = new AiSettings(page, app);
  await app.open('/settings');
  await app.signIn();
  await settings.turnOn('OpenAI', KEY);
  await expect(settings.section.getByText('OpenAI works.')).toBeVisible();
  expect(requests).toHaveLength(1);

  const phone = await person(me.user.email);
  const there = new AiSettings(phone.page, phone.app);
  await phone.app.open('/settings');
  await phone.app.signIn();
  const turnOnHere = there.button('Turn on OpenAI on this device');
  await expect(turnOnHere).toBeVisible();
  await expect(there.section).toContainText('off on this device');
  await phone.app.axe();
  expect(requests).toHaveLength(1);

  await there.andReload(() => turnOnHere.click());
  await expect(there.section.getByText('OpenAI works.')).toBeVisible();
  expect(requests[1]?.headers['authorization']).toBe(`Bearer ${KEY}`);
});

test('offers the service that a build names, which needs no key @selfhosted', async ({
  app,
  fake,
  me,
  page,
  seed,
}) => {
  const requests = routeAi(fake, 'ai.selfhosted.example', () => openAiAnswer({ ok: true }));
  await seed(me, { name: 'Rivers household' });
  const settings = new AiSettings(page, app);
  await app.open('/settings');
  await app.signIn();
  await settings.button('Set up ai.selfhosted.example').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Model').fill('our-model');
  await settings.andReload(() => dialog.getByRole('button', { name: 'Turn on' }).click());
  await expect(settings.section.getByText('ai.selfhosted.example works.')).toBeVisible();
  expect(requests).toMatchObject([{ path: '/v1/chat/completions', body: { model: 'our-model' } }]);
  expect(requests[0]?.headers).not.toHaveProperty('authorization');
});
