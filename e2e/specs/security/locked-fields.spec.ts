import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { readPdf } from '@deedbox/app/test/pdf.ts';
import type { VaultSpec } from '@deedbox/app/test/seed.ts';
import type { FakeGoogle, FakeUser } from '@deedbox/fake-google';
import type { TestClock } from '@deedbox/app/src/core/testing.ts';
import type { VaultRef } from '@deedbox/app/src/vault/open.ts';
import { expect, test } from '../../support/fixtures.ts';

const MINUTE = 60_000;
const FIRST = 'heron under the harbour roof';
const SECOND = 'lantern beside the old mill';
const SECRETS = ['533380006', 'maple-4711'];
const ACCOUNT = 'CW-90210';

const household: VaultSpec = {
  name: 'Rivers household',
  pages: [
    {
      id: 'sam',
      type: 'family.person',
      title: 'Sam Rivers',
      fields: { relationship: 'Me', passportNumber: '533380006' },
    },
  ],
};

/** What stands readable in the folder in Google Drive. */
const readable = (google: FakeGoogle): string[] => {
  const texts = [...google.files.values()]
    .filter(({ space }) => space === 'drive')
    .map(({ content }) => new TextDecoder().decode(content));
  return [...SECRETS, ACCOUNT].filter((secret) => texts.some((text) => text.includes(secret)));
};

/** Turned on by a full member on another device, with everything locked already. */
async function lockAll(
  {
    google,
    load,
    page,
  }: {
    google: FakeGoogle;
    load: <T>(path: string) => Promise<T>;
    page: Page;
  },
  user: FakeUser,
  ref: VaultRef,
): Promise<void> {
  const { openApp } = await load<typeof import('@deedbox/app/test/device.ts')>('/test/device.ts');
  const { testClock } =
    await load<typeof import('@deedbox/app/src/core/testing.ts')>('/src/core/testing.ts');
  const { openVault } =
    await load<typeof import('@deedbox/app/src/vault/open.ts')>('/src/vault/open.ts');
  const { newCode } = await load<typeof import('@deedbox/app/src/vault/fieldLockCode.ts')>(
    '/src/vault/fieldLockCode.ts',
  );
  const { turnOn } = await load<typeof import('@deedbox/app/src/vault/fieldLockSetup.ts')>(
    '/src/vault/fieldLockSetup.ts',
  );
  const { sealVault } =
    await load<typeof import('@deedbox/app/src/vault/seal.ts')>('/src/vault/seal.ts');
  const { saveAccount } = await load<
    typeof import('@deedbox/app/src/features/accounts/accounts.ts')
  >('/src/features/accounts/accounts.ts');
  const { reconcileManifests } = await load<typeof import('@deedbox/app/src/sharing/manifests.ts')>(
    '/src/sharing/manifests.ts',
  );
  const clock: TestClock = testClock(await page.evaluate(() => Date.now()));
  const { signal } = new AbortController();
  const v = await openVault(await openApp(google, user, { clock }), ref);
  if (v.model.pages.peek().has('water')) {
    const input = { name: 'Water', serviceType: '', notes: '', number: ACCOUNT };
    await saveAccount(v, 'water', crypto.randomUUID(), input);
  }
  const state = { isDone: false };
  const work = async () => {
    await turnOn(v, { passphrase: FIRST, code: await newCode() }, signal);
    await sealVault(v, signal);
    await reconcileManifests(v);
  };
  const working = work().finally(() => (state.isDone = true));
  while (!state.isDone) await clock.advance(20_000);
  await working;
  await v.docs.flush();
  v.feed.stop();
}

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });

