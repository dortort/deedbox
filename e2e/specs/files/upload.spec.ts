import { drag, passport, writePapers } from '../../fixtures/files/papers.ts';
import { expect, test } from '../../support/fixtures.ts';

test('Add files and preview them @report @mobile', async ({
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
  if (record) test.setTimeout(90_000);
  const papers = writePapers(info.outputPath());
  await seed(me, {
    name: 'Rivers household',
    pages: [
      {
        type: 'family.person',
        title: 'Sam Rivers',
        files: [{ name: 'Passport.pdf', content: passport, docType: 'family.passport' }],
      },
      { type: 'insurance.home', title: 'Home insurance' },
      { type: 'insurance.vehicle', title: 'Car insurance' },
    ],
  });
  await app.open();
  await app.signIn();
  // Slow enough to see the files arrive, also after the titles of a recording.
  google.delay((r) => r.method === 'PUT', record ? 7000 : 1500);
  const dialog = page.getByRole('dialog');
  const uploads = page.getByRole('region', { name: 'Files being added' });
  const link = (name: string) => page.getByRole('main').getByRole('link', { name, exact: true });

  await chapter('Drop a folder of papers anywhere on the page', async () => {
    const dragged = await drag(page, [papers]);
    await expect(page.getByText('Drop to add to the Inbox')).toBeVisible();
    await picture('Where the papers will go', { docs: 'drop' });
    await dragged.drop();
    await expect(page.getByText('Drop to add to the Inbox')).toBeHidden();
    await expect(dialog).toContainText('The same file is already in Sam Rivers.');
  });

  await chapter('Leave out what the household has already', async () => {
    await expect(dialog).toContainText('Passport copy.pdf');
    await picture('The same file is there already', { docs: 'duplicate', of: dialog });
    await dialog.getByRole('button', { name: 'Skip' }).click();
    await expect(dialog).toBeHidden();
  });

  await chapter('Watch the other files arrive', async () => {
    await expect(uploads).toContainText(/Adding \d files?/);
    await uploads.getByRole('button', { name: 'Show each file' }).click();
    await expect(uploads.getByText('Roof quote.pdf')).toBeVisible();
    await picture('Files on their way');
    await expect(page.getByText('Added 3 files to the Inbox')).toBeVisible({ timeout: 20_000 });
    await expect(uploads).toBeHidden();
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(app.heading).toHaveText('Files');
    for (const name of ['Home insurance schedule.pdf', 'Boiler service.pdf', 'Roof quote.pdf']) {
      await expect(link(name)).toBeVisible();
    }
  });

  await chapter('Move the insurance schedule into its record', async () => {
    await page.getByRole('button', { name: 'Actions for Home insurance schedule.pdf' }).click();
    await page.getByRole('menuitem', { name: 'Move…' }).click();
    await dialog.getByRole('combobox', { name: 'Record' }).fill('home');
    await dialog.getByRole('option', { name: 'Home insurance' }).click();
    await dialog.getByRole('combobox', { name: 'Folder' }).selectOption('Policy Document');
    await picture('A record and a folder in it', { docs: 'move', of: dialog });
    await dialog.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(
      page.getByText('Moved 1 file to Home insurance, in Policy Document'),
    ).toBeVisible();
    await expect(dialog).toBeHidden();
  });

  await chapter('Find it again among all files', async () => {
    await page.getByRole('searchbox').fill('schedule');
    await expect(page.getByText('1 file', { exact: true })).toBeVisible();
    await expect(link('Boiler service.pdf')).toBeHidden();
    await expect(page.getByRole('listitem')).toContainText('Home insurance, in Policy Document');
  });

  await chapter('Preview the document and turn its pages', async () => {
    await link('Home insurance schedule.pdf').click();
    await expect(app.heading).toHaveText('Home insurance schedule.pdf');
    await expect(page.getByText('Policy number: HX-20481')).toBeAttached();
    await picture('The first page, and what is known about the file', {
      docs: 'preview',
      of: page.getByRole('main'),
    });
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByText('Excess for each claim: 250 GBP')).toBeAttached();
    await expect(page.getByRole('combobox', { name: 'Page' })).toHaveValue('2');
  });

  const stored = [...google.files.values()].filter(({ mimeType }) => mimeType.endsWith('/pdf'));
  expect(stored.map(({ name }) => name).toSorted()).toEqual([
    'Boiler service.pdf',
    'Home insurance schedule.pdf',
    'Passport.pdf',
    'Roof quote.pdf',
  ]);
  const schedule = stored.find(({ name }) => name.startsWith('Home'));
  expect(google.files.get(schedule?.parents[0] ?? '')?.name).toBe('Policy Document');
});

test('a member who shares one record adds a file to it @mobile', async ({
  app,
  google,
  me,
  page,
  seed,
}, info) => {
  const papers = writePapers(info.outputPath());
  const pages = [{ type: 'insurance.home', title: 'Home insurance', id: 'home' }];
  await seed(me, { name: 'Rivers household', pages }, { as: 'partial-edit' });
  await app.open('/add');
  await app.signIn();
  await expect(app.heading).toHaveText('Add files');
  await app.axe();
  await page.getByRole('combobox', { name: 'Choose a record' }).click();
  await page.getByRole('option', { name: 'Home insurance' }).click();
  await expect(page.getByText('Files you add here go to Home insurance.')).toBeVisible();
  await app.axe();
  await page.getByLabel('Choose a folder').setInputFiles(papers);
  const uploads = page.getByRole('region', { name: 'Files being added' });
  await expect(uploads.getByRole('link')).toHaveCount(4);
  await app.axe();
  await uploads.getByRole('link', { name: 'Roof quote.pdf' }).click();
  await expect(app.heading).toHaveText('Roof quote.pdf');
  await expect(page.getByText('1,150 GBP')).toBeAttached();
  await app.axe();
  await app.goto('/files');
  await expect(page.getByText('4 files', { exact: true })).toBeVisible();
  await app.axe();
  const quote = [...google.files.values()].find(({ name }) => name === 'Roof quote.pdf');
  expect(google.files.get(quote?.parents[0] ?? '')?.name).toBe('Home insurance');
});
