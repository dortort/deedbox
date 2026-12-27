import type { PageDoc } from '@deedbox/app/src/vault/formats.ts';
import { scannedLetter } from '../../fixtures/scans/scans.ts';
import { expect, test } from '../../support/fixtures.ts';

const MINUTE = 60_000;
// Google refuses to give out an earlier version until it is told to keep it.
const REFUSED = /status of 403 .*\/revisions\//;

const HOUSE = {
  name: 'Rivers household',
  pages: [
    { type: 'family.person', title: 'Sam Rivers', id: 'sam' },
    {
      type: 'insurance.home',
      title: 'Home insurance',
      id: 'home',
      fields: { insurer: 'Lakeside' },
    },
  ],
};

const docOf = (content: Uint8Array | null | undefined) =>
  JSON.parse(Buffer.from(content ?? []).toString()) as PageDoc;

test('tells what came of a document, and of a change made in Drive @mobile @docs', async ({
  advance,
  allowErrors,
  app,
  google,
  me,
  page,
  picture,
  record: filming,
  seed,
}) => {
  test.setTimeout(filming ? 240_000 : 120_000);
  allowErrors(REFUSED);
  await seed(me, HOUSE);
  await app.open('/add');
  await app.signIn();
  await page.getByLabel('Choose files').setInputFiles({
    name: 'Scan 14.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(scannedLetter()),
  });
  await expect(page.getByText('Added 1 file to the Inbox')).toBeVisible({ timeout: 20_000 });
  await app.goto('/inbox');
  await expect(page.getByRole('listitem').filter({ hasText: 'Scan 14.pdf' })).toContainText(
    'Policy document for a new record',
    { timeout: 60_000 },
  );
  await page.getByRole('link', { name: 'Review: Scan 14.pdf' }).click();
  await page.getByLabel('Name of the document').fill('Car policy 2027');
  await page.getByLabel('Name of the new record').fill('Car insurance');
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await expect(page.getByText('Your Inbox is empty')).toBeVisible({ timeout: 20_000 });

  await app.goto('/');
  await page.getByRole('tab', { name: 'Activity' }).click();
  const list = page.getByRole('tabpanel', { name: 'Activity' }).locator('[data-entry]');
  const upload = list.filter({ hasText: 'You added “Scan 14.pdf” to the Inbox' });
  await expect(list.first()).toContainText(
    'You filed “Car policy 2027.pdf” in “Car insurance” from the Inbox',
  );
  await expect(list.first()).toContainText('Filing suggestions');
  await expect(upload).toBeVisible();
  const toggle = upload.getByRole('button', { name: 'What came of it' });
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(upload).toContainText('Renewal date');
  await expect(upload).toContainText('Policy renewal, 11 Mar 2028');
  await expect(upload.getByRole('link', { name: '“Sam Rivers”' })).toBeVisible();
  await picture('What came of a document', {
    docs: 'what-came',
    of: page.getByRole('tabpanel', { name: 'Activity' }),
  });
  await app.axe();
  await upload.getByRole('link', { name: '“Car insurance”' }).click();
  await expect(app.heading).toHaveText('Car insurance');

  await advance(10 * MINUTE);
  await editInDrive();
  await advance(6 * MINUTE);
  await app.goto('/p/home');
  const panel = page.getByRole('region', { name: 'Recent activity' });
  const outside = panel.locator('[data-entry]').first();
  await expect(outside).toContainText('You changed “Home insurance” in Google Drive', {
    timeout: 20_000,
  });
  await picture('A change made in Google Drive', { docs: 'drive-change', of: panel });
  await outside.getByRole('button', { name: 'See what changed' }).click();
  const history = page.getByRole('dialog', { name: 'History of “Home insurance”' });
  await history.getByRole('listitem').first().getByRole('button').click();
  const insurer = history.getByRole('listitem').filter({ hasText: 'Insurer' });
  await expect(insurer).toContainText('Lakeside');
  await expect(insurer).toContainText('Northwind');
  await history.getByRole('button', { name: 'Done' }).click();

  /** As a program other than Deedbox would do it. */
  async function editInDrive(): Promise<void> {
    const record = [...google.files.values()].find(
      ({ content, name }) => name === 'page.json' && docOf(content).id === 'home',
    );
    const doc = docOf(record?.content);
    const t = new Date(await page.evaluate(() => Date.now())).toISOString();
    doc.fields['insurer'] = { v: 'Northwind', t, by: me.user.permissionId };
    const answer = await google.fetchFor(me.user)(
      `https://www.googleapis.com/upload/drive/v3/files/${record?.id}?uploadType=media`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(doc),
      },
    );
    expect(answer.status).toBe(200);
  }
});

test('filters by what happened, person and record, and keeps what was opened private @mobile', async ({
  app,
  me,
  page,
  seed,
}) => {
  await seed(me, HOUSE, { as: 'full' });
  await app.open('/p/sam');
  await app.signIn();
  await expect(app.heading).toHaveText('Sam Rivers');
  await app.goto('/activity');
  const list = page.locator('[data-entry]');
  await expect(list.filter({ hasText: 'Olive Owner created “Sam Rivers”' })).toBeVisible();
  await expect(list.filter({ hasText: 'opened' })).toHaveCount(0);
  await app.axe();

  const record = page.getByRole('combobox', { name: 'Record' });
  await record.fill('home');
  await page.getByRole('option', { name: 'Home insurance' }).click();
  await expect(list).toHaveCount(1);
  await expect(list).toContainText('created “Home insurance”');
  await list.getByRole('link', { name: 'Open “Home insurance”' }).click();
  await expect(app.heading).toHaveText('Home insurance');
  await page.goBack();
  await expect(record).toHaveValue('Home insurance');
  await record.fill('');
  await record.blur();

  await page.getByRole('combobox', { name: 'What happened' }).selectOption('What you opened');
  await expect(list).toHaveText([/You opened “Home insurance”/, /You opened “Sam Rivers”/]);
  await expect(page.getByText('Only you can see this list.')).toBeVisible();
  await app.axe();
  await page.getByRole('button', { name: 'Clear this list' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(page.getByText('Nothing here yet')).toBeVisible();
  await expect(list).toHaveCount(0);
});