test('locked fields: offered, set up, unlocked, recovered with the sheet, turned off @mobile', async ({
  advance,
  app,
  google,
  me,
  page,
  seed,
}) => {
  test.setTimeout(180_000);
  await seed(me, household);
  await app.open('/c/passwords');
  await app.signIn();
  await page.getByRole('button', { name: 'New record' }).first().click();
  const making = page.getByRole('dialog');
  await making.getByRole('button', { name: 'Code or combination' }).click();
  await making.getByLabel('Name').fill('House alarm');
  await making.getByRole('button', { name: 'Create record' }).click();
  await expect(app.heading).toHaveText('House alarm');
  const details = page.getByRole('region', { name: 'Details', exact: true });
  await details.getByLabel('Code', { exact: true }).fill('maple-4711');
  await details.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => readable(google)).toEqual(SECRETS);

  const offer = page.getByRole('region', { name: 'Lock your passwords' });
  await expect(offer).toBeVisible();
  await app.axe();
  await offer.getByRole('button', { name: 'Set up' }).click();
  const setup = dialog(page, 'Set up locked fields');
  await expect(setup).toContainText('ZIP files and PDFs that somebody has already downloaded');
  await app.axe();
  const onward = setup.getByRole('button', { name: 'Continue' });
  await onward.click();
  await setup.getByLabel('New passphrase').fill('too short');
  await onward.click();
  await expect(setup.getByLabel('New passphrase')).toBeFocused();
  await expect(setup).toContainText('It needs at least 6 more characters.');
  await setup.getByLabel('New passphrase').fill(FIRST);
  await setup.getByLabel('Passphrase again').fill(FIRST);
  await app.axe();
  await onward.click();
  await onward.click();
  await expect(setup.getByRole('alert')).toHaveText('Print or download the sheet first.');
  const downloading = page.waitForEvent('download', { timeout: 60_000 });
  await setup.getByRole('button', { name: 'Download the sheet' }).click();
  const saved = await downloading;
  expect(saved.suggestedFilename()).toBe('Deedbox recovery sheet.pdf');
  await app.axe();
  await onward.click();

  const { pages } = await readPdf(new Blob([await readFile(await saved.path())]));
  expect(pages).toHaveLength(1);
  const groups = Array.from(
    (pages[0]?.text ?? '').matchAll(/(\d)\.\s+([0-9A-HJKMNP-TV-Z]{4})\b/g),
    ([, , group = '']) => group,
  );
  expect(groups).toHaveLength(9);
  const check = setup.getByRole('textbox', { name: /^Group \d of the recovery code/ });
  const label = await setup.getByText(/^Group \d of the recovery code/).textContent();
  const group = groups[Number(/\d/.exec(label ?? '')?.[0]) - 1] ?? '';
  await check.fill('UUUU');
  await setup.getByRole('button', { name: 'Turn on' }).click();
  await expect(check).toBeFocused();
  await app.axe();
  await check.fill(group.toLowerCase());
  await setup.getByRole('button', { name: 'Turn on' }).click();
  await expect(setup).toHaveCount(0);
  await expect(page.locator(':focus')).toHaveCount(1);
  await expect(page.getByText(/^Checking with Google Drive that nobody else/)).toBeVisible();
  await app.axe();
  await advance(1.5 * MINUTE);
  await expect.poll(() => readable(google), { timeout: 30_000 }).toEqual([]);
  await advance(3 * MINUTE);
  await expect(details.getByRole('button', { name: 'Show Code' })).toBeVisible();

  // The key is only in the memory of the tab.
  await app.goto('/p/sam');
  await page.reload();
  await app.signIn();
  const unlockOne = details.getByRole('button', { name: 'Unlock Passport number' });
  await unlockOne.click();
  const unlocking = dialog(page, 'Unlock sensitive details');
  await expect(unlocking.getByLabel('Passphrase')).toBeFocused();
  await app.axe();
  await unlocking.getByLabel('Passphrase').fill(SECOND);
  await unlocking.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(unlocking.getByRole('alert')).toHaveText('This is not the passphrase.');
  await unlocking.getByLabel('Passphrase').fill(FIRST);
  await unlocking.getByRole('button', { name: 'Unlock', exact: true }).click();
  const show = details.getByRole('button', { name: 'Show Passport number' });
  await expect(show).toBeFocused();
  await show.click();
  await expect(details.getByText('533380006')).toBeVisible();

  // Nobody touches it for a while.
  await advance(11 * MINUTE);
  await expect(details.getByText('533380006')).toHaveCount(0);
  await unlockOne.click();
  await unlocking.getByRole('button', { name: 'Use the recovery sheet' }).click();
  await expect(unlocking.getByLabel('Recovery code')).toBeFocused();
  await unlocking.getByLabel('Recovery code').fill(groups.slice(1).join(' '));
  await unlocking.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(unlocking.getByRole('alert')).toContainText('9 groups of 4');
  await unlocking.getByLabel('Recovery code').fill(groups.join(' ').toLowerCase());
  await unlocking.getByRole('button', { name: 'Unlock', exact: true }).click();
  const next = dialog(page, 'Choose a new passphrase?');
  await next.getByLabel('New passphrase').fill(SECOND);
  await next.getByLabel('Passphrase again').fill(SECOND);
  await app.axe();
  await next.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Passphrase changed. The recovery sheet still works.')).toBeVisible();
  await expect(show).toBeVisible();

  await app.goto('/settings');
  const section = page.getByRole('region', { name: 'Locked fields' });
  await expect(section).toContainText('Unlocked in this tab.');
  await section.getByRole('button', { name: 'Lock now' }).click();
  await expect(section).toContainText('Locked on this device');
  await app.axe();
  await section.getByRole('button', { name: 'Turn off' }).click();
  await unlocking.getByLabel('Passphrase').fill(SECOND);
  await unlocking.getByRole('button', { name: 'Unlock', exact: true }).click();
  await dialog(page, 'Turn locked fields off?').getByRole('button', { name: 'Turn off' }).click();
  await expect(section).toContainText('Locked fields are turned off.');
  await expect.poll(() => readable(google), { timeout: 30_000 }).toEqual(SECRETS);
  await app.axe();
  await app.goto('/p/sam');
  await show.click();
  await expect(details.getByText('533380006')).toBeVisible();
});

