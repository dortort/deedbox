import { signal } from '@preact/signals';
import { beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import type { App } from '../../app.ts';
import { removeCalendar } from '../../reminders/calendar.ts';
import Disconnect from './Disconnect.tsx';

vi.mock('../../reminders/calendar.ts', async (original) => ({
  ...(await original<object>()),
  removeCalendar: vi.fn(),
}));

const remove = vi.mocked(removeCalendar);
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  remove.mockReset();
});

function show(calendars: string[], requestScope = async () => true) {
  const disconnect = vi.fn(async () => 'revoked' as const);
  const app = {
    auth: {
      state: signal({ status: 'expired', account: { email: 'ann@example.com' } }),
      hasScope: () => false,
      requestScope,
      disconnect,
    },
  } as unknown as App;
  const close = vi.fn();
  mount(<Disconnect app={app} unsaved={0} calendars={calendars} close={close} />);
  return { app, close, disconnect };
}
const button = (name: string) => page.getByRole('button', { name, exact: true });

it('deletes every calendar with reminders before the access ends', async () => {
  const { app, close, disconnect } = show(['v1', 'v2'], async () => {
    // A popup only opens while the click is still being handled.
    expect(navigator.userActivation.isActive).toBe(true);
    return true;
  });
  remove.mockImplementation(async () => {
    expect(disconnect).not.toHaveBeenCalled();
    return true;
  });
  await expect.element(page.getByText(/Google sends no more emails/)).toBeVisible();
  await expectAccessible();
  await userEvent.click(button('Disconnect Deedbox'));
  await expect.poll(() => close.mock.calls.length).toBe(1);
  expect(remove.mock.calls).toEqual([
    [app, 'v1'],
    [app, 'v2'],
  ]);
  expect(disconnect).toHaveBeenCalledOnce();
});

it.each([
  ['a calendar cannot be deleted', async () => true],
  ['Google gives no permission', async () => false],
  ['Google does not answer', async () => Promise.reject(new Error('closed'))],
])('stops and says so when %s, and then leaves it to the person', async (_, requestScope) => {
  remove.mockResolvedValue(false);
  const { disconnect } = show(['v1'], requestScope);
  await userEvent.click(button('Disconnect Deedbox'));
  await expect.element(page.getByText(/Google keeps sending emails/)).toBeVisible();
  expect(disconnect).not.toHaveBeenCalled();
  await expectAccessible();
  remove.mockClear();
  await userEvent.click(button('Disconnect anyway'));
  await expect.poll(() => disconnect.mock.calls.length).toBe(1);
  expect(remove).not.toHaveBeenCalled();
});

it('says nothing about calendars to somebody who has none', async () => {
  const { disconnect } = show([]);
  await userEvent.click(button('Disconnect Deedbox'));
  expect(disconnect).toHaveBeenCalledOnce();
  expect(remove).not.toHaveBeenCalled();
  await expect.element(page.getByText(/Google Calendar/)).not.toBeInTheDocument();
});
