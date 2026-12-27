import { expect, test } from '../../support/fixtures.ts';

const PAGES = [{ type: 'family.person', title: 'Ann Rivers' }];

test('creates a second household, switches between them and opens the last one again @mobile @docs', async ({
  app,
  chapter,
  me,
  page,
  picture,
  seed,
}) => {
  await seed(me, { name: 'Rivers household', pages: PAGES });

  const dialog = page.getByRole('dialog', { name: 'Switch household' });
  const openSwitcher = async () => {
    const menu = await app.openMenu();
    await menu.getByRole('menuitem', { name: 'Switch household' }).click();
    await expect(dialog.getByRole('button', { name: 'Rivers household' })).toBeVisible();
    await expect(dialog.getByText('Looking for your households')).toHaveCount(0);
  };
  await chapter('Open the list of households from the menu with your name', async () => {
    await app.open();
    await app.signIn();
    await expect(app.heading).toHaveText('Rivers household');
    await openSwitcher();
    await expect(dialog.getByRole('button', { name: 'Rivers household' })).toHaveAccessibleName(
      /Owner Open now/,
    );
    await picture('Switch household with one household', { docs: 'switch', of: dialog });
    await app.axe();
  });

  await chapter('Create a second household, which starts empty', async () => {
    await dialog.getByRole('button', { name: 'Create a new household' }).click();
    await expect(app.heading).toHaveText('Create your household');
    await expect(app.heading).toBeFocused();
    const name = page.getByLabel('Household name');
    await expect(name).toHaveValue('');
    await name.fill('Lake house');
    await page.getByRole('button', { name: 'Create household' }).click();
    await expect(app.heading).toHaveText('Lake house');
    await app.goto('/c/family');
    await expect(page.getByText('Ann Rivers')).toHaveCount(0);
  });

  await chapter('Switch back to the first household', async () => {
    await openSwitcher();
    const other = dialog.getByRole('button', { name: 'Rivers household' });
    await expect(other).toHaveAccessibleName(/Owner, last opened/);
    await picture('Switch household with two households', { docs: 'two', of: dialog });
    await other.press('Enter');
    await expect(app.heading).toHaveText('Rivers household');
    await expect(dialog).toHaveCount(0);
    await app.goto('/c/family');
    await expect(page.getByRole('link', { name: 'Ann Rivers' })).toBeVisible();
  });

  await chapter('Deedbox opens the household you used last', async () => {
    await app.open();
    await expect(app.heading).toHaveText('Rivers household');
  });
});

test('leaves a household, which then stays away @mobile', async ({
  app,
  google,
  me,
  page,
  seed,
}) => {
  await seed(me, { name: 'Lake house' });
  await seed(me, { name: 'Moss household', pages: PAGES }, { as: 'full' });
  await app.open();
  await app.signIn();
  await page.getByRole('main').getByRole('button', { name: 'Moss household' }).click();
  await expect(app.heading).toHaveText('Moss household');

  await app.goto('/settings');
  await page.getByRole('button', { name: 'Leave household' }).click();
  const dialog = page.getByRole('dialog', { name: 'Leave “Moss household”?' });
  await expect(dialog.getByText(/Everybody else keeps all records/)).toBeVisible();
  await app.axe();
  await dialog.getByRole('button', { name: 'Leave household' }).click();
  await expect(app.heading).toHaveText('Choose a household');
  await expect(page.getByText('You have left the household.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: /household$/ })).toHaveText([
    'Create a new household',
  ]);

  await page.getByRole('main').getByRole('button', { name: 'Lake house' }).click();
  await expect(app.heading).toHaveText('Lake house');
  const menu = await app.openMenu();
  await menu.getByRole('menuitem', { name: 'Switch household' }).click();
  const list = page.getByRole('dialog', { name: 'Switch household' });
  await expect(list.getByText('Looking for your households')).toHaveCount(0);
  await expect(list.getByRole('listitem')).toHaveCount(1);
  const root = [...google.files.values()].find(({ name }) => name === 'Moss household');
  expect(root?.trashed).toBe(false);
});
