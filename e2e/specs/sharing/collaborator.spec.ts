import type { VaultSpec } from '@deedbox/app/test/seed.ts';
import type { FakeGoogle } from '@deedbox/fake-google';
import { expect, test } from '../../support/fixtures.ts';
import { readStorage } from '../../support/storage.ts';
import { pick } from './joinInvite.ts';

const household: VaultSpec = {
  name: 'Rivers household',
  pages: [
    {
      id: 'tax',
      type: 'taxes.year',
      title: 'Taxes 2026',
      fields: { preparer: 'Cleo Accounting' },
      files: [{ name: 'Wage statement.pdf' }],
    },
    { id: 'will', type: 'legal.will', title: 'Last will', files: [{ name: 'Will.pdf' }] },
  ],
  inbox: [{ name: 'Scan.pdf' }],
};

const recordOf = (google: FakeGoogle, id: string) =>
  [...google.files.values()].find(
    ({ appProperties, name }) => name === 'page.json' && appProperties?.['vf.id'] === id,
  );
const textOf = (google: FakeGoogle, id: string) =>
  new TextDecoder().decode(recordOf(google, id)?.content);

test('an accountant works on the taxes only, until the access ends @mobile', async ({
  advance,
  allowErrors,
  app,
  google,
  load,
  me,
  page,
  person,
  seed,
}) => {
  test.setTimeout(120_000);
  // Google refuses to end an access by itself for accounts outside of organisations.
  allowErrors(/status of 403/);
  const ref = await seed(me, household);
  const { openApp } = await load<typeof import('@deedbox/app/test/device.ts')>('/test/device.ts');
  const { testClock } =
    await load<typeof import('@deedbox/app/src/core/testing.ts')>('/src/core/testing.ts');
  const { openVault } =
    await load<typeof import('@deedbox/app/src/vault/open.ts')>('/src/vault/open.ts');
  const { connect } = await load<typeof import('@deedbox/app/src/vault/ops/connections.ts')>(
    '/src/vault/ops/connections.ts',
  );
  const clock = testClock(await page.evaluate(() => Date.now()));
  const v = await openVault(await openApp(google, me.user, { clock }), ref);
  await connect(v, 'tax', 'will');
  await v.docs.flush();
  v.feed.stop();

  await app.open('/people');
  await app.signIn();
  const cpa = await person('cleo@example.com');
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Invite' }).click();
  await dialog.getByLabel('Email address').fill(cpa.user.email);
  await dialog.getByRole('radio', { name: /^Partial/ }).check();
  await dialog.getByRole('combobox', { name: 'What they can see' }).fill('Taxes');
  await page.keyboard.press('Enter');
  await dialog.getByLabel('Access to Taxes').selectOption('Can edit');
  await dialog.getByRole('button', { name: 'Send invitation' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();

  const mail = google.outbox.findLast(({ to }) => to === cpa.user.email);
  await cpa.app.open(/#(\/join\/\S+)/.exec(mail?.message ?? '')?.[1] ?? '');
  await cpa.app.signIn();
  await pick(cpa.page, cpa.page.getByRole('button', { name: 'Choose the invitation' }));
  await pick(cpa.page, cpa.page.getByRole('button', { name: 'Choose the documents' }));
  const main = cpa.page.getByRole('main');

  await test.step('Home shows the taxes and no more', async () => {
    await expect(cpa.app.heading).toHaveText('Rivers household');
    const tiles = main.getByRole('region', { name: 'Categories' }).getByRole('link');
    await expect(tiles).toHaveCount(1);
    await expect(tiles).toHaveAccessibleName(/^Taxes/);
    await expect(main.getByRole('tablist')).toHaveCount(0);
    await cpa.app.axe();
  });

  await test.step('the hidden connection has no name', async () => {
    await cpa.app.goto('/p/tax');
    const connections = main.getByRole('region', { name: 'Connections' });
    await expect(connections).toContainText('Hidden item');
    await expect(main).not.toContainText('Last will');
    await cpa.app.axe();
  });

  await test.step('an edit reaches the owner', async () => {
    await main.getByRole('textbox', { name: 'Notes' }).fill('Return is ready to sign');
    await main.getByRole('textbox', { name: 'Notes' }).blur();
    await expect.poll(() => textOf(google, 'tax')).toContain('Return is ready to sign');
    await app.goto('/p/tax');
    await advance(31_000);
    const notes = page.getByRole('main').getByRole('textbox', { name: 'Notes' });
    await expect(notes).toHaveValue('Return is ready to sign');
  });

  await test.step('every entry of the menu and every address works or says why not', async () => {
    const { features } =
      await load<typeof import('@deedbox/app/src/features.ts')>('/src/features.ts');
    const bar = cpa.page.getByRole('navigation').filter({ visible: true });
    const entries = await bar.getByRole('link').allInnerTexts();
    // Small screens keep the rest of them under More.
    const menu = await cpa.app.openMenu();
    const more = await menu.getByRole('menuitem').allInnerTexts();
    await cpa.page.keyboard.press('Escape');
    const shown = [...entries, ...more];
    const screens = ['Home', 'Search', 'Ask', 'Add', 'Files', 'Reminders', 'Settings', 'Taxes'];
    expect(shown).toEqual(expect.arrayContaining(screens));
    const others = features
      .flatMap((feature) => feature.nav ?? [])
      .map(({ title }) => title())
      .filter((title) => !screens.includes(title));
    expect(others).toEqual(expect.arrayContaining(['Inbox', 'People', 'Share links', 'Legal']));
    expect(shown.filter((title) => others.includes(title))).toEqual([]);

    const routes = features.flatMap((feature) => feature.routes ?? []);
    const paths = routes.flatMap(({ path }) => {
      const ids = path.includes(':pageId') ? ['tax', 'will'] : ['unknown'];
      return ids.map((id) => path.replace(/:\w+/g, id));
    });
    // Only a screen that differs from the last one takes the focus.
    await cpa.app.goto('/somewhere/else');
    for (const path of [...paths, '/c/taxes', '/c/legal']) {
      await cpa.app.goto(path);
      await expect(cpa.app.heading, path).not.toBeEmpty();
      await expect.soft(main.getByRole('alert'), path).toHaveCount(0);
      await expect.soft(main, path).not.toContainText(/Something went wrong|Last will|Will\.pdf/);
    }
    for (const { needs, path } of routes) {
      if (needs !== 'full') continue;
      await cpa.app.goto(path.replace(/:\w+/g, 'unknown'));
      await expect(main, path).toContainText('Not shared with you');
    }
  });

  await test.step('every way in leads to the taxes, and none to the Inbox', async () => {
    const scan = main.getByRole('link', { name: 'Start a scan' });
    const fromDrive = main.getByRole('button', { name: 'Choose files in Google Drive' });
    for (const query of ['', '?page=will']) {
      await cpa.app.goto(`/add${query}`);
      await expect(main.getByRole('combobox', { name: 'Choose a record' })).toBeVisible();
      await expect(scan).toHaveCount(0);
      await expect(fromDrive).toHaveCount(0);
      await cpa.app.goto(`/scan${query}`);
      await expect(main).toContainText('You cannot add documents here.');
    }
    await main.getByRole('link', { name: 'Choose a record' }).click();
    await main.getByRole('combobox', { name: 'Choose a record' }).fill('Taxes');
    await cpa.page.keyboard.press('Enter');
    await expect(fromDrive).toBeVisible();
    await scan.click();
    await expect(cpa.app.heading).toHaveText('Scan with the camera');
    await expect(main.getByRole('link', { name: 'Taxes 2026' })).toBeVisible();
  });

  await test.step('losing the access closes the household and empties the device', async () => {
    await cpa.app.goto('/p/tax');
    await expect(cpa.app.heading).toHaveText('Taxes 2026');
    await app.goto('/people');
    await page.getByRole('button', { name: /^Actions for/ }).click();
    await page.getByRole('menuitem', { name: 'Remove' }).click();
    await dialog.getByRole('button', { name: 'Remove' }).click();
    await expect(dialog).toHaveCount(0);
    await advance(31_000);
    await expect(cpa.app.heading).toHaveText('Household not found');
    await expect(main).toContainText('Deedbox can no longer open “Rivers household”.');
    await cpa.app.axe();
    await expect
      .poll(async () => JSON.stringify(await readStorage(cpa.page)))
      .not.toContain('Taxes 2026');
    await cpa.page.reload();
    await cpa.app.signIn();
    await expect(main).not.toContainText('Taxes 2026');
  });
});
