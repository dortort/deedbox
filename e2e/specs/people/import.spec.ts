import { expect, test } from '../../support/fixtures.ts';

const HOUSEHOLD = {
  name: 'Rivers household',
  pages: [
    {
      id: 'priya',
      type: 'contacts.person',
      title: 'Priya Nair',
      fields: { email: 'priya@example.com', phone: '01632 960 111' },
    },
  ],
};

const CARDS = [
  'BEGIN:VCARD',
  'VERSION:3.0',
  'FN:Priya Nair',
  'EMAIL:priya@example.com',
  'END:VCARD',
  'BEGIN:VCARD',
  'VERSION:2.1',
  'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Garc=C3=ADa;Lola',
  'TEL;WORK:01632 960 222',
  'TEL;CELL:07700 900 333',
  'TITLE:Physiotherapist',
  'END:VCARD',
  'BEGIN:VCARD',
  'VERSION:4.0',
  'KIND:org',
  'FN:Harbour Dental',
  'TEL;VALUE=uri:tel:+44-1632-960444',
  'END:VCARD',
].join('\r\n');

test('contacts come in from a vCard file, without those already there @mobile', async ({
  app,
  google,
  me,
  page,
  seed,
}) => {
  await seed(me, HOUSEHOLD);
  await app.open('/c/contacts');
  await app.signIn();
  await page.getByRole('link', { name: 'Import contacts' }).click();
  await expect(app.heading).toHaveText('Import contacts');
  await app.axe();
  const file = { name: 'contacts.vcf', mimeType: 'text/vcard', buffer: Buffer.from(CARDS) };
  await page.getByLabel('Choose vCard files').setInputFiles(file);
  await expect(page.getByRole('heading', { name: '3 contacts found' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Priya Nair' })).not.toBeChecked();
  await expect(page.getByText('Same email as Priya Nair')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Lola García' })).toBeChecked();
  await app.axe();
  await page.getByRole('button', { name: 'Import 2 contacts' }).click();
  await expect(page.getByText('2 contacts imported')).toBeVisible();
  await app.axe();

  const records = () => [...google.files.values()].filter(({ name }) => name === 'page.json');
  await expect.poll(() => records().length).toBe(3);
  const contents = records().map(({ content }) => new TextDecoder().decode(content));
  const lola = contents.find((text) => text.includes('Lola García'));
  expect(lola).toContain('Physiotherapist');
  expect(lola).toContain('07700 900 333');

  await page.getByRole('button', { name: 'Import more' }).click();
  await page.getByLabel('Choose vCard files').setInputFiles(file);
  await expect(page.getByText(/^Same (name|phone) as/)).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Import 0 contacts' })).toBeDisabled();
});

test('a message of the app leaves the import button free @mobile', async ({
  app,
  me,
  page,
  seed,
}) => {
  await seed(me, HOUSEHOLD);
  await app.open('/p/priya');
  await app.signIn();
  await page
    .getByRole('main')
    .getByRole('button', { name: /more|actions/i })
    .first()
    .click();
  await page.getByRole('menuitem', { name: 'Move to Family' }).click();
  const message = page.getByText(/^Priya Nair is now a family member/);
  await expect(message).toBeVisible();
  await page.evaluate(() => (location.hash = '#/contacts/import'));
  const names = Array.from({ length: 12 }, (_, i) => `BEGIN:VCARD\nFN:Person ${i}\nEND:VCARD\n`);
  const buffer = Buffer.from(names.join(''));
  await page
    .getByLabel('Choose vCard files')
    .setInputFiles({ name: 'contacts.vcf', mimeType: 'text/vcard', buffer });
  const button = page.getByRole('button', { name: 'Import 12 contacts' });
  await expect(button).toBeInViewport();
  const [above, below] = await Promise.all([message.boundingBox(), button.boundingBox()]);
  expect((above?.y ?? 0) + (above?.height ?? 0)).toBeLessThan(below?.y ?? 0);
  await button.click();
  await expect(page.getByText('12 contacts imported')).toBeVisible();
});
