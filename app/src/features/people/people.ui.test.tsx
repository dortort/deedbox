import { signal } from '@preact/signals';
import { render } from 'preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { memoryVault } from '../../../test/memoryVault.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import { deferred } from '../../core/testing.ts';
import { wouldLose } from '../../core/unsaved.ts';
import type { ActionTargets } from '../../feature.ts';
import { appLock } from '../../lock/appLock.ts';
import type { AppLock, LockState } from '../../lock/appLock.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { ToastHost } from '../../shell/toasts.tsx';
import { Card } from '../../ui/Card.tsx';
import { createPage } from '../../vault/ops/pages.ts';
import feature from './feature.ts';
import { offersFolders } from './folders.ts';
import FoldersPanel from './FoldersPanel.tsx';
import ImportScreen from './ImportScreen.tsx';
import ImportSource from './ImportSource.tsx';

let v: Awaited<ReturnType<typeof memoryVault>>;
const record = (id: string) => {
  const found = v.model.pages.value.get(id);
  if (!found) throw new Error('no page');
  return found;
};
const titles = () => [...v.model.pages.value.values()].map(({ title }) => title).toSorted();
const button = (name: string) => page.getByRole('button', { name, exact: true });
const step = () => page.getByRole('group', { name: 'Import contacts' });
const hosts = (
  <>
    <DialogHost />
    <ToastHost />
  </>
);
const act = (actionId: string, id: string) => {
  const target: ActionTargets['page'] = { vault: v, page: record(id) };
  for (const action of feature.actions ?? []) {
    if (action.target === 'page' && action.id === actionId) void action.run(target);
  }
};

beforeEach(async () => {
  v = await memoryVault();
});
afterEach(() => {
  closeDialogs();
  appLock.value = null;
});

let leaveImport = () => {};
function showImport(): void {
  const root = mount(
    <AppContext.Provider value={{ vault: signal(v) } as unknown as App}>
      <ImportScreen />
    </AppContext.Provider>,
  );
  leaveImport = () => render(null, root);
}

const choose = (...bodies: string[]) => {
  const text = bodies.map((body) => `BEGIN:VCARD\r\nVERSION:3.0\r\n${body}\r\nEND:VCARD\r\n`);
  return userEvent.upload(
    page.getByLabelText('Choose vCard files'),
    new File([text.join('')], 'contacts.vcf', { type: 'text/vcard' }),
  );
};

it('imports what is selected and leaves out who is known already', async () => {
  await createPage(v, { id: 'dana', type: 'contacts.person', title: 'Dana Lee' });
  showImport();
  await expectAccessible();
  await choose('FN:Dana Lee', 'FN:Zoe Fox\r\nTEL:555 0100', 'FN:Acme\r\nORG:Acme', 'X:1');
  await expect.element(step()).toHaveFocus();
  await expect.element(page.getByRole('heading', { name: '3 contacts found' })).toBeVisible();
  await expect.element(page.getByText('1 card could not be read and is left out.')).toBeVisible();
  await expect.element(page.getByText('Same name as Dana Lee')).toBeVisible();
  await expect.element(page.getByRole('checkbox', { name: 'Dana Lee' })).not.toBeChecked();
  await expectAccessible();
  await userEvent.click(page.getByRole('checkbox', { name: 'Select all' }));
  await expect.element(button('Import 3 contacts')).toBeEnabled();
  await userEvent.click(page.getByRole('checkbox', { name: 'Select all' }));
  await expect.element(button('Import 0 contacts')).toBeDisabled();
  await userEvent.click(page.getByRole('checkbox', { name: 'Zoe Fox' }));
  await userEvent.click(button('Import 1 contact'));
  await expect.element(page.getByText('1 contact imported')).toBeVisible();
  await expect.element(step()).toHaveFocus();
  expect(titles()).toEqual(['Dana Lee', 'Zoe Fox']);
  await expectAccessible();
  await userEvent.click(button('Import more'));
  await choose();
  await expect.element(page.getByText(/^No contacts were found/)).toBeVisible();
});

it('says when a file cannot be read', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  showImport();
  const gone = vi
    .spyOn(File.prototype, 'arrayBuffer')
    .mockRejectedValue(new DOMException('gone', 'NotReadableError'));
  await choose('FN:Dana Lee');
  await expect.element(page.getByText(/^The file could not be read/)).toBeVisible();
  gone.mockRestore();
  await choose('FN:Dana Lee');
  await expect.element(button('Import 1 contact')).toBeEnabled();
  warn.mockRestore();
});

it('says how many failed and imports them with another try', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const lost = vi
    .spyOn(v.app.drive, 'createFolder')
    .mockImplementation(() => Promise.reject(new Error('offline')));
  showImport();
  await choose('FN:Dana Lee', 'FN:Zoe Fox');
  await userEvent.click(button('Import 2 contacts'));
  await expect.element(page.getByText(/^2 contacts were not imported/)).toBeVisible();
  lost.mockRestore();
  await userEvent.click(button('Try again'));
  await expect.element(page.getByText('2 contacts imported')).toBeVisible();
  expect(titles()).toEqual(['Dana Lee', 'Zoe Fox']);
  warn.mockRestore();
});

