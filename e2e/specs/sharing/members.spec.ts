import type { VaultSpec } from '@deedbox/app/test/seed.ts';
import type { FakeGoogle, FakeUser } from '@deedbox/fake-google';
import { expect, test } from '../../support/fixtures.ts';
import { pick } from './joinInvite.ts';

const household: VaultSpec = {
  name: 'Rivers household',
  pages: [
    {
      id: 'tax',
      type: 'taxes.year',
      title: 'Taxes 2026',
      files: [{ name: 'Wage statement.pdf' }],
    },
    { id: 'will', type: 'legal.will', title: 'Last will', files: [{ name: 'Will.pdf' }] },
    { id: 'pat', type: 'family.person', title: 'Pat Rivers', files: [{ name: 'Passport.pdf' }] },
  ],
};

/** The link in the last email of Google to this address. */
function linkFor(google: FakeGoogle, email: string): string {
  const mail = google.outbox.findLast(({ to }) => to === email);
  const link = /#(\/join\/\S+)/.exec(mail?.message ?? '')?.[1];
  if (!link) throw new Error(`no invitation for ${email}`);
  return link;
}

/** What somebody does in Google Drive itself. */
async function inDrive(
  google: FakeGoogle,
  by: FakeUser,
  path: string,
  method: string,
  body: object,
) {
  const answer = await google.fetchFor(by, ['drive'])(
    `https://www.googleapis.com/drive/v3/files/${path}?supportsAllDrives=true`,
    { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
  );
  if (!answer.ok) throw new Error(await answer.text());
}
const idOf = (google: FakeGoogle, name: string) =>
  [...google.files.values()].find((file) => file.name === name && !file.trashed)?.id ?? '';
const reaches = async (google: FakeGoogle, who: FakeUser, name: string) =>
  (
    await google.fetchFor(who, ['drive'])(
      `https://www.googleapis.com/drive/v3/files/${idOf(google, name)}?supportsAllDrives=true`,
    )
  ).ok;

test('Invite family and an accountant @report @mobile', async ({
  advance,
  allowErrors,
  app,
  chapter,
  cut,
  google,
  me,
  page,
  person,
  picture,
  seed,
}) => {
  test.setTimeout(180_000);
  // Google ends access only for accounts of an organisation, and says so when it is asked.
  allowErrors(/status of 403/);
  await seed(me, household);
  const pat = await person('pat@example.com');
  const cpa = await person('cleo@example.com');
  const members = page.getByRole('region', { name: 'Members' });
  const row = (name: string) => members.getByRole('listitem').filter({ hasText: name });
  const dialog = page.getByRole('dialog');
  await app.open('/');
  await app.signIn();

  await chapter('Open People', async () => {
    await app.goto('/people');
    await expect(app.heading).toHaveText('People');
    await expect(members).toContainText('Only you have access so far.');
    await app.axe();
  });

  await chapter('Invite a partner to everything', async () => {
    await members.getByRole('button', { name: 'Invite' }).click();
    await dialog.getByLabel('Email address').fill(pat.user.email);
    await expect(dialog.getByRole('radio', { name: /^Full/ })).toBeChecked();
    await dialog.getByRole('combobox', { name: 'Their record' }).fill('Pat');
    await page.keyboard.press('Enter');
    await app.axe();
    await picture('invite-partner', { docs: 'invite-full', of: dialog });
    await dialog.getByRole('button', { name: 'Send invitation' }).click();
    await expect(dialog.getByRole('heading', { name: 'Invitation sent' })).toBeVisible();
    await app.axe();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(row(pat.user.email)).toContainText('The whole household');
    await expect(row(pat.user.email).getByRole('link')).toHaveText('Record: Pat Rivers');
  });

  await chapter(
    'The partner joins and adds a document',
    async () => {
      await pat.app.open(linkFor(google, pat.user.email));
      await pat.app.signIn();
      await cut(async () => {
        await pick(pat.page, pat.page.getByRole('button', { name: 'Choose the invitation' }));
        await pick(pat.page, pat.page.getByRole('button', { name: 'Choose the documents' }));
      });
      await expect(pat.app.heading).toHaveText('Rivers household');
      await pat.app.goto('/p/will');
      const main = pat.page.getByRole('main');
      await main.getByRole('link', { name: 'Add files' }).first().click();
      const codicil = {
        name: 'Codicil.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF'),
      };
      await pat.page.getByLabel('Choose files').setInputFiles(codicil);
      // The list of what is shared tells the others of it.
      const list = () =>
        [...google.files.values()].find(({ name }) => name === `${pat.user.permissionId}.json`);
      const added = () => idOf(google, 'Codicil.pdf');
      await expect.poll(added).not.toBe('');
      await expect
        .poll(() => new TextDecoder().decode(list()?.content), { timeout: 15_000 })
        .toContain(added());
      await picture('partner', { page: pat.page });
      await advance(31_000);
      await expect(page.getByText('1 item needs access.')).toBeVisible();
      await pick(page, page.getByRole('button', { name: 'Give access' }));
      await expect(row(pat.user.email)).toContainText('Has access since');
    },
    pat.page,
  );

  await chapter('Invite an accountant to Taxes only', async () => {
    await members.getByRole('button', { name: 'Invite' }).click();
    await dialog.getByLabel('Email address').fill(cpa.user.email);
    await dialog.getByRole('radio', { name: /^Partial/ }).check();
    await dialog.getByRole('combobox', { name: 'What they can see' }).fill('Taxes');
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('list', { name: 'Shared parts' })).toContainText('Taxes');
    await dialog.getByLabel('End date').fill('2027-04-30');
    await app.axe();
    await picture('invite-accountant', { docs: 'invite-partial', of: dialog });
    await dialog.getByRole('button', { name: 'Send invitation' }).click();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(row(cpa.user.email)).toContainText('Taxes (can view)');
    await expect(row(cpa.user.email)).toContainText('Ends after 30 Apr 2027');
  });

  await chapter(
    'The accountant sees the taxes and nothing else',
    async () => {
      await cpa.app.open(linkFor(google, cpa.user.email));
      await cpa.app.signIn();
      const offered = await cut(async () => {
        await pick(cpa.page, cpa.page.getByRole('button', { name: 'Choose the invitation' }));
        return pick(cpa.page, cpa.page.getByRole('button', { name: 'Choose the documents' }));
      });
      expect(offered).toContain('Wage statement.pdf');
      expect(offered).not.toContain('Will.pdf');
      await expect(cpa.app.heading).toHaveText('Rivers household');
      await picture('Home, as the accountant sees it', { docs: 'partial-home', page: cpa.page });
      await cpa.app.goto('/p/tax');
      await expect(cpa.app.heading).toHaveText('Taxes 2026');
      await expect(
        cpa.page.getByRole('main').getByText('Wage statement.pdf').first(),
      ).toBeVisible();
      await picture('A shared record, as the accountant sees it', {
        docs: 'partial-record',
        of: cpa.page.getByRole('main'),
      });
      await cpa.app.goto('/people');
      await expect(cpa.page.getByRole('main')).toContainText('Not shared with you');
      await picture('accountant', { docs: 'not-shared', of: cpa.page.getByRole('main') });
      expect(await reaches(google, cpa.user, 'Will.pdf')).toBe(false);
    },
    cpa.page,
  );

  await chapter('Remove the accountant', async () => {
    await row(cpa.user.email)
      .getByRole('button', { name: /^Actions for/ })
      .click();
    await page.getByRole('menuitem', { name: 'Remove' }).click();
    await expect(dialog).toContainText('Their access in Google Drive ends at once.');
    await app.axe();
    await picture('remove', { docs: 'remove', of: dialog });
    await dialog.getByRole('button', { name: 'Remove' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row(cpa.user.email)).toHaveCount(0);
    expect(await reaches(google, cpa.user, 'Wage statement.pdf')).toBe(false);
  });

  await chapter('Find what was shared outside Deedbox', async () => {
    await app.goto('/');
    google.user('neighbour@example.com', { name: 'Nia Neighbour' });
    await inDrive(google, me.user, `${idOf(google, 'Will.pdf')}/permissions`, 'POST', {
      type: 'user',
      role: 'reader',
      emailAddress: 'neighbour@example.com',
    });
    await advance(31_000);
    const banner = page.getByText('Access to this household was changed outside Deedbox.');
    await expect(banner).toBeVisible();
    await app.axe();
    await page.getByRole('link', { name: 'Review' }).click();
    const findings = page.getByRole('region', { name: 'Shared outside Deedbox' });
    await expect(findings).toContainText(
      'Nia Neighbour (neighbour@example.com) has access to “Will.pdf”',
    );
    await expect(banner).toHaveCount(0);
    await app.axe();
    await picture('outside', { docs: 'outside', of: page.getByRole('main') });
    await findings.getByRole('button', { name: 'End access' }).click();
    await expect(findings).toHaveCount(0);
  });

  await chapter('See it in the activity', async () => {
    await app.goto('/activity');
    const main = page.getByRole('main');
    await expect(main).toContainText('invited pat');
    await expect(main).toContainText('removed cleo');
  });
});

