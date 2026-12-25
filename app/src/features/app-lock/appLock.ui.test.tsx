import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import { actionsFor } from '../../features.ts';
import { appLock } from '../../lock/appLock.ts';
import type { AppLock } from '../../lock/appLock.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import type { LockRecord } from '../../store/cacheKey.ts';
import AppLockPanel from './AppLockPanel.tsx';
import feature from './feature.ts';

const PASSKEY = { credential: 'a', salt: 'b' };
const SECRET = new Uint8Array(32);
const account = { memberId: 'ann', email: 'ann@example.com', name: 'Ann', photoUrl: null };
const app = {
  auth: { state: signal({ status: 'expired', account }) },
} as unknown as App;

function show(o: { available?: boolean } = {}) {
  const record = signal<LockRecord | null>(null);
  const passkeys = {
    available: async () => o.available ?? true,
    create: vi.fn(async () => PASSKEY),
    ask: vi.fn(async (): Promise<Uint8Array<ArrayBuffer> | null> => SECRET),
  };
  const lock = {
    record,
    passkeys,
    turnOn: vi.fn(async (passkey: typeof PASSKEY, secret: unknown) => {
      record.value = { ...passkey, kind: secret ? 'key' : 'screen', minutes: 5, away: false };
    }),
  };
  appLock.value = lock as unknown as AppLock;
  mount(
    <AppContext.Provider value={app}>
      <AppLockPanel />
      <DialogHost />
    </AppContext.Provider>,
  );
  return { lock, passkeys };
}

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => {
  closeDialogs();
  appLock.value = null;
  vi.restoreAllMocks();
});

const button = (name: string) => page.getByRole('button', { name });

it('offers nothing where the device cannot check the person', async () => {
  show({ available: false });
  await expect.element(page.getByText(/cannot check who you are/)).toBeVisible();
  await expect.element(page.getByRole('button')).not.toBeInTheDocument();
  await expectAccessible();
});

it('stays off until the passkey has answered, and does not make a second one', async () => {
  const { lock, passkeys } = show();
  await userEvent.click(button('Turn on App lock'));
  passkeys.create.mockRejectedValueOnce(new Error('cancelled'));
  await userEvent.click(button('Create the passkey'));
  await expect.element(page.getByText(/No passkey was made/)).toBeVisible();

  passkeys.ask.mockRejectedValueOnce(new Error('cancelled'));
  await userEvent.click(button('Create the passkey'));
  await expect.element(page.getByText(/App lock is not on yet/)).toBeVisible();
  expect(lock.turnOn).not.toHaveBeenCalled();
  await expectAccessible();

  await userEvent.click(button('Try the passkey'));
  await expect.element(page.getByText('App lock is on.')).toHaveFocus();
  expect(passkeys.create).toHaveBeenCalledTimes(2);
  expect(lock.turnOn).toHaveBeenCalledExactlyOnceWith(PASSKEY, SECRET);
});

it('an answer after the dialog was closed turns nothing on', async () => {
  const { lock, passkeys } = show();
  let answer = (_: typeof SECRET) => {};
  passkeys.ask.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  await userEvent.click(button('Turn on App lock'));
  await userEvent.click(button('Create the passkey'));
  await expect.element(button('Try the passkey')).toBeVisible();
  await userEvent.click(button('Cancel'));
  answer(SECRET);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(lock.turnOn).not.toHaveBeenCalled();
});

it('offers to lock only while the lock is on', () => {
  const { lock } = show();
  const names = () => actionsFor('account', { vault: null }, [feature]).map(({ id }) => id);
  expect(names()).toEqual([]);
  void lock.turnOn(PASSKEY, null);
  expect(names()).toEqual(['lock']);
});
