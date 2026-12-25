import { expect, test } from '../../support/fixtures.ts';

const RIVERS = {
  name: 'Rivers household',
  pages: [
    { type: 'family.person', title: 'Sam Rivers' },
    { type: 'insurance.home', title: 'Home insurance', files: [{ name: 'Policy.pdf' }] },
  ],
};

test('getting started goes away for good when the person hides it @mobile', async ({
  app,
  me,
  page,
  seed,
}) => {
  await seed(me, RIVERS);
  await app.open();
  await app.signIn();
  const start = page.getByRole('region', { name: 'Getting started' });
  await expect(start.getByText('Add your first record (Done)')).toBeVisible();
  await expect(start.getByText('Add your first file (Done)')).toBeVisible();
  await expect(start.getByRole('link', { name: 'Open Google’s settings' })).toHaveAttribute(
    'href',
    /^https:\/\/myaccount\.google\.com\//,
  );
  await app.axe();
  await start.getByRole('button', { name: /^Mark as done: Turn on 2-Step/ }).click();
  await expect(start.getByText('3 of 5 done')).toBeVisible();
  await expect(start.getByRole('listitem').getByRole('link', { name: /Invite/ })).toHaveAttribute(
    'href',
    '#/people',
  );
  await start.getByRole('button', { name: 'Hide this list' }).click();
  await expect(start).toBeHidden();
  // Without a token, so what was hidden can only be known from this device.
  await page.reload();
  await expect(page.getByRole('link', { name: 'Family 1 record' })).toBeVisible();
  await expect(start).toBeHidden();
});

test('a partial member sees what is shared with them @mobile', async ({ app, me, page, seed }) => {
  await seed(me, RIVERS, { as: 'partial-view' });
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  await expect(page.getByRole('region', { name: 'Categories' }).getByRole('link')).toHaveText([
    /^Family/,
    /^Insurance/,
  ]);
  await expect(page.getByRole('region', { name: 'Getting started' })).toBeHidden();
  await app.axe();
});
