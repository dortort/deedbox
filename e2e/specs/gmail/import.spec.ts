import { expect, test } from '../../support/fixtures.ts';

const MAILBOX = 'sam.post@gmail.com';
const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.7\n${text}\n%%EOF`);

test('Import from Gmail, with a rule and the email-in address @selfhosted @docs', async ({
  advance,
  allowErrors,
  app,
  google,
  me,
  page,
  picture,
  record,
  seed,
}) => {
  test.setTimeout(record ? 180_000 : 90_000);
  // That is how the app learns that Google has closed the mailbox.
  allowErrors(/status of 401 .*https:\/\/gmail\.googleapis\.com\//);
  await seed(me, { name: 'Rivers household' });
  const mailbox = google.user(MAILBOX);
  const deliver = (
    id: string,
    date: string,
    from: string,
    o: { to?: string; text?: string } = {},
  ) =>
    google.deliverMail(mailbox, {
      id,
      from,
      subject: `About ${id}`,
      date,
      attachments: [
        { filename: `${id}.pdf`, mimeType: 'application/pdf', data: pdf(o.text ?? id) },
      ],
      ...(o.to !== undefined && { to: o.to }),
    });
  const inbox = () =>
    [...google.files.values()]
      .filter((f) => f.appProperties?.['vf.src'] === 'gmail' && !f.trashed)
      .map((f) => f.name);

  deliver('water-bill', '2027-02-10T08:00:00Z', 'Water Works <bills@mail.water.example>');
  deliver('copy-of-bill', '2027-02-11T08:00:00Z', 'Water Works <bills@water.example>', {
    text: 'water-bill',
  });
  deliver('newsletter', '2027-02-12T08:00:00Z', 'News <news@shop.example>');

  await app.open();
  await app.signIn();
  await app.goto('/settings');
  const panel = page.getByRole('main').getByRole('region', { name: 'Import from Gmail' });
  await expect(panel).toContainText('It cannot send, change or delete anything.');
  await picture('Import from Gmail in Settings', { docs: 'settings', of: panel });
  await app.axe();

  // Without the permission there is nothing to set up.
  const connect = panel.getByRole('button', { name: 'Connect a Gmail account' });
  await app.google(connect, { as: MAILBOX, cancel: true });
  await expect(panel.getByRole('alert')).toBeVisible();
  await app.google(connect, { as: MAILBOX });
  const dialog = page.getByRole('dialog', { name: `Import from ${MAILBOX}` });
  await dialog.getByRole('textbox', { name: 'Senders' }).fill('*.water.example');
  await page.setViewportSize({ width: 390, height: 844 });
  await dialog.getByRole('radio', { name: /^Between two dates/ }).check();
  const fields = await Promise.all(
    ['From', 'To'].map((name) => dialog.getByLabel(name, { exact: true }).boundingBox()),
  );
  const [from, to] = fields;
  const senders = await dialog.getByRole('textbox', { name: 'Senders' }).boundingBox();
  expect(to?.y).toBeGreaterThan((from?.y ?? 0) + (from?.height ?? 0));
  expect((to?.x ?? 0) + (to?.width ?? 0)).toBeLessThanOrEqual(
    (senders?.x ?? 0) + (senders?.width ?? 0),
  );
  await dialog.getByRole('radio', { name: /^One year/ }).check();
  await page.setViewportSize({ width: 1280, height: 720 });
  await picture('The rules of a mailbox', { docs: 'rules', of: dialog });
  await app.axe();
  await dialog.getByRole('button', { name: 'Save and import' }).click();

  const account = panel.getByRole('region', { name: MAILBOX });
  const status = account.getByRole('status');
  await expect(status).toContainText('1 document was added.');
  expect(inbox()).toHaveLength(1);
  await account.getByText('What it found').click();
  await expect(account.getByText('Already in your household')).toBeVisible();
  await expect(account.getByText('newsletter')).toBeHidden();
  await picture('What the import found', { docs: 'found', of: account });
  await app.axe();

  // A scanner that is on no list.
  const alias = await account.getByText(/\+deedbox-[a-z2-9]{8}@gmail\.com$/).innerText();
  deliver('scan', '2027-02-28T08:00:00Z', 'scanner@office.example', { to: alias });
  await account.getByRole('button', { name: 'Import now' }).click();
  await expect.poll(inbox).toContain('scan.pdf');
  await expect(status).toContainText('1 document was added.');
  expect(inbox()).toHaveLength(2);

  await account.getByRole('button', { name: 'Import now' }).click();
  await expect(status).toContainText('There were no new documents.');
  expect(inbox()).toHaveLength(2);

  // Google closes the mailbox after an hour, and only a click opens it again.
  await advance(61 * 60_000);
  await app.google(page.getByRole('button', { name: 'Reconnect', exact: true }));
  deliver('late-bill', '2027-03-01T09:30:00Z', 'bills@water.example');
  await app.goto('/');
  const card = page.getByRole('main').getByRole('region', { name: 'Import from Gmail' });
  await expect(card).toBeVisible();
  await picture('Home offers the next import', { docs: 'home', of: card });
  expect(inbox()).toHaveLength(2);
  await app.google(card.getByRole('button', { name: `Import from ${MAILBOX}` }), { as: MAILBOX });
  await expect(page.getByText(`Import from ${MAILBOX}: 1 document was added.`)).toBeVisible();
  expect(inbox()).toContain('late-bill.pdf');
  await expect(card).toBeHidden();
  await page.getByRole('button', { name: 'Go to the Inbox' }).click();
  await expect(page.getByRole('main')).toContainText('scan');
});