test('the passphrase opens account numbers, the Family summary and an export', async ({
  app,
  google,
  load,
  me,
  page,
  seed,
}) => {
  test.setTimeout(180_000);
  const sam = household.pages?.[0] ?? { type: 'family.person', title: '' };
  const water = { id: 'water', type: 'contacts.company', title: 'Clearwater' };
  const ref = await seed(me, { ...household, pages: [sam, water] });
  await lockAll({ google, load, page }, me.user, ref);
  expect(readable(google)).toEqual([]);

  await app.open('/p/water');
  await app.signIn();
  const unlocking = dialog(page, 'Unlock sensitive details');
  const unlock = async () => {
    await unlocking.getByLabel('Passphrase').fill(FIRST);
    await unlocking.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(unlocking).toHaveCount(0, { timeout: 90_000 });
  };
  const lockNow = async () => {
    await app.goto('/settings');
    await page.getByRole('button', { name: 'Lock now' }).click();
  };
  const accounts = page.getByRole('region', { name: 'Service accounts' });
  await expect(accounts).toContainText('Locked');
  await accounts.getByRole('button', { name: 'Unlock' }).click();
  await unlock();
  const show = accounts.getByRole('button', { name: /^Show/ });
  await show.click();
  await expect(accounts).toContainText(ACCOUNT);
  await expect(accounts.locator(':focus')).toHaveCount(1);

  await lockNow();
  await app.goto('/summary');
  const main = page.getByRole('main');
  await expect(main).not.toContainText('533380006');
  await main.getByRole('button', { name: 'Unlock' }).click();
  await unlock();
  const downloading = page.waitForEvent('download', { timeout: 60_000 });
  await main.getByRole('button', { name: 'Download' }).click();
  const { pages } = await readPdf(new Blob([await readFile(await (await downloading).path())]));
  expect(pages.map(({ text }) => text).join('\n')).toContain('533380006');

  await lockNow();
  const exporting = page.getByRole('region', { name: 'Export' });
  await exporting.getByRole('button', { name: 'Unlock' }).click();
  await unlock();
  await expect(exporting.getByRole('button', { name: 'Unlock' })).toHaveCount(0);

  await app.goto('/p/sam');
  const details = page.getByRole('region', { name: 'Details', exact: true });
  await details.getByRole('button', { name: 'Edit details' }).click();
  await details.getByRole('button', { name: 'Change Passport number' }).click();
  await details.getByLabel('Passport number').fill('644491117');
  await details.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('main').getByText('Saved', { exact: true })).toBeVisible();
  const texts = [...google.files.values()].map(({ content }) => new TextDecoder().decode(content));
  expect(texts.filter((text) => text.includes('644491117'))).toEqual([]);
});

test('somebody who sees some of the records cannot read or change what is locked @mobile', async ({
  app,
  google,
  load,
  me,
  page,
  seed,
}) => {
  test.setTimeout(120_000);
  const ref = await seed(me, household, { as: 'partial-edit' });
  const owner = google.user('owner@example.com');
  await lockAll({ google, load, page }, owner, { ...ref, role: 'owner' });
  await app.open('/p/sam');
  await app.signIn();
  const details = page.getByRole('region', { name: 'Details', exact: true });
  await expect(details).toContainText('Locked');
  await expect(details.getByRole('button', { name: /^Unlock/ })).toHaveCount(0);
  await app.axe();
  await details.getByRole('button', { name: 'Edit details' }).click();
  await expect(details.getByLabel('Relationship')).toBeEditable();
  await expect(details.getByRole('button', { name: /Passport number/ })).toHaveCount(0);
  await app.goto('/settings');
  await expect(page.getByRole('region', { name: 'Locked fields' })).toHaveCount(0);
  expect(readable(google)).toEqual([]);
});
