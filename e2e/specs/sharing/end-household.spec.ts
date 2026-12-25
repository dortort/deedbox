import type { FakeGoogle, FakeUser } from '@deedbox/fake-google';
import { expect, test } from '../../support/fixtures.ts';
import { pick } from './joinInvite.ts';

const idOf = (google: FakeGoogle, name: string) =>
  [...google.files.values()].find((file) => file.name === name && file.space === 'drive')?.id ?? '';
const canOpen = async (google: FakeGoogle, who: FakeUser, id: string) =>
  (
    await google.fetchFor(who, ['drive'])(
      `https://www.googleapis.com/drive/v3/files/${id}?supportsAllDrives=true`,
    )
  ).ok;

test('delete a household with a link and a member @mobile', async ({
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
  allowErrors(/status of 403/);
  await seed(me, {
    name: 'Rivers household',
    pages: [{ id: 'will', type: 'legal.will', title: 'Last will', files: [{ name: 'Will.pdf' }] }],
  });
  const willId = idOf(google, 'Will.pdf');
  await app.open('/people');
  await app.signIn();
  const dialog = page.getByRole('dialog');

  const pat = await person('pat@example.com');
  await page.getByRole('button', { name: 'Invite' }).click();
  await dialog.getByLabel('Email address').fill(pat.user.email);
  await dialog.getByRole('button', { name: 'Send invitation' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  const mail = google.outbox.findLast(({ to }) => to === pat.user.email);
  await pat.app.open(/#(\/join\/\S+)/.exec(mail?.message ?? '')?.[1] ?? '');
  await pat.app.signIn();
  await pick(pat.page, pat.page.getByRole('button', { name: 'Choose the invitation' }));
  await pick(pat.page, pat.page.getByRole('button', { name: 'Choose the documents' }));
  await expect(pat.app.heading).toHaveText('Rivers household');
  await pat.app.goto('/add?page=will');
  const buffer = Buffer.from('%PDF');
  const codicil = { name: 'Codicil.pdf', mimeType: 'application/pdf', buffer };
  await pat.page.getByLabel('Choose files').setInputFiles(codicil);
  await expect.poll(() => idOf(google, 'Codicil.pdf')).not.toBe('');
  await expect
    .poll(
      () => {
        const list = google.files.get(idOf(google, `${pat.user.permissionId}.json`));
        return new TextDecoder().decode(list?.content);
      },
      { timeout: 15_000 },
    )
    .toContain(idOf(google, 'Codicil.pdf'));
  await advance(31_000);
  await pick(page, page.getByRole('button', { name: 'Give access' }));

  await app.goto('/p/will');
  await page.getByRole('button', { name: 'Actions for Will.pdf' }).click();
  await page.getByRole('menuitem', { name: 'Share link' }).click();
  await dialog.getByRole('radio', { name: /Anyone with the link/ }).check();
  await dialog.getByRole('button', { name: 'Make link' }).click();
  const url = (await dialog.getByText(/^https:\/\/drive/).textContent()) ?? '';
  const copyId = /[\w-]{25,}/.exec(url)?.[0] ?? '';
  const stranger = google.user('stranger@example.com');
  expect(await canOpen(google, stranger, copyId)).toBe(true);
  await page.keyboard.press('Escape');

  // Two that Deedbox did not make, given in Google Drive itself.
  const neighbour = google.user('neighbour@example.com');
  for (const body of [
    { type: 'user', role: 'reader', emailAddress: neighbour.email },
    { type: 'anyone', role: 'reader' },
  ]) {
    const answer = await google.fetchFor(me.user, ['drive'])(
      `https://www.googleapis.com/drive/v3/files/${willId}/permissions`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
    );
    expect(answer.ok).toBe(true);
  }
  expect(await canOpen(google, stranger, willId)).toBe(true);

  await app.goto('/settings');
  await page.getByRole('button', { name: 'Delete household' }).click();
  await expect(dialog).toContainText('nobody else can open the household');
  await expect(dialog).toContainText('until they next open Deedbox');
  await expect(dialog).toContainText('Codicil.pdf, owned by');
  await app.axe();
  await dialog.getByRole('textbox').fill('Rivers household');
  await dialog.getByRole('button', { name: 'Delete household' }).click();
  await expect(app.heading).toHaveText('Create your household', { timeout: 20_000 });

  expect(google.files.get(idOf(google, 'Rivers household'))?.trashed).toBe(true);
  expect(await canOpen(google, stranger, copyId)).toBe(false);
  for (const user of [pat.user, neighbour, stranger]) {
    expect(await canOpen(google, user, willId)).toBe(false);
  }

  await advance(31_000);
  await expect(pat.app.heading).toHaveText('Household not found');
});