test('access is changed with the keyboard, and ends when its time is up', async ({
  advance,
  allowErrors,
  app,
  google,
  me,
  page,
  person,
  seed,
}) => {
  test.slow();
  // Google ends access only for accounts of an organisation, and says so when it is asked.
  allowErrors(/status of 403/);
  await seed(me, household);
  const cpa = await person('cleo@example.com');
  await app.open('/people?invite=');
  await app.signIn();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Invite somebody' })).toBeVisible();
  await dialog.getByLabel('Email address').focus();
  await page.keyboard.type(cpa.user.email);
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('heading', { name: 'Invitation sent' })).toBeVisible();
  await page.keyboard.press('Escape');
  expect(await reaches(google, cpa.user, 'Will.pdf')).toBe(true);

  const actions = page.getByRole('button', { name: 'Actions for cleo' });
  await actions.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Copy invitation link' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await dialog.getByRole('radio', { name: /^Full/ }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(dialog).toContainText('until they next open Deedbox');
  await page.keyboard.press('Tab');
  const parts = dialog.getByRole('combobox', { name: 'What they can see' });
  await page.keyboard.type('Last will');
  await page.keyboard.press('Enter');
  await expect(parts).toBeFocused();
  await page.keyboard.type('Taxes 2026');
  await page.keyboard.press('Enter');
  await expect(parts).toBeFocused();
  const chosen = dialog.getByRole('list', { name: 'Shared parts' });
  await expect(chosen.getByRole('listitem')).toHaveCount(2);
  await chosen.getByRole('button', { name: 'Leave out Last will' }).focus();
  await page.keyboard.press('Enter');
  await expect(chosen.getByRole('button', { name: 'Leave out Taxes 2026' })).toBeFocused();
  await parts.focus();
  await page.keyboard.type('Last will');
  await page.keyboard.press('Enter');
  await dialog.getByLabel('End date').fill('2027-03-01');
  await page.keyboard.press('Enter');
  await expect(page.getByText('The access of cleo is up to date.')).toBeVisible();
  expect(await reaches(google, cpa.user, 'Will.pdf')).toBe(true);
  expect(await reaches(google, cpa.user, 'Wage statement.pdf')).toBe(true);
  expect(await reaches(google, cpa.user, 'Passport.pdf')).toBe(false);

  await advance(24 * 3_600_000);
  await page.reload();
  await app.signIn();
  await expect(app.heading).toHaveText('People');
  await expect(actions).toHaveCount(0);
  await expect.poll(() => reaches(google, cpa.user, 'Will.pdf')).toBe(false);
});

