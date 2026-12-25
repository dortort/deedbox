import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { testFieldLock } from '../../../test/fieldLock.ts';
import { addFile, memoryVault } from '../../../test/memoryVault.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { ToastHost } from '../../shell/toasts.tsx';
import { Card } from '../../ui/Card.tsx';
import { fieldLock, readAccountNumber, requestUnlock } from '../../vault/fieldLock.ts';
import { createPage } from '../../vault/ops/pages.ts';
import { accountsOf, saveAccount } from '../../vault/ops/accounts.ts';
import AccountsPanel from './AccountsPanel.tsx';

let v: Awaited<ReturnType<typeof memoryVault>>;
const record = () => {
  const found = v.model.pages.value.get('kent');
  if (!found) throw new Error('no page');
  return found;
};
/** As the record screen shows it. */
const Panel = () => (
  <Card title="Service accounts">
    <AccountsPanel vault={v} page={record()} />
  </Card>
);

beforeEach(async () => {
  v = await memoryVault();
  await createPage(v, { id: 'kent', type: 'contacts.company', title: 'Kent Energy' });
});
afterEach(() => {
  closeDialogs();
  fieldLock.value = null;
  requestUnlock.value = null;
});

const show = () =>
  mount(
    <>
      <Panel />
      <DialogHost />
      <ToastHost />
    </>,
  );
const button = (name: string) => page.getByRole('button', { name, exact: true });
const saved = () =>
  saveAccount(v, 'kent', 'a1', {
    name: 'Electricity',
    serviceType: 'Power',
    notes: '',
    number: '99 1234',
  });

it('adds an account, whose number stays covered until it is asked for', async () => {
  show();
  await userEvent.click(button('Add account'));
  const dialog = page.getByRole('dialog', { name: 'Add a service account' });
  await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
  await expect.element(dialog.getByText('Give the account a name.')).toBeVisible();
  await expectAccessible();
  await userEvent.fill(dialog.getByRole('textbox', { name: 'Account name' }), 'Mill Lane');
  await userEvent.fill(dialog.getByRole('textbox', { name: /^Account number/ }), '99 1234');
  await userEvent.keyboard('{Enter}');
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(page.getByRole('heading', { name: 'Mill Lane' })).toBeVisible();
  expect(document.body.textContent).not.toContain('99 1234');
  const [account] = accountsOf(record());
  expect(readAccountNumber(record(), account?.id ?? '')).toMatchObject({ v: '99 1234' });
  await expectAccessible();
});

it('says the service only where the name does not', async () => {
  await saved();
  await saveAccount(v, 'kent', 'a2', { name: 'Gas', serviceType: 'gas', notes: '', number: '' });
  show();
  await expect.element(page.getByText('Power', { exact: true })).toBeVisible();
  await expect.element(page.getByRole('heading', { name: 'Gas' })).toBeVisible();
  expect(page.getByText('gas', { exact: true }).query()).toBeNull();
});

it('edits an account and removes it', async () => {
  await saved();
  show();
  await userEvent.click(button('Actions for Electricity'));
  await userEvent.click(page.getByRole('menuitem', { name: 'Edit' }));
  const name = page.getByRole('textbox', { name: 'Account name' });
  await expect.element(name).toHaveValue('Electricity');
  expect(document.body.textContent).not.toContain('99 1234');
  const inputs = [...document.querySelectorAll('input')].map(({ value }) => value);
  expect(inputs).not.toContain('99 1234');
  await expectAccessible();
  await userEvent.fill(name, 'Gas');
  await userEvent.click(button('Change Account number'));
  const number = page.getByRole('textbox', { name: 'Account number' });
  await expect.element(number).toHaveFocus();
  await userEvent.fill(number, '99 5678');
  await userEvent.click(button('Save'));
  await expect.element(page.getByRole('heading', { name: 'Gas' })).toBeVisible();
  expect(readAccountNumber(record(), 'a1')).toMatchObject({ v: '99 5678' });
  await userEvent.click(button('Actions for Gas'));
  await userEvent.click(page.getByRole('menuitem', { name: 'Remove account' }));
  await userEvent.click(button('Remove account'));
  await expect.element(page.getByRole('heading', { name: 'Gas' })).not.toBeInTheDocument();
  expect(accountsOf(record())).toEqual([]);
});

it('moves chosen files into the folder for bills, and leads to adding one', async () => {
  await saved();
  for (const name of ['May.pdf', 'June.pdf', 'July.pdf', 'August.pdf', 'Contract.pdf']) {
    await addFile(v, 'kent', name);
  }
  show();
  await expect.element(page.getByText('No bills yet')).toBeVisible();
  await userEvent.click(button('Move files here, to Electricity'));
  await userEvent.click(button('Move'));
  await expect.element(page.getByText('Choose at least one file.')).toBeVisible();
  for (const name of ['May.pdf', 'June.pdf', 'July.pdf', 'August.pdf']) {
    await userEvent.click(page.getByRole('checkbox', { name }));
  }
  await expectAccessible();
  await userEvent.click(button('Move'));
  await expect.element(page.getByRole('link', { name: 'August.pdf' })).toBeVisible();
  expect(page.getByRole('link').elements()).toHaveLength(3);
  await userEvent.click(button('Show all 4 bills'));
  await expect.element(page.getByRole('link', { name: 'May.pdf' })).toBeVisible();
  expect(page.getByText('Contract.pdf').query()).toBeNull();

  await userEvent.click(button('Add bill to Electricity'));
  await expect.poll(() => location.hash).toContain('/add?page=kent');
  expect(new URLSearchParams(location.hash.split('?')[1]).get('folder')).toBe(
    accountsOf(record())[0]?.folderId,
  );
});

it('offers to unlock a locked number, and does not change it meanwhile', async () => {
  const [vaultDoc] = v.model.items('vaultdoc');
  await v.docs.edit({ fileId: vaultDoc?.id ?? '' }, (e) => e.set(['locks'], { v: 1, kid: 'k1' }));
  fieldLock.value = testFieldLock();
  await saved();
  fieldLock.value = null;
  const unlock = vi.fn(async () => true);
  requestUnlock.value = unlock;
  show();
  await userEvent.click(button('Unlock'));
  expect(unlock).toHaveBeenCalledOnce();
  await userEvent.click(button('Actions for Electricity'));
  await userEvent.click(page.getByRole('menuitem', { name: 'Edit' }));
  await expect.element(page.getByRole('textbox', { name: /^Account number/ })).toBeDisabled();
  await expectAccessible();
});

it('shows accounts without any buttons to those who can only read', async () => {
  await saved();
  v.makeReadOnly();
  show();
  await expect.element(page.getByRole('heading', { name: 'Electricity' })).toBeVisible();
  expect(button('Add account').query()).toBeNull();
  expect(button('Actions for Electricity').query()).toBeNull();
});
