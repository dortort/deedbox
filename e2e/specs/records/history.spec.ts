import { expect, test } from '../../support/fixtures.ts';

const HOUR = 3_600_000;
// Google refuses to give out an earlier version until it is told to keep it.
const REFUSED = /status of 403 .*\/revisions\//;

const spec = {
  name: 'Rivers household',
  pages: [
    {
      type: 'insurance.vehicle',
      title: 'Family car',
      id: 'car',
      fields: { insurer: 'Harbour Mutual', policyNumber: 'HM-1', plate: 'AB12 CDE' },
    },
  ],
};

test('brings back an earlier value @mobile', async ({
  advance,
  allowErrors,
  app,
  me,
  page,
  seed,
}) => {
  allowErrors(REFUSED);
  await seed(me, spec);
  await app.open('/p/car');
  await app.signIn();
  const details = page.getByRole('region', { name: 'Details', exact: true });
  await details.getByRole('button', { name: 'Edit details' }).click();
  await details.getByLabel('Insurer').fill('Northwind');
  await details.getByLabel('Registration plate').fill('');
  await details.getByRole('button', { name: 'Change Policy number' }).click();
  await details.getByLabel('Policy number').fill('NW-2');
  await details.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('3 details changed.')).toBeVisible();
  await expect(page.getByRole('main').getByText('Saved', { exact: true })).toBeVisible();
  await advance(HOUR / 2);

  await page.getByRole('button', { name: 'Record actions' }).click();
  await page.getByRole('menuitem', { name: 'History' }).click();
  const dialog = page.getByRole('dialog', { name: 'History of “Family car”' });
  await dialog.getByRole('listitem').last().getByRole('button').click();
  const difference = (name: string) =>
    dialog.getByRole('listitem').filter({ has: page.getByRole('heading', { name }) });
  await expect(difference('Insurer')).toContainText('Harbour Mutual');
  await expect(difference('Insurer')).toContainText('Northwind');
  await expect(difference('Registration plate')).toContainText('Nothing');
  await expect(difference('Policy number')).not.toContainText(/HM-1|NW-2/);
  await app.axe();

  await dialog.getByRole('button', { name: 'Restore Insurer' }).click();
  await expect(difference('Insurer')).toBeHidden();
  await expect(dialog.getByRole('heading', { level: 3 })).toBeFocused();
  await dialog.getByRole('button', { name: 'Restore all' }).click();
  await expect(dialog.getByText('were the same as now')).toBeVisible();
  await dialog.getByRole('button', { name: 'All versions' }).click();
  await expect(dialog.getByRole('listitem').last().getByRole('button')).toBeFocused();
  // Changes that follow each other within a minute still look different.
  const names = await dialog.getByRole('listitem').allTextContents();
  expect(names.length).toBeGreaterThan(1);
  expect(new Set(names).size).toBe(names.length);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(details.getByText('Harbour Mutual')).toBeVisible();
  await expect(details.getByText('AB12 CDE')).toBeVisible();
});

test('tells whose edit counts when two people change one detail', async ({
  advance,
  allowErrors,
  app,
  google,
  load,
  me,
  page,
  seed,
}) => {
  allowErrors(/ERR_INTERNET_DISCONNECTED/);
  const ref = await seed(me, spec, { as: 'full' });
  await app.open('/p/car');
  await app.signIn();
  const details = page.getByRole('region', { name: 'Details', exact: true });
  await details.getByRole('button', { name: 'Edit details' }).click();

  // The connection goes while something typed is still unsaved: offline, nobody can start to edit.
  await details.getByLabel('Insurer').fill('Northwind');
  await me.context.setOffline(true);
  await details.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Saved on this device.')).toBeVisible();
  await ownerWrites('Lakeside');
  await me.context.setOffline(false);
  await advance(2 * 60_000);

  const notice = page.getByRole('status').filter({ hasText: 'their edit counts' });
  await expect(notice).toContainText('Olive Owner changed Insurer');
  await expect(notice).toContainText('Yours: Northwind');
  await expect(details.getByText('Lakeside')).toBeVisible();
  await app.axe();
  await notice.getByRole('button', { name: 'Restore mine' }).click();
  await expect(notice).toBeHidden();
  await expect(details.getByText('Northwind')).toBeVisible();

  /** On a device of their own, a little later. */
  async function ownerWrites(insurer: string): Promise<void> {
    const { openApp } = await load<typeof import('@deedbox/app/test/device.ts')>('/test/device.ts');
    const { testClock } =
      await load<typeof import('@deedbox/app/src/core/testing.ts')>('/src/core/testing.ts');
    const { openVault } =
      await load<typeof import('@deedbox/app/src/vault/open.ts')>('/src/vault/open.ts');
    const { editPage } =
      await load<typeof import('@deedbox/app/src/vault/ops/pages.ts')>('/src/vault/ops/pages.ts');
    const clock = testClock((await page.evaluate(() => Date.now())) + 1000);
    const owner = await openApp(google, google.user('owner@example.com'), { clock });
    const vault = await openVault(owner, { ...ref, role: 'owner' });
    await editPage(vault, 'car', (e) => e.field('insurer', insurer));
    await vault.docs.flush();
    vault.feed.stop();
  }
});
