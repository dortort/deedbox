import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { memoryVault } from '../../../test/memoryVault.ts';
import { mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { navigate, route, startRouter } from '../../shell/router.ts';
import type { OpenVault } from '../../vault/open.ts';
import CategoryScreen from './CategoryScreen.tsx';

let v: OpenVault;
let stopRouter = () => {};

function Screen() {
  return <CategoryScreen params={{ category: 'legal' }} query={route.value.query} />;
}

beforeEach(async () => {
  v = await memoryVault();
  stopRouter = startRouter([]);
});
afterEach(() => {
  closeDialogs();
  stopRouter();
  history.replaceState(null, '', '#/');
});

function open(address: string) {
  navigate(address);
  const app = {
    ...v.app,
    vault: signal(v),
    private: { doc: () => ({ value: signal(undefined) }) },
  } as unknown as App;
  mount(
    <AppContext.Provider value={app}>
      <Screen />
      <DialogHost />
    </AppContext.Provider>,
  );
}

it('an address can ask for a record of a certain type', async () => {
  open('/c/legal?new=legal.will');
  const dialog = page.getByRole('dialog', { name: 'Will' });
  await userEvent.fill(dialog.getByRole('textbox', { name: 'Name' }), 'Will of Sam');
  // The dialog must not come back with the screen.
  expect(location.hash).toBe('#/c/legal');
  await userEvent.click(dialog.getByRole('button', { name: 'Create record' }));
  await expect.poll(() => route.value.path).toMatch(/^\/p\//);
  expect([...v.model.pages.value.values()].map(({ title, type }) => [title, type?.id])).toEqual([
    ['Will of Sam', 'legal.will'],
  ]);
});

it.each(['insurance.life', 'legal.none'])(
  'ignores %s, which is not of this category',
  async (type) => {
    open(`/c/legal?new=${type}`);
    await expect.element(page.getByRole('heading', { name: 'Legal' })).toBeVisible();
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  },
);
