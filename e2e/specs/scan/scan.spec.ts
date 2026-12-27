import { agreement } from '../../fixtures/photos/photos.ts';
import { expect, test } from '../../support/fixtures.ts';
import { readStorage } from '../../support/storage.ts';

const [firstPage = '', secondPage = ''] = agreement;

test('Scan a paper document with the camera @report @mobile', async ({
  app,
  chapter,
  google,
  me,
  page,
  picture,
  record,
  seed,
}, info) => {
  // A recording shows titles and moves at a pace that can be followed.
  test.setTimeout(record ? 120_000 : 60_000);
  const isPhone = info.project.name === 'mobile';
  await seed(me, {
    name: 'Rivers household',
    pages: [{ type: 'family.person', title: 'Sam Rivers' }],
  });
  await app.open('/add');
  await app.signIn();
  await expect(app.heading).toHaveText('Add files');
  await picture('The screen for adding files', { docs: 'add', of: page.getByRole('main') });
  const pictures = page.locator('[data-page] img');

  await chapter('Start a scan from the screen for adding files', async () => {
    await page.getByRole('link', { name: 'Start a scan' }).click();
    await expect(app.heading).toHaveText('Scan with the camera');
    await expect(page.getByText(/It goes to the Inbox\.$/)).toBeVisible();
    await app.axe();
  });

  await chapter('Photograph the first page, and see it straightened', async () => {
    await page.getByLabel(isPhone ? 'Take a photo' : 'Choose photos').setInputFiles(firstPage);
    await expect(pictures).toHaveCount(1, { timeout: 15_000 });
    await app.axe();
  });

  await chapter('Correct a corner of the page', async () => {
    await page.getByRole('button', { name: 'Correct the corners of page 1' }).click();
    const corner = page.getByRole('slider', { name: 'Top left corner' });
    const box = await corner.boundingBox();
    if (!box) throw new Error('the corner is not on the screen');
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const before = await corner.getAttribute('aria-valuetext');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 24, y + 20, { steps: 12 });
    await expect(corner).not.toHaveAttribute('aria-valuetext', before ?? '');
    await picture('A closer look at the corner while it moves', {
      docs: 'corner',
      of: page.getByRole('dialog'),
    });
    await page.mouse.move(x + 1, y + 1, { steps: 12 });
    await page.mouse.up();
    await app.axe();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  await chapter('Add the second page, and see both in their order', async () => {
    await page
      .getByLabel(isPhone ? 'Photograph the next page' : 'Choose more photos')
      .setInputFiles(secondPage);
    await expect(pictures).toHaveCount(2, { timeout: 15_000 });
  });

  await chapter('Name the document and make it black and white', async () => {
    await page.getByLabel('Name', { exact: true }).fill('Tenancy agreement');
    await page.getByRole('radio', { name: /^Black and white/ }).check();
    await picture('Two pages, named and in black and white', {
      docs: 'pages',
      of: page.getByRole('main'),
    });
  });

  await chapter('Save it to the Inbox, where Deedbox reads it', async () => {
    await page.getByRole('button', { name: 'Save to the Inbox' }).click();
    await expect(app.heading).toHaveText('Inbox', { timeout: 30_000 });
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Tenancy agreement.pdf', exact: true }),
    ).toBeVisible();
  });

  const stored = [...google.files.values()].filter(({ mimeType }) => mimeType.endsWith('/pdf'));
  expect(stored.map(({ name }) => name)).toEqual(['Tenancy agreement.pdf']);
  expect(stored[0]?.appProperties).toMatchObject({ 'vf.src': 'scan' });
});

test('a scan survives a reload and ends in the record it was meant for @mobile', async ({
  app,
  google,
  me,
  page,
  seed,
}) => {
  await seed(
    me,
    {
      name: 'Rivers household',
      pages: [{ id: 'home', type: 'property.real-estate', title: '8 Orchard Row' }],
    },
    { as: 'partial-edit' },
  );
  await app.open('/scan');
  await app.signIn();
  await expect(page.getByText('You cannot add documents here.')).toBeVisible();
  await app.axe();

  await app.goto('/scan?page=home');
  await page.getByLabel('Choose photos').setInputFiles([...agreement]);
  const pictures = page.locator('[data-page] img');
  await expect(pictures).toHaveCount(2, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Move Page 2 up' }).click();
  const first = page.locator('[data-page]').first();
  const id = (await first.getAttribute('data-page')) ?? '';
  await page.getByLabel('Name', { exact: true }).fill('Lease');
  // It is written after it is on the screen, and a reload in between would lose it.
  await expect
    .poll(async () => {
      const kept = Object.entries(await readStorage(page));
      return kept.filter(([key]) => key.includes('/drafts/')).map(([, value]) => value);
    })
    .toContainEqual(expect.stringContaining('Lease'));

  await page.reload();
  await app.signIn();
  await expect(pictures).toHaveCount(2, { timeout: 15_000 });
  await expect(first).toHaveAttribute('data-page', id);
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Lease');
  await page.getByRole('button', { name: 'Save to 8 Orchard Row' }).click();
  await expect(app.heading).toHaveText('8 Orchard Row', { timeout: 30_000 });
  const scan = [...google.files.values()].find(({ name }) => name === 'Lease.pdf');
  expect(google.files.get(scan?.parents[0] ?? '')?.name).toBe('8 Orchard Row');
  expect(scan?.appProperties).toMatchObject({ 'vf.src': 'scan' });

  await app.goto('/scan?page=home');
  await expect(page.getByLabel('Choose photos')).toBeAttached();
  await expect(pictures).toHaveCount(0);
});

test('a better scan takes the place of a filed one', async ({ app, google, me, page, seed }) => {
  await seed(me, {
    name: 'Rivers household',
    pages: [
      {
        type: 'property.real-estate',
        title: '8 Orchard Row',
        files: [{ name: 'Lease.pdf', content: 'a blurred scan' }],
      },
    ],
  });
  await app.open('/files');
  await app.signIn();
  await page.getByRole('button', { name: 'Actions for Lease.pdf' }).click();
  await page.getByRole('menuitem', { name: 'Replace scan…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Scan with the camera' }).click();
  await expect(app.heading).toHaveText('New scan of Lease.pdf');
  await page.getByLabel('Choose photos').setInputFiles([...agreement]);
  await expect(page.locator('[data-page] img')).toHaveCount(2, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Replace the old scan' }).click();
  await expect(app.heading).toHaveText('Read again: Lease.pdf', { timeout: 30_000 });
  const scans = [...google.files.values()].filter(({ name }) => name === 'Lease.pdf');
  expect(scans).toHaveLength(1);
  expect(
    Buffer.from(scans[0]?.content ?? [])
      .subarray(0, 5)
      .toString(),
  ).toBe('%PDF-');
});
