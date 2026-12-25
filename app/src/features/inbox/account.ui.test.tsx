import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { memoryVault } from '../../../test/memoryVault.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import { accept } from '../../inbox/accept.ts';
import type { Decision } from '../../inbox/plan.ts';
import { field, suggestion } from '../../inbox/testing.ts';
import type { Suggestion } from '../../pipeline/types.ts';
import { closeDialogs } from '../../shell/dialogs.tsx';
import { saveAccount } from '../../vault/ops/accounts.ts';
import { createPage } from '../../vault/ops/pages.ts';
import { writeTags } from '../../vault/tags.ts';
import { ReviewForm } from './ReviewForm.tsx';

vi.mock('../../inbox/accept.ts', async (original) => ({
  ...(await original<object>()),
  accept: vi.fn(async () => 'kent'),
}));

const NUMBER = '99 1234 5678';
const BILL: Partial<Suggestion> = {
  docType: 'contacts.bill',
  pageType: 'contacts.company',
  types: [{ id: 'contacts.bill', score: 1 }],
  pageId: 'kent',
  pages: [{ id: 'kent', score: 1 }],
  title: 'Kent Energy, May',
  fields: [
    field('serviceType', 'Electricity'),
    field('accountNumber', NUMBER, { sensitive: true }),
  ],
};

let v: Awaited<ReturnType<typeof memoryVault>>;
beforeEach(async () => {
  vi.clearAllMocks();
  v = await memoryVault();
  await createPage(v, { id: 'kent', type: 'contacts.company', title: 'Kent Energy' });
});
afterEach(closeDialogs);

async function show(said: Partial<Suggestion> = {}): Promise<void> {
  const appProperties = writeTags({ kind: 'file', vault: v.id, status: 'inbox' });
  const inbox = await v.app.drive.createFolder({
    name: 'Inbox',
    parents: [v.id],
    appProperties: writeTags({ kind: 'inbox', vault: v.id }),
  });
  const parents = [inbox.id];
  const item = await v.app.drive.createText({ name: 'scan.pdf', parents, appProperties }, '');
  await v.feed.ingest([inbox, item]);
  const file = v.model.files.value.get(item.id);
  if (!file) throw new Error('no file');
  const s = suggestion({ ...BILL, ...said });
  const nothing = () => {};
  mount(
    <AppContext.Provider value={v.app}>
      <ReviewForm
        vault={v}
        file={file}
        suggestion={s}
        fields={s.fields}
        error={null}
        state="ready"
        onQuote={nothing}
        onAccepting={nothing}
        onKeep={null}
        onEdit={nothing}
        onReadAgain={nothing}
      />
    </AppContext.Provider>,
  );
}
const known = (id: string, serviceType: string, number = '') =>
  saveAccount(v, 'kent', id, { name: id, serviceType, notes: '', number });

const choice = page.getByRole('combobox', { name: /^Bill or statement for/ });
const textbox = (name: string | RegExp) => page.getByRole('textbox', { name });
const button = (name: string) => page.getByRole('button', { name, exact: true });
const filed = async (): Promise<Decision> => {
  await userEvent.click(button('File'));
  await expect.poll(() => vi.mocked(accept).mock.calls.length).toBe(1);
  const [call] = vi.mocked(accept).mock.calls;
  if (!call) throw new Error('nothing was filed');
  return call[2];
};

it('proposes a new account with what the bill says, which can be corrected', async () => {
  await show();
  await expect.element(page.getByRole('heading', { name: 'Service account' })).toBeVisible();
  await expect.element(choice).toHaveDisplayValue('New account');
  await expect.element(textbox(/^Account name/)).toHaveValue('Electricity');
  await expect.element(textbox('Service')).toHaveValue('Electricity');
  // The folder follows from the account.
  expect(page.getByRole('combobox', { name: /^Folder/ }).query()).toBeNull();
  // Nobody asked to see the number.
  const inputs = [...document.querySelectorAll('input')].map(({ value }) => value);
  expect(inputs).not.toContain(NUMBER);
  await expectAccessible();

  await userEvent.click(button('Change Account number'));
  await expect.element(textbox('Account number')).toHaveFocus();
  await userEvent.fill(textbox('Account number'), '99 1234 0000');
  await userEvent.fill(textbox('Service'), 'Power');
  await expect.element(textbox(/^Account name/)).toHaveValue('Power');
  await userEvent.fill(textbox(/^Account name/), 'Mill Lane');
  expect((await filed()).account).toMatchObject({
    id: null,
    name: 'Mill Lane',
    serviceType: 'Power',
    number: { key: 'accountNumber', value: '99 1234 0000', sensitive: true },
  });
});

it('chooses the account with the number, and says what it has already', async () => {
  await known('Mill Lane', 'Electricity', '99-1234-5678');
  await known('The cabin', '');
  await show();
  await expect.element(choice).toHaveDisplayValue('Mill Lane');
  await expect
    .element(page.getByText('The account has this already: Account number.'))
    .toBeVisible();
  expect(textbox(/^Account name/).query()).toBeNull();
  await expectAccessible();

  await userEvent.selectOptions(choice, 'The cabin');
  await expect.element(textbox('Service')).toHaveValue('Electricity');
  await userEvent.selectOptions(choice, 'Mill Lane');
  expect((await filed()).account).toMatchObject({ id: 'Mill Lane', number: null });
});

it('says that another number of the account stays', async () => {
  await known('Mill Lane', 'Gas', '55 0000');
  await show();
  await expect.element(choice).toHaveDisplayValue('New account');
  await userEvent.selectOptions(choice, 'Mill Lane');
  await expect.element(page.getByText(/^The document has another number/)).toBeVisible();
  await expectAccessible();
  expect((await filed()).account).toMatchObject({ id: 'Mill Lane', number: null });
});

it('can be declined, by keyboard alone', async () => {
  await show();
  await expect.element(choice).toBeVisible();
  choice.element().focus();
  await userEvent.keyboard('No account');
  await expect.element(choice).toHaveDisplayValue('No account');
  await expect.element(choice).toHaveFocus();
  expect(textbox(/^Account name/).query()).toBeNull();
  expect(page.getByText(/^The document goes into the folder/).query()).toBeNull();
  await expectAccessible();
  expect(await filed()).toMatchObject({ account: null, place: { pageId: 'kent' } });
});

it('asks which account it is when it cannot tell, and for a name', async () => {
  await known('Mill Lane', 'Electricity');
  await known('The cabin', 'Electricity');
  await show();
  await expect.element(choice).toHaveValue('');
  await userEvent.click(button('File'));
  await expect
    .element(page.getByText('Choose the account that this bill belongs to.'))
    .toBeVisible();
  await expect.element(choice).toHaveFocus();
  await expectAccessible();
  await userEvent.selectOptions(choice, 'New account');
  await userEvent.clear(textbox(/^Account name/));
  await userEvent.click(button('File'));
  await expect.element(page.getByText('Give the account a name.')).toBeVisible();
  await expect.element(textbox(/^Account name/)).toHaveFocus();
  expect(accept).not.toHaveBeenCalled();
  await expectAccessible();
});

it('proposes nothing when the bill says nothing of an account', async () => {
  await show({ fields: [] });
  await expect.element(button('File')).toBeVisible();
  expect(page.getByRole('heading', { name: 'Service account' }).query()).toBeNull();
  expect((await filed()).account).toBeNull();
});
