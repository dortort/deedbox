import type { FakeGoogle } from '@deedbox/fake-google';
import { expect, test } from '../../support/fixtures.ts';

const childrenOf = (google: FakeGoogle, id: string | undefined) =>
  [...google.files.values()].filter(({ parents, trashed }) => !trashed && parents[0] === id);

test('Set up a household @report @mobile @smoke', async ({
  app,
  chapter,
  google,
  page,
  picture,
  site,
}) => {
  await chapter('Start from the homepage', async () => {
    await page.goto(site.origin);
    await picture('Homepage');
    await page.getByRole('link', { name: 'Open Deedbox' }).first().click();
    await expect(app.heading).toHaveText('Your household’s records, in your own Drive');
    const asked = page.getByRole('region', { name: 'Google will ask you to let Deedbox:' });
    await expect(asked.getByRole('listitem')).toHaveText([
      /files that Deedbox makes or you pick/,
      /its own settings/,
      /“New” and “Open with” menus/,
    ]);
    await expect(asked.getByRole('link')).toHaveAttribute('href', '/privacy/');
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
    await picture('Before signing in', { docs: 'sign-in' });
  });

  await chapter('Sign in with Google', async () => {
    await app.signIn();
    await expect(app.heading).toHaveText('Create your household');
    await expect(app.heading).toBeFocused();
    await picture('Name the household', { docs: 'create-household', of: page.getByRole('main') });
  });

  await chapter('Create the household', async () => {
    await expect(page.getByLabel('Household name')).toHaveValue('Rivers household');
    await page.getByRole('button', { name: 'Create household' }).click();
    await expect(app.heading).toHaveText('Rivers household');
    await expect(page.getByRole('link', { name: 'Open the folder in Google Drive' })).toBeVisible();
  });

  const root = [...google.files.values()].find(({ name }) => name === 'Rivers household');
  const names = childrenOf(google, root?.id).map(({ name }) => name);
  expect(names.toSorted()).toEqual([
    'Business',
    'Contacts',
    'Employment',
    'Family',
    'Family Resources',
    'Finance',
    'Inbox',
    'Insurance',
    'Legal',
    'Passwords',
    'Property',
    'Taxes',
    '_system',
    'vault.json',
  ]);

  await chapter('Come back later', async () => {
    // Without a token, so the household can only come from this device.
    await page.reload();
    await expect(app.heading).toHaveText('Rivers household');
    await expect(page.getByText('Google has ended this session.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reconnect' })).toBeVisible();
    await picture('The session has ended', { docs: 'reconnect' });
  });

  await chapter('Reconnect', async () => {
    await app.google(page.getByRole('button', { name: 'Reconnect' }));
    await expect(page.getByText('Google has ended this session.')).toBeHidden();
  });
});
