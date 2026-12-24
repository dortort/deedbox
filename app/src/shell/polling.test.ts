import { signal } from '@preact/signals';
import { afterEach, expect, it, vi } from 'vitest';
import type { App } from '../app.ts';
import type { AuthState } from '../google/auth.ts';
import type { OpenVault } from '../vault/open.ts';
import { pollWhileVisible } from './polling.ts';

const account = { memberId: 'a', email: '', name: '', photoUrl: null };
const active: AuthState = { status: 'active', account, expiresAt: 0 };

function setup() {
  const poll = vi.fn<() => Promise<void>>().mockResolvedValue();
  const wake: (() => void)[] = [];
  const state = signal<AuthState>(active);
  const vault = signal<OpenVault | null>({ feed: { poll } } as unknown as OpenVault);
  const clock = {
    sleep: (_ms: number, abort: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        wake.push(resolve);
        abort.addEventListener('abort', () => reject(abort.reason as Error));
      }),
  };
  const window = new EventTarget();
  const page = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
    defaultView: window,
  });
  const app = { auth: { state }, vault, clock } as unknown as App;
  stop = pollWhileVisible(app, page as unknown as Document);
  return { poll, wake, state, vault, page, window };
}

let stop = () => {};
afterEach(() => stop());
const settle = () => new Promise((resolve) => setTimeout(resolve, 1));

it('polls at once, after each pause and when the person comes back', async () => {
  const { poll, wake, page, window } = setup();
  await settle();
  expect(poll).toHaveBeenCalledTimes(1);
  wake[0]?.();
  await settle();
  expect(poll).toHaveBeenCalledTimes(2);
  window.dispatchEvent(new Event('focus'));
  await settle();
  window.dispatchEvent(new Event('online'));
  await settle();
  page.dispatchEvent(new Event('visibilitychange'));
  await settle();
  expect(poll).toHaveBeenCalledTimes(5);
});

it('rests while hidden and never overlaps itself', async () => {
  const { poll, page, window } = setup();
  await settle();
  page.visibilityState = 'hidden';
  window.dispatchEvent(new Event('online'));
  expect(poll).toHaveBeenCalledTimes(1);
  page.visibilityState = 'visible';
  poll.mockReturnValueOnce(new Promise(() => {}));
  window.dispatchEvent(new Event('focus'));
  window.dispatchEvent(new Event('focus'));
  expect(poll).toHaveBeenCalledTimes(2);
});

it('waits for a token, survives a failed poll and ends with the household', async () => {
  const { poll, state, vault, window, wake } = setup();
  await settle();
  state.value = { status: 'expired', account };
  window.dispatchEvent(new Event('focus'));
  expect(poll).toHaveBeenCalledTimes(1);
  poll.mockRejectedValueOnce(new Error('offline'));
  state.value = active;
  await settle();
  wake.at(-1)?.();
  await settle();
  expect(poll).toHaveBeenCalledTimes(3);
  vault.value = null;
  window.dispatchEvent(new Event('focus'));
  await settle();
  expect(poll).toHaveBeenCalledTimes(3);
});
