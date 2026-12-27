import { expect, test } from '../../support/fixtures.ts';

test('Keep a record @report @mobile', async ({
  app,
  chapter,
  google,
  me,
  page,
  picture,
  record,
  seed,
}) => {
  // Ten chapters take their time when they are recorded.
  test.slow();
  await seed(me, {
    name: 'Rivers household',
    pages: [
      {
        type: 'insurance.home',
        title: 'Mill Lane home policy',
        fields: { insurer: 'Harbour Mutual', renewalDate: '2027-06-01' },
      },
      {
        type: 'insurance.vehicle',
        title: 'Blue van',
        fields: { insurer: 'Harbour Mutual', renewalDate: '2027-09-14' },
      },
      {
        type: 'insurance.travel',
        title: 'Family travel cover',
        fields: { insurer: 'Wayfare' },
      },
    ],
  });
  const folderNames = () =>
    [...google.files.values()].filter(({ trashed }) => !trashed).map(({ name }) => name);
  const actions = page.getByRole('button', { name: 'Record actions' });
  const act = async (name: string) => {
    await actions.click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  };
  const details = page.getByRole('region', { name: 'Details', exact: true });
  const saved = page.getByRole('main').getByText('Saved', { exact: true });

  await chapter('Create a car policy', async () => {
    await app.open('/c/insurance');
    await app.signIn();
    await expect(app.heading).toHaveText('Insurance');
    await expect(page.getByRole('link', { name: /Mill Lane home policy/ })).toBeVisible();
    await picture('Insurance', { docs: 'insurance' });
    await page.getByRole('button', { name: 'New record' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Vehicle insurance' }).click();
    await dialog.getByLabel('Name').fill('Family car policy');
    await picture('A new record', { docs: 'new-record', of: dialog });
    await dialog.getByRole('button', { name: 'Create record' }).click();
    await expect(app.heading).toHaveText('Family car policy');
    expect(folderNames()).toContain('Family car policy');
  });

  await chapter('Fill in the details', async () => {
    await details.getByLabel('Insurer').fill('Northwind Insurance');
    await details.getByLabel('Policy number').fill('NW-4471-2093');
    await details.getByLabel('Vehicle', { exact: true }).fill('Hatchback, grey');
    await details.getByLabel('Renewal date').fill('2027-11-30');
    const premium = details.getByRole('group', { name: 'Premium' });
    await premium.getByLabel('Amount').fill('about a thousand');
    await details.getByRole('button', { name: 'Done' }).click();
    await expect(premium.getByRole('alert')).toContainText('Enter a number');
    await expect(premium.getByLabel('Amount')).toBeFocused();
    await premium.getByLabel('Amount').fill('1,048.20');
    await expect(premium.getByRole('combobox', { name: 'Currency' })).toHaveValue('GBP');
    await details.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByText('5 details changed.')).toBeVisible();
    await expect(details.getByRole('button', { name: 'Edit details' })).toBeFocused();
    await expect(details.getByText('30 Nov 2027')).toBeVisible();
    await expect(details.getByText('£1,048.20')).toBeVisible();
    await expect(saved).toBeVisible();
  });

  await chapter('Show the hidden policy number', async () => {
    await expect(page.getByText('NW-4471-2093')).toBeHidden();
    await details.getByRole('button', { name: 'Show Policy number' }).click();
    await expect(details.getByText('NW-4471-2093')).toBeVisible();
    await picture('Policy number shown', { docs: 'details', of: details });
    await details.getByRole('button', { name: 'Hide Policy number' }).click();
    await expect(page.getByText('NW-4471-2093')).toBeHidden();
  });

  await chapter('Add a note', async () => {
    await page.getByRole('textbox', { name: 'Notes' }).fill('Ask about the no-claims discount.');
    await page.getByRole('textbox', { name: 'Notes' }).blur();
    await expect(page.getByText('Notes changed.')).toBeVisible();
    await expect(saved).toBeVisible();
    await app.axe();
  });

  await chapter('Rename it', async () => {
    await act('Rename');
    await page.getByRole('dialog').getByLabel('Name').fill('Grey hatchback');
    await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click();
    await expect(app.heading).toHaveText('Grey hatchback');
    await expect(page).toHaveTitle(/Grey hatchback/);
    await expect.poll(folderNames).toContain('Grey hatchback');
    expect(folderNames()).not.toContain('Family car policy');
  });

  await chapter('Put the records in order', async () => {
    await page.getByRole('main').getByRole('link', { name: 'Insurance', exact: true }).click();
    await page.getByRole('button', { name: 'Reorder' }).click();
    const list = page.getByRole('list', { name: 'Order of Vehicle insurance' });
    await expect(list.getByRole('listitem')).toHaveText(['Blue van', 'Grey hatchback']);
    await page.getByRole('button', { name: 'Move Grey hatchback up' }).press('Enter');
    await expect(list.getByRole('listitem')).toHaveText(['Grey hatchback', 'Blue van']);
    await picture('Reordering', { docs: 'reorder', of: page.getByRole('main') });
    await page.getByRole('main').getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('link', { name: /Grey hatchback|Blue van/ })).toHaveText([
      /Grey hatchback/,
      /Blue van/,
    ]);
    await page.getByRole('button', { name: 'List' }).click();
    await expect(page.getByRole('button', { name: 'List' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await app.axe();
  });

  await chapter('Change its type', async () => {
    await page.getByRole('link', { name: /Grey hatchback/ }).click();
    await expect(app.heading).toHaveText('Grey hatchback');
    await act('Change type');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox', { name: 'New type' }).fill('travel');
    await dialog.getByRole('option', { name: /Travel insurance/ }).click();
    await expect(dialog.getByText('They stay in the record under Other details')).toBeVisible();
    await expect(dialog.getByText('Vehicle', { exact: true })).toBeVisible();
    await picture('What moves to Other details', { docs: 'change-type', of: dialog });
    await dialog.getByRole('button', { name: 'Change type' }).click();
    await expect(page.getByText('This is now: Travel insurance.')).toBeVisible();
    await expect(details.getByRole('heading', { name: 'Other details' })).toBeVisible();
    await expect(details.getByText('Hatchback, grey')).toBeVisible();
    await page.getByRole('status').getByRole('button', { name: 'Undo' }).last().click();
    await expect(details.getByRole('heading', { name: 'Other details' })).toBeHidden();
  });

  await chapter('Archive it and bring it back', async () => {
    await act('Archive');
    await expect(page.getByText('This record is archived.')).toBeVisible();
    await page.getByRole('main').getByRole('button', { name: 'Restore' }).click();
    await expect(page.getByText('This record is archived.')).toBeHidden();
  });

  await chapter('Delete it, and change your mind', async () => {
    await act('Delete');
    const dialog = page.getByRole('dialog', { name: 'Delete “Grey hatchback”?' });
    await expect(dialog).toContainText('Drive deletes them for good after about 30 days');
    await dialog.getByRole('button', { name: 'Move to trash' }).click();
    await expect(app.heading).toHaveText('Insurance');
    await expect(page.getByRole('link', { name: /Grey hatchback/ })).toBeHidden();
    expect(folderNames()).not.toContain('Grey hatchback');
    const toast = page.getByRole('status').filter({ hasText: 'is in the trash' });
    await expect(toast).toBeVisible();
    await picture('The record is in the trash');
    if (record) await page.waitForTimeout(2000);
    await toast.getByRole('button', { name: 'Undo' }).last().click();
    await expect(app.heading).toHaveText('Grey hatchback');
    expect(folderNames()).toContain('Grey hatchback');
  });
});
