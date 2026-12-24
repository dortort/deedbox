import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { memoryVault } from '../../../test/memoryVault.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { ToastHost } from '../../shell/toasts.tsx';
import { Card } from '../../ui/Card.tsx';
import type { Connection } from '../../vault/ops/connections.ts';
import { connect, connectionsOf } from '../../vault/ops/connections.ts';
import { archivePage, createPage, editPage } from '../../vault/ops/pages.ts';
import ConnectionsPanel from './ConnectionsPanel.tsx';

let v: Awaited<ReturnType<typeof memoryVault>>;

/** As the record screen shows it. */
function Panel(p: { id: string }) {
  const record = v.model.pages.value.get(p.id);
  return record ? (
    <Card title="Connections">
      <ConnectionsPanel vault={v} page={record} />
    </Card>
  ) : (
    <></>
  );
}

beforeEach(async () => {
  v = await memoryVault();
  const add = (id: string, type: string, title: string, fields = {}) =>
    createPage(v, { id, type, title, fields });
  await add('house', 'insurance.home', 'House policy', { insurer: 'Aviva' });
  await add('aviva', 'contacts.company', 'Aviva plc');
  await add('sam', 'family.person', 'Sam Rivers');
  await add('rex', 'family.pet', 'Rex');
});
afterEach(closeDialogs);

const show = (id: string) =>
  mount(
    <>
      <Panel id={id} />
      <DialogHost />
      <ToastHost />
    </>,
  );
const between = (a: string, b: string): Connection | null | undefined =>
  connectionsOf(v.model.pages.value, a).get(b);
const button = (name: string) => page.getByRole('button', { name });

it('adds a connection from a search, with what it is likely about', async () => {
  show('house');
  await userEvent.click(button('Add connection'));
  const dialog = page.getByRole('dialog', { name: 'Connect to another record' });
  await expect.element(dialog).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Connect' }));
  await expect.element(dialog.getByText('Choose the record to connect.')).toBeVisible();
  await expectAccessible();
  await userEvent.type(dialog.getByRole('combobox'), 'sam');
  await userEvent.keyboard('{Enter}');
  await expect.element(dialog.getByRole('textbox')).toHaveValue('Policyholder');
  await userEvent.fill(dialog.getByRole('textbox'), 'Pays for it');
  await userEvent.keyboard('{Enter}');
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(page.getByRole('link', { name: 'Sam Rivers' })).toBeVisible();
  await expect.element(page.getByText('Pays for it · Family member')).toBeVisible();
  expect(between('sam', 'house')).toEqual({ auto: false, label: 'Pays for it' });
});

it('removes one after which both records are still there, and can undo it', async () => {
  await connect(v, 'house', 'sam', { label: 'Policyholder' });
  show('sam');
  await userEvent.click(button('Remove the connection to House policy'));
  await expect.element(page.getByText(/Both records are still there/)).toBeVisible();
  expect(between('house', 'sam')).toBeNull();
  await expect.element(button('Add connection')).toHaveFocus();
  expect(v.model.pages.value.size).toBe(4);
  await userEvent.click(button('Undo'));
  await expect.element(page.getByRole('link', { name: 'House policy' })).toBeVisible();
  expect(between('house', 'sam')).toEqual({ auto: false, label: 'Policyholder' });
});

it('offers what the details name, to connect or to dismiss on both records', async () => {
  show('house');
  await expectAccessible();
  await userEvent.click(button('Connect Aviva plc'));
  await expect.element(page.getByText('Suggested')).not.toBeInTheDocument();
  expect(between('aviva', 'house')).toEqual({ auto: true, label: 'Insurer' });
  await expect.element(page.getByRole('link', { name: 'Aviva plc' })).toHaveFocus();

  await editPage(v, 'house', (e) => e.field('policyholder', 'Sam Rivers'));
  await userEvent.click(button('Dismiss the suggestion Sam Rivers'));
  await expect.element(page.getByText('Suggested')).not.toBeInTheDocument();
  await expect.element(button('Add connection')).toHaveFocus();
  show('sam');
  await expect.element(page.getByText(/^Connect this record/)).toBeVisible();
  expect(button('Connect House policy').query()).toBeNull();
});

it('shows what is hidden or archived, and no buttons to those who can only read', async () => {
  await connect(v, 'sam', 'rex');
  await archivePage(v, 'rex', true);
  await editPage(v, 'sam', (e) => e.connection('gone', { auto: false }));
  show('sam');
  await expect.element(page.getByText('Hidden item')).toBeVisible();
  await expect.element(page.getByText('Archived')).toBeVisible();
  await expect.element(button('Remove the connection to Hidden item')).toBeVisible();
  v.makeReadOnly();
  await expect.element(button('Add connection')).not.toBeInTheDocument();
  expect(page.getByRole('button').elements()).toEqual([]);
  expect(
    page
      .getByRole('listitem')
      .elements()
      .map((e) => e.textContent),
  ).toEqual(['RexPetArchived', 'Hidden itemIt was deleted, or it is not shared with you.']);
  await expectAccessible();
});

it('says when something could not be changed', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await connect(v, 'house', 'sam');
  show('house');
  vi.spyOn(v.docs, 'edit').mockRejectedValueOnce(new Error('newer'));
  await userEvent.click(button('Remove the connection to Sam Rivers'));
  await expect.element(page.getByText(/^The connection could not be changed/)).toBeVisible();
  await expect.element(page.getByRole('link', { name: 'Sam Rivers' })).toBeVisible();
  warn.mockRestore();
});
