import { expect, test } from '../../support/fixtures.ts';
import type { SeedRole } from '@deedbox/app/test/seed.ts';

const spec = {
  name: 'Rivers household',
  pages: [
    {
      type: 'insurance.vehicle',
      title: 'Family car',
      id: 'car',
      fields: { insurer: 'Harbour Mutual', policyNumber: 'HM-1' },
      notes: 'Ask for Priya.',
    },
  ],
};

for (const as of ['partial-view', 'partial-edit'] satisfies SeedRole[]) {
  test(`${as}: shows a shared record with what this person may do`, async ({
    app,
    me,
    page,
    seed,
  }) => {
    const mayEdit = as === 'partial-edit';
    await seed(me, spec, { as });
    await app.open('/c/insurance');
    await app.signIn();
    await expect(app.heading).toHaveText('Insurance');
    await expect(page.getByRole('button', { name: 'New record' })).toBeHidden();
    await expect(page.getByRole('navigation').getByRole('link', { name: 'Family' })).toBeHidden();
    await page.getByRole('link', { name: 'Family car' }).click();
    await expect(app.heading).toHaveText('Family car');

    const details = page.getByRole('region', { name: 'Details', exact: true });
    await expect(details.getByText('Harbour Mutual')).toBeVisible();
    await expect(page.getByText('View only')).toBeVisible({ visible: !mayEdit });
    await expect(page.getByRole('button', { name: 'Record actions' })).toBeVisible({
      visible: mayEdit,
    });
    const notes = page.getByRole('textbox', { name: 'Notes' });
    if (mayEdit) await expect(notes).toHaveValue('Ask for Priya.');
    else await expect(page.getByText('Ask for Priya.')).toBeVisible();
    await expect(notes).toBeVisible({ visible: mayEdit });
    const edit = details.getByRole('button', { name: 'Edit details' });
    await expect(edit).toBeVisible({ visible: mayEdit });
    await app.axe();
    if (!mayEdit) return;

    await edit.click();
    await details.getByLabel('Insurer').fill('Northwind');
    await details.getByRole('button', { name: 'Done' }).click();
    await expect(details.getByText('Northwind')).toBeVisible();
    await expect(page.getByRole('main').getByText('Saved', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Record actions' }).click();
    await page.getByRole('menuitem', { name: 'Change type' }).click();
    await page.getByRole('combobox', { name: 'New type' }).click();
    // Only a full member can move a record to another category.
    await expect(page.getByRole('option', { name: 'Insurance' }).first()).toBeVisible();
    await expect(page.getByRole('option', { name: /Family/ })).toHaveCount(0);
  });
}

test('an address of nothing says so', async ({ app, me, page, seed }) => {
  await seed(me, spec);
  await app.open('/p/nowhere');
  await app.signIn();
  await expect(app.heading).toHaveText('This record is not here');
  await app.goto('/c/nowhere');
  await expect(app.heading).toHaveText('There is no such category');
  await expect(page).toHaveTitle(/There is no such category/);
});
