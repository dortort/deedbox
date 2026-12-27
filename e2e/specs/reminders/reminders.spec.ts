import { expect, test } from '../../support/fixtures.ts';

const RIVERS = {
  name: 'Rivers household',
  pages: [
    { type: 'family.person', title: 'Sam Rivers', id: 'sam' },
    { type: 'property.real-estate', title: '12 Mill Lane', id: 'home' },
  ],
};

test('a date brings a reminder, and others can be added, done and undone @mobile @docs', async ({
  app,
  chapter,
  me,
  page,
  picture,
  seed,
}) => {
  await seed(me, RIVERS);
  await app.open('/p/sam');
  await app.signIn();
  await expect(app.heading).toHaveText('Sam Rivers');
  const section = page.getByRole('region', { name: 'Reminders', exact: true });
  const details = page.getByRole('region', { name: 'Details', exact: true });
  await expect(section.getByText(/^Add one for something to do/)).toBeVisible();

  await chapter('The expiry date of a passport brings a reminder', async () => {
    await details.getByRole('button', { name: 'Add details' }).click();
    await details.getByLabel('Passport expires').fill('2027-03-05');
    await details.getByRole('button', { name: 'Done' }).click();
    await expect(section.getByText('Renew passport')).toBeVisible();
    await expect(section.getByText('5 Mar 2027 · in 4 days')).toBeVisible();
    await expect(section.getByText('Automatic')).toBeVisible();
    await picture('An automatic reminder on a record', { docs: 'automatic', of: section });
    await app.axe();
  });

  await chapter('It follows the date', async () => {
    await details.getByRole('button', { name: 'Edit details' }).click();
    await details.getByLabel('Passport expires').fill('2027-03-20');
    await details.getByRole('button', { name: 'Done' }).click();
    await expect(section.getByText('20 Mar 2027')).toBeVisible();
    await expect(section.getByRole('listitem')).toHaveCount(1);
  });

  await chapter('One that repeats is added for another record', async () => {
    await app.goto('/reminders');
    await expect(app.heading).toHaveText('Reminders');
    await page.getByRole('button', { name: 'New reminder' }).click();
    const dialog = page.getByRole('dialog', { name: 'New reminder' });
    await dialog.getByLabel('What to remember').fill('Test the smoke alarms');
    await dialog.getByRole('combobox', { name: 'Record' }).fill('mill');
    await dialog.getByRole('option', { name: /12 Mill Lane/ }).click();
    await dialog.getByLabel('Date', { exact: true }).fill('2027-02-28');
    await dialog.getByLabel('Repeat').selectOption({ label: 'Every month' });
    await picture('A new reminder that repeats', { docs: 'new', of: dialog });
    await app.axe();
    await dialog.getByRole('button', { name: 'Add reminder' }).click();
    await expect(dialog).toBeHidden();
    const overdue = page.getByRole('region', { name: 'Overdue' });
    await expect(overdue.getByText('28 Feb 2027 · yesterday · Every month')).toBeVisible();
    await expect(overdue.getByRole('link', { name: '12 Mill Lane' })).toBeVisible();
    const soon = page.getByRole('region', { name: 'Next 30 days' });
    await expect(soon.getByText('Renew passport')).toBeVisible();
    await picture('Reminders by date', { docs: 'list', of: page.getByRole('main') });
    await app.axe();
  });

  await chapter('Done moves it to the next month, and Undo takes that back', async () => {
    const soon = page.getByRole('region', { name: 'Next 30 days' });
    const done = page.getByRole('button', { name: 'Mark as done: Test the smoke alarms' });
    await done.press('Enter');
    await expect(soon.getByText('28 Mar 2027 · in 4 weeks · Every month')).toBeVisible();
    await expect(done).toBeFocused();
    const told = page.getByRole('status').filter({ hasText: 'Next on 28 Mar 2027' });
    await told.getByRole('button', { name: 'Undo' }).last().click();
    await expect(
      page.getByRole('region', { name: 'Overdue' }).getByText('Test the smoke alarms'),
    ).toBeVisible();
  });

  await chapter('Home counts what needs attention, also after a reload', async () => {
    await app.goto('/?tab=reminders');
    await expect(page.getByRole('tab', { name: 'Reminders 1' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('tab', { name: 'Reminders 1' })).toBeVisible();
    await page.getByRole('button', { name: 'Mark as done: Test the smoke alarms' }).click();
    await expect(page.getByRole('tab', { name: 'Reminders', exact: true })).toBeVisible();
  });
});

test('a member who may only read cannot add a reminder @mobile', async ({
  app,
  me,
  page,
  seed,
}) => {
  await seed(me, RIVERS, { as: 'partial-view' });
  await app.open('/reminders');
  await app.signIn();
  await expect(page.getByText('No reminders yet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New reminder' })).toBeHidden();
  await app.axe();
});