test('links and files of somebody who is removed are not lost @mobile', async ({
  advance,
  allowErrors,
  app,
  google,
  me,
  page,
  person,
  seed,
}) => {
  test.setTimeout(120_000);
  // Google says so when somebody without an account asks for the copy.
  allowErrors(/status of 40[34]/);
  await seed(me, household);
  await app.open('/people');
  await app.signIn();
  const dialog = page.getByRole('dialog');
  const pat = await person('pat@example.com');
  await page.getByRole('button', { name: 'Invite' }).click();
  await dialog.getByLabel('Email address').fill(pat.user.email);
  await dialog.getByRole('button', { name: 'Send invitation' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();

  await pat.app.open(linkFor(google, pat.user.email));
  await pat.app.signIn();
  await pick(pat.page, pat.page.getByRole('button', { name: 'Choose the invitation' }));
  await pick(pat.page, pat.page.getByRole('button', { name: 'Choose the documents' }));
  await expect(pat.app.heading).toHaveText('Rivers household');
  await pat.app.goto('/p/will');
  await pat.page.getByRole('button', { name: 'Actions for Will.pdf' }).click();
  await pat.page.getByRole('menuitem', { name: 'Share link' }).click();
  const making = pat.page.getByRole('dialog');
  await making.getByRole('radio', { name: /Anyone with the link/ }).check();
  await making.getByRole('button', { name: 'Make link' }).click();
  const url = (await making.getByText(/^https:\/\/drive/).textContent()) ?? '';
  const visit = async () => (await google.handle(new Request(url))).status;
  expect(await visit()).toBe(200);

  await advance(31_000);
  // The question counts the links when it opens, so this device has to know of it by then.
  await app.goto('/links');
  await expect(page.getByRole('main')).toContainText('Will.pdf');
  await app.goto('/people');
  const actions = page.getByRole('button', { name: /^Actions for pat/ });
  await actions.click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  await expect(dialog).toContainText('1 share link that they made goes on working');
  await app.axe();
  await dialog.getByRole('button', { name: 'Remove' }).click();
  await expect(actions).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Members' }).getByRole('list')).toBeFocused();
  expect(await visit()).toBe(200);

  // The message at the top still leads to the copy, and then the link ends.
  await pick(page, page.getByRole('button', { name: 'Give access' }));
  await expect.poll(visit).not.toBe(200);
  await app.goto('/links');
  await expect(page.getByRole('main')).toContainText('No active links');
});

test('a folder with limited access is flagged and can be accepted', async ({
  app,
  google,
  me,
  page,
  seed,
}) => {
  await seed(me, household);
  await inDrive(google, me.user, idOf(google, 'Last will'), 'PATCH', {
    inheritedPermissionsDisabled: true,
  });
  await app.open('/people');
  await app.signIn();
  const findings = page.getByRole('region', { name: 'Shared outside Deedbox' });
  await expect(findings).toContainText('Limited access is switched on for “Last will”');
  await findings.getByRole('button', { name: 'Accept' }).click();
  await expect(findings).toHaveCount(0);
  await page.reload();
  await app.signIn();
  await expect(page.getByRole('region', { name: 'Members' })).toBeVisible();
  await expect(findings).toHaveCount(0);
});
