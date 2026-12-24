import { expect, test } from '../../support/fixtures.ts';

test('runs the checks, waits for the calendar mail across a reload, and cleans up @mobile', async ({
  allowErrors,
  app,
  context,
  google,
  me,
  page,
  seed,
}) => {
  // Two checks ask for what Google is expected to refuse.
  allowErrors(/status of 40[03] .*\/revisions\//);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await seed(me, { name: 'Rivers household' });
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  await app.goto('/settings');
  await page.getByRole('link', { name: 'Platform checks' }).click();
  await expect(app.heading).toHaveText('Platform checks');

  const row = (name: string) => page.getByRole('region', { name });
  const files = () => [...google.files.values()].filter(({ name }) => name === 'Deedbox checks');
  await page.getByRole('button', { name: 'Run all automatic checks' }).click();
  await expect(row('Undo “Keep forever”').getByText('Does not work')).toBeVisible();
  for (const name of [
    'Shared drives',
    'Google’s clock',
    'Uploads in parts',
    'Earlier versions of a file',
  ]) {
    await expect(row(name).getByText('Works', { exact: true })).toBeVisible();
  }
  expect(files()).toHaveLength(1);

  const mail = row('Reminder emails from Google Calendar');
  await mail.getByRole('button', { name: 'Run' }).click();
  await expect(mail).toContainText('It cannot see your other calendars.');
  await app.google(mail.getByRole('button', { name: 'Allow and run' }));
  await expect(mail.getByText('Waiting for you')).toBeVisible();
  await app.axe();
  expect(google.calendars(me.user)).toHaveLength(1);

  await page.reload();
  await expect(mail.getByText('Waiting for you')).toBeVisible();
  await app.google(page.getByRole('button', { name: 'Reconnect' }));
  const timed = mail.getByRole('group', { name: /in six minutes arrive/ });
  await timed.getByRole('button', { name: 'Yes' }).click();
  await expect(timed).toHaveCount(0);
  expect(google.calendars(me.user)).toHaveLength(1);
  const day = mail.getByRole('group', { name: /all-day event arrive/ });
  await day.getByRole('button', { name: 'Yes' }).click();
  await day.getByRole('combobox', { name: 'At what hour did it arrive?' }).selectOption('07:00');
  await day.getByRole('button', { name: 'Save answer' }).click();
  await expect(mail.getByText('Works', { exact: true })).toBeVisible();
  await expect.poll(() => google.calendars(me.user)).toEqual([]);

  await page.getByRole('button', { name: 'Clean up everything' }).click();
  await expect(page.getByRole('button', { name: /^Clean up/ })).toHaveCount(0);
  expect(files()).toEqual([]);

  await page.getByRole('button', { name: 'Copy report' }).click();
  await expect(page.getByText('Report copied')).toBeVisible();
  const report = await page.evaluate(() => navigator.clipboard.readText());
  expect(report).toContain('0004 calendar-mail: Works');
  expect(report).toContain('Yes, at 07:00');
  expect(report).toContain('0017 keep-forever: Does not work');
  expect(report).not.toMatch(/sam|rivers/i);
});

test('a second person runs the checks behind a link', async ({
  app,
  context,
  google,
  me,
  page,
  person,
  seed,
}) => {
  test.slow();
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await seed(me, { name: 'Rivers household' });
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  await app.goto('/checks');
  const share = page.getByRole('region', { name: 'Share with a second person' });
  await share.getByRole('button', { name: 'Run' }).click();
  await expect(share.getByText('Type a Google account’s email address.')).toBeVisible();
  const ann = await person('ann@example.com');
  await share.getByRole('textbox').fill(ann.user.email);
  await share.getByRole('button', { name: 'Run' }).click();
  await share
    .getByRole('button', { name: 'Copy the link for the other person' })
    .click({ timeout: 30_000 });
  const link = await page.evaluate(() => navigator.clipboard.readText());

  await ann.page.goto(link);
  await ann.app.signIn();
  await expect(ann.app.heading).toHaveText('Checks for a second person');
  await ann.app.axe();
  const tags = ann.page.getByRole('region', { name: 'Tags from another person' });
  await tags.getByRole('button', { name: 'Run' }).click();
  const picker = ann.page.frameLocator('iframe[src*="docs.google.com"]');
  await picker.getByRole('checkbox', { name: 'Start here.json' }).check();
  await picker.getByRole('button', { name: 'Select' }).click();
  await expect(tags.getByText('Works', { exact: true })).toBeVisible();

  const many = ann.page.getByRole('region', { name: 'Picker with 100 items' });
  await many.getByRole('button', { name: 'Run' }).click();
  await expect(picker.getByRole('checkbox')).toHaveCount(100, { timeout: 30_000 });
  for (const box of await picker.getByRole('checkbox').all()) await box.check();
  await picker.getByRole('button', { name: 'Select' }).click();
  await expect(many.getByText('Works', { exact: true })).toBeVisible({ timeout: 30_000 });

  await share.getByRole('button', { name: 'Yes' }).click();
  await expect(share.getByText('Works', { exact: true })).toBeVisible();
  const names = () => [...google.files.values()].map(({ name }) => name);
  await expect.poll(names).not.toContain('Deedbox checks');
});

test('files opened from Drive end up in their check', async ({ app, google, me, page, seed }) => {
  await seed(me, { name: 'Rivers household' });
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  await app.goto('/checks');
  const row = page.getByRole('region', { name: 'Open with, for several files' });
  await row.getByRole('button', { name: 'Run' }).click();
  await expect(row.getByRole('link', { name: 'Continue in Google Drive' })).toBeVisible();
  const ids = [...google.files.values()]
    .filter(({ name }) => name.startsWith('Open me'))
    .map(({ id }) => id);
  const state = JSON.stringify({ action: 'open', ids, userId: 'someone' });
  const url = new URL(page.url());
  await page.goto(`${url.origin}/app/?state=${encodeURIComponent(state)}`);
  await app.google(page.getByRole('button', { name: 'Reconnect' }));
  await expect(app.heading).toHaveText('Platform checks');
  await expect(row.getByText('Drive handed over every selected file.')).toBeVisible();
});
