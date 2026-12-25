import { sharedDrive } from '@deedbox/app/test/sharedDrive.ts';
import type { AccessDoc } from '@deedbox/app/src/vault/formats.ts';
import type { FakeGoogle, FakeUser } from '@deedbox/fake-google';
import type { Page } from '@playwright/test';
import { expect, test } from '../../support/fixtures.ts';

const parentOf = (google: FakeGoogle, name: string) => {
  const root = [...google.files.values()].find((file) => file.name === name);
  return { root, parentId: root?.parents[0] };
};

function rolesIn(google: FakeGoogle, driveId: string): Record<string, string | undefined> {
  const file = [...google.files.values()].find(
    (one) => one.name === 'access.json' && one.driveId === driveId,
  );
  const doc = JSON.parse(new TextDecoder().decode(file?.content)) as AccessDoc;
  return Object.fromEntries(
    Object.values(doc.members).map(({ v }) => [v?.email ?? '', v?.role] as const),
  );
}

async function pickPapers(page: Page): Promise<void> {
  const picker = page.frameLocator('iframe[src*="docs.google.com"]');
  await picker.getByRole('link', { name: 'Open Rivers' }).click();
  await picker.getByRole('radio', { name: 'Papers' }).check();
  await picker.getByRole('button', { name: 'Select' }).click();
}

const agree = async (page: Page) => {
  await page.getByRole('checkbox', { name: /^Everyone with access/ }).check();
  await page.getByRole('checkbox', { name: /used only for Deedbox/ }).check();
  await page.getByRole('button', { name: 'Create household' }).click();
};

const bea = (google: FakeGoogle): FakeUser => {
  google.user('bob@example.com', { name: 'Bob Reed' });
  return google.user('bea@example.com', { name: 'Bea Rivers', canCreateDrives: true });
};

test('creates a household in a folder of a shared drive @mobile', async ({ google, person }) => {
  const user = bea(google);
  const { app, page } = await person(user.email);
  const drive = await sharedDrive(google, user, { granted: false });
  await drive.add('bob@example.com');
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Create your household');
  await page.getByRole('radio', { name: /^In a shared drive/ }).check();
  await expect(page.getByRole('link', { name: 'Open shared drives' })).toHaveAttribute(
    'target',
    '_blank',
  );
  await app.axe();
  await page.getByRole('button', { name: 'Choose a folder' }).click();
  await pickPapers(page);
  const access = page.getByRole('region', { name: 'Who can see it' });
  await expect(access.getByRole('listitem')).toHaveText([/Bob Reed.*bob@example\.com/]);
  await app.axe();
  await agree(page);
  await expect(app.heading).toHaveText('Rivers household');

  const { parentId, root } = parentOf(google, 'Rivers household');
  expect(parentId).toBe(drive.folderId);
  expect(root?.driveId).toBe(drive.id);
  expect(rolesIn(google, drive.id)).toEqual({
    'bea@example.com': 'owner',
    'bob@example.com': 'full',
  });
});

test('Drive’s New menu starts a household in the folder it was used in', async ({
  google,
  person,
  site,
}) => {
  const user = bea(google);
  const { app, page } = await person(user.email);
  // Using the menu gives the app access to the folder.
  const drive = await sharedDrive(google, user);
  await drive.add('bob@example.com');
  const state = { action: 'create', folderId: drive.folderId, userId: user.permissionId };
  await page.goto(`${site.origin}/app/?state=${encodeURIComponent(JSON.stringify(state))}`);
  await app.signIn();
  await expect(app.heading).toHaveText('Create your household');
  await expect(page.getByText('Bob Reed')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose a folder' })).toHaveCount(0);
  await agree(page);
  await expect(app.heading).toHaveText('Rivers household');
  expect(parentOf(google, 'Rivers household').parentId).toBe(drive.folderId);
});

test('somebody who cannot make shared drives uses one of somebody else', async ({
  app,
  google,
  me,
  page,
}) => {
  const drive = await sharedDrive(google, bea(google), { granted: false });
  await drive.add(me.user.email);
  await app.open();
  await app.signIn();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await page.getByRole('button', { name: 'Use a shared drive someone else made' }).click();
  await expect(page.getByRole('link', { name: 'Open shared drives' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Choose a folder' }).click();
  await pickPapers(page);
  await expect(page.getByText('Bea Rivers')).toBeVisible();
  await agree(page);
  await expect(app.heading).toHaveText('Rivers household');
  expect(rolesIn(google, drive.id)).toEqual({
    'bea@example.com': 'full',
    'sam@example.com': 'owner',
  });
});
