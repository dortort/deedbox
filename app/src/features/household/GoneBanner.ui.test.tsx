import { signal } from '@preact/signals';
import { afterEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { HouseholdsContext } from '../../shell/households.ts';
import type { Households } from '../../shell/households.ts';
import type { OpenVault } from '../../vault/open.ts';
import GoneBanner from './GoneBanner.tsx';

afterEach(closeDialogs);

function show(unsent: number) {
  const wipe = vi.fn(async () => {});
  const choose = vi.fn(async () => {});
  const app = {
    vault: signal(null),
    cache: {
      unsent: async (vaultId: string) => (vaultId === 'home' ? unsent : 9),
      wipe,
      session: { get: async () => null },
    },
    private: { doc: () => ({ edit: async () => {} }) },
  };
  const vault = { id: 'home', app } as unknown as OpenVault;
  mount(
    <HouseholdsContext.Provider value={{ choose } as unknown as Households}>
      <GoneBanner vault={vault} />
      <DialogHost />
    </HouseholdsContext.Provider>,
  );
  return { wipe, choose };
}
const button = (name: string) => page.getByRole('button', { name, exact: true });

it('closes the household at once when Drive has every change', async () => {
  const { choose, wipe } = show(0);
  await userEvent.click(button('Close household'));
  await expect.poll(() => choose.mock.calls.length).toBe(1);
  expect(wipe).toHaveBeenCalledWith('home');
});

it('asks before changes are lost that have not reached Drive', async () => {
  const { choose, wipe } = show(2);
  await userEvent.click(button('Close household'));
  await expect.element(page.getByText(/^2 changes have not reached Google Drive/)).toBeVisible();
  await expectAccessible();
  await userEvent.click(button('Cancel'));
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  expect(wipe).not.toHaveBeenCalled();
  await userEvent.click(button('Close household'));
  await userEvent.click(button('Close and lose them'));
  await expect.poll(() => choose.mock.calls.length).toBe(1);
  expect(wipe).toHaveBeenCalledWith('home');
});
