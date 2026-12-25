import { readFile } from 'node:fs/promises';
import { readPdf } from '@deedbox/app/test/pdf.ts';
import { sharedDrive } from '@deedbox/app/test/sharedDrive.ts';
import { expect, test } from '../../support/fixtures.ts';
import { pick } from './joinInvite.ts';

test('somebody named for later gets a shared drive now, with a hand in Google Drive @mobile', async ({
  advance,
  allowErrors,
  google,
  person,
  site,
}) => {
  test.setTimeout(180_000);
  // Deedbox may not change the members of a drive that was never picked.
  allowErrors(/status of 403/);
  const bea = google.user('bea@example.com', { name: 'Bea Rivers', canCreateDrives: true });
  const cleo = google.user('cleo@example.com', { name: 'Cleo Rivers' });
  const { app, page } = await person(bea.email);
  const drive = await sharedDrive(google, bea);
  const state = { action: 'create', folderId: drive.folderId, userId: bea.permissionId };
  await page.goto(`${site.origin}/app/?state=${encodeURIComponent(JSON.stringify(state))}`);
  await app.signIn();
  await page.getByRole('checkbox', { name: /used only for Deedbox/ }).check();
  await page.getByRole('button', { name: 'Create household' }).click();
  await expect(app.heading).toHaveText('Rivers household');

  await app.goto('/legacy');
  await page.getByRole('button', { name: 'Name somebody' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Cleo Rivers');
  await dialog.getByRole('textbox', { name: 'Email address' }).fill(cleo.email);
  await dialog.getByRole('button', { name: 'Save' }).click();
  const setup = page.getByRole('region', { name: 'Give them access' });
  await setup.getByRole('link', { name: 'Open People' }).click();

  await expect(app.heading).toHaveText('People');
  const row = page
    .getByRole('region', { name: 'Members' })
    .getByRole('listitem')
    .filter({ hasText: cleo.email });
  await expect(row).toContainText('No access yet');
  await app.axe();
  await row.getByRole('button', { name: 'Actions for Cleo Rivers' }).click();
  await page.getByRole('menuitem', { name: 'Invite' }).click();
  await expect(dialog.getByLabel('Email address')).toHaveValue(cleo.email);
  await expect(dialog).toContainText('a member of the whole shared drive');
  await dialog.getByRole('button', { name: 'Send invitation' }).click();
  await expect(dialog).toContainText('Add them in Google Drive');
  await expect(dialog.getByRole('link', { name: 'Open Google Drive' })).toHaveAttribute(
    'href',
    `https://drive.google.com/drive/folders/${drive.id}`,
  );
  const link = await dialog.getByRole('textbox', { name: 'Invitation link' }).inputValue();
  await app.axe();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(row).toContainText('Waiting');

  await drive.add(cleo.email);
  await advance(31_000);
  await expect(row).toContainText('Full');
  await expect(row).not.toContainText('Waiting');

  await row.getByRole('link', { name: 'Named in Legacy access' }).click();
  await expect(app.heading).toHaveText('Legacy access');
  const who = page.getByRole('region', { name: 'Who it is for' });
  await expect(who).toContainText('Has full access');
  for (const box of await setup.getByRole('checkbox').all()) await box.check();
  await setup.getByRole('button', { name: 'I have set this up' }).click();
  await expect(setup).toContainText('that this is set up.');
  await expect(setup).not.toContainText('does not have Full access');
  await app.axe();
  const downloading = page.waitForEvent('download', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Make the kit' }).click();
  const { pages } = await readPdf(new Blob([await readFile(await (await downloading).path())]));
  const text = pages.map((one) => one.text.replaceAll(/\s+/g, ' ')).join(' ');
  expect(text).toContain('Cleo Rivers has access to the household already.');
  expect(text).toContain('Under Shared drives, look for the folder');

  const other = await person(cleo.email);
  await other.app.open(link.slice(link.indexOf('#') + 1));
  await other.app.signIn();
  await pick(other.page, other.page.getByRole('button', { name: 'Choose the invitation' }));
  await pick(other.page, other.page.getByRole('button', { name: 'Choose the documents' }));
  await expect(other.app.heading).toHaveText('Rivers household');
  await other.app.goto('/legacy');
  await expect(other.page.getByRole('main')).toContainText('Only the owner');
});