/** An import of six that waits for Google until it is released. */
async function startImport(): Promise<() => void> {
  const { promise: held, resolve: release } = deferred();
  const ids = v.app.drive.ids.bind(v.app.drive);
  vi.spyOn(v.app.drive, 'ids').mockImplementation(async (count) => {
    await held;
    return ids(count);
  });
  showImport();
  await choose(...'ABCDEF'.split('').map((name) => `FN:${name}`));
  await userEvent.click(button('Import 6 contacts'));
  await expect.element(page.getByRole('progressbar')).toBeVisible();
  return release;
}

it('stops in the middle and goes on from there', async () => {
  const release = await startImport();
  await expect.element(step()).toHaveFocus();
  await expectAccessible();
  await userEvent.click(button('Stop'));
  release();
  await expect.element(page.getByText('Stopped with 3 contacts left.')).toBeVisible();
  await userEvent.click(button('Continue'));
  await expect.element(page.getByText('6 contacts imported')).toBeVisible();
  expect(titles()).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
});

it.each<[string, LockState, string[]]>([
  ['stops when somebody leaves the screen', 'open', ['A', 'B', 'C']],
  ['finishes when the app locks, and keeps the page until then', 'closing', 'ABCDEF'.split('')],
])('%s', async (_, state, expected) => {
  const lockState = signal<LockState>('open');
  appLock.value = { state: lockState } as unknown as AppLock;
  const release = await startImport();
  expect(wouldLose.value).toBe(true);
  lockState.value = state;
  leaveImport();
  release();
  await expect.poll(() => wouldLose.value).toBe(false);
  expect(titles()).toEqual(expected);
});

it('does not offer an import that could only fail', async () => {
  v.makeReadOnly();
  showImport();
  await expect.element(page.getByText(/^You cannot add contacts/)).toBeVisible();
  expect(page.getByLabelText('Choose vCard files').query()).toBeNull();
});

it('moves a contact to the family, and back with undo', async () => {
  await createPage(v, { id: 'dana', type: 'contacts.person', title: 'Dana Lee' });
  mount(hosts);
  act('people.to-family', 'dana');
  await expect.element(page.getByText(/^Dana Lee is now a family member/)).toBeVisible();
  expect(record('dana').type?.id).toBe('family.person');
  await userEvent.click(button('Undo'));
  await expect.poll(() => record('dana').type?.id).toBe('contacts.person');
});

it('makes the record of a marriage and opens it', async () => {
  await createPage(v, { id: 'ann', type: 'family.person', title: 'Ann' });
  mount(hosts);
  act('people.marriage', 'ann');
  await expect.element(page.getByText('Add the partner as a family member first.')).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await createPage(v, { id: 'bo', type: 'family.person', title: 'Bo' });
  act('people.marriage', 'ann');
  await userEvent.click(button('Create record'));
  await expect.element(page.getByText('Choose the partner.')).toBeVisible();
  await expectAccessible();
  await userEvent.type(page.getByRole('combobox', { name: 'Partner' }), 'bo');
  await userEvent.keyboard('{Enter}');
  await userEvent.selectOptions(page.getByRole('combobox', { name: /^Kind/ }), 'Marriage');
  await userEvent.click(button('Create record'));
  await expect.poll(titles).toEqual(['Ann', 'Ann and Bo', 'Bo']);
  const made = [...v.model.pages.value.values()].find(({ title }) => title === 'Ann and Bo');
  await expect.poll(() => location.hash).toBe(`#/p/${made?.id}`);
  expect(made?.doc.fields['kind']?.v).toBe('marriage');
});

it('offers folders on a new person until they are there or turned down', async () => {
  for (const id of ['ann', 'bo']) await createPage(v, { id, type: 'family.person', title: id });
  const Panel = ({ id }: { id: string }) =>
    offersFolders(v, record(id)) ? (
      <Card title="Folders">
        <FoldersPanel vault={v} page={record(id)} />
      </Card>
    ) : (
      <p>Nothing</p>
    );
  mount(<Panel id="ann" />);
  await expectAccessible();
  await userEvent.click(button('Add folders'));
  await expect.element(page.getByText('Nothing')).toBeVisible();
  expect([...v.model.folders.value.values()].map(({ name }) => name)).toContain('Life records');
  mount(<Panel id="bo" />);
  await userEvent.click(button('Not now'));
  await expect.element(page.getByText('Nothing').last()).toBeVisible();
  expect(offersFolders(v, record('bo'))).toBe(false);
});

it('leads to the import from the screen for adding, and with a command', async () => {
  mount(<ImportSource />);
  await expect
    .element(page.getByRole('link', { name: 'Import contacts' }))
    .toHaveAttribute('href', '#/contacts/import');
  await feature.commands?.[0]?.run('');
  await expect.poll(() => location.hash).toBe('#/contacts/import');
});
