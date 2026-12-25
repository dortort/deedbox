import { expect, test } from '../../support/fixtures.ts';

const HOUSEHOLD = {
  name: 'Rivers household',
  pages: [
    { type: 'legal.will', title: 'Last will', id: 'will', files: [{ name: 'Will.pdf' }] },
    { type: 'family.person', title: 'Pat Rivers', files: [{ name: 'Passport.pdf' }] },
  ],
};
/** What Google Drive adds to the address for its Open with menu. */
function stateFor(ids: string[]): string {
  const state = { action: 'open', ids, resourceKeys: {}, userId: '1234567' };
  return `?state=${encodeURIComponent(JSON.stringify(state))}`;
}

test('Open with in Drive leads to the file or its record', async ({
  app,
  google,
  me,
  page,
  seed,
}) => {
  await seed(me, HOUSEHOLD);
  const idOf = (name: string) =>
    [...google.files.values()].find((file) => file.name === name)?.id ?? '';
  await app.open();
  const url = `${new URL(page.url()).origin}/app/`;

  await page.goto(url + stateFor([idOf('Will.pdf')]));
  await app.signIn();
  await expect(app.heading).toHaveText('Will.pdf');
  expect(new URL(page.url()).search).toBe('');

  // Now with a household on the device, which opens before there is a token.
  await page.goto(url + stateFor([idOf('Will.pdf'), idOf('Last will')]));
  await app.google(page.getByRole('button', { name: 'Reconnect' }));
  await expect(app.heading).toHaveText('Last will');

  await app.goto('/open');
  await expect(app.heading).toHaveText('Nothing to open');
});

test('Open with as somebody else explains it and can change the account', async ({
  app,
  google,
  me,
  page,
  person,
  seed,
}) => {
  const ann = await person('ann@example.com');
  await seed(ann, HOUSEHOLD);
  const id = [...google.files.values()].find(({ name }) => name === 'Will.pdf')?.id ?? '';
  await app.open();
  await page.goto(`${new URL(page.url()).origin}/app/${stateFor([id])}`);
  await app.signIn({ as: me.user.email });
  await expect(app.heading).toHaveText('Deedbox cannot open these files');
  await expect(page.getByRole('main')).toContainText(me.user.email);
  await app.axe();
  const change = page.getByRole('button', { name: 'Sign in with another account' });
  await app.google(change, { as: ann.user.email });
  await expect(app.heading).toHaveText('Will.pdf');
});
