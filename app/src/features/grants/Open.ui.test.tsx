import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import { loadGoogle } from '../../shell/google.ts';
import { HouseholdsContext } from '../../shell/households.ts';
import type { Households } from '../../shell/households.ts';
import { launch } from '../../shell/launch.ts';
import Open from './Open.tsx';
import * as opening from './opening.ts';

vi.mock('./opening.ts', { spy: true });
beforeEach(() => loadGoogle(async () => {}));
afterEach(() => {
  launch.value = null;
  history.replaceState(null, '', '#/');
});

function show() {
  const signIn = vi.fn(async () => {});
  const account = { memberId: '7', email: 'bob@example.com', name: 'Bob', picture: null };
  const app = {
    auth: { state: signal({ status: 'active', account }), signIn },
    vault: signal(null),
  } as unknown as App;
  const phase = signal({ kind: 'create' });
  const households = { phase, unsaved: async () => 0 } as unknown as Households;
  mount(
    <AppContext.Provider value={app}>
      <HouseholdsContext.Provider value={households}>
        <Open />
      </HouseholdsContext.Provider>
    </AppContext.Provider>,
  );
  return { signIn, phase };
}
const fromDrive = () =>
  (launch.value = { action: 'open', ids: ['a'], resourceKeys: {}, userId: '99' });
const title = () => page.getByRole('heading', { level: 1 });

it('explains itself when nothing was opened', async () => {
  show();
  await expect.element(title()).toHaveTextContent('Nothing to open');
  await expectAccessible();
});

it.each([
  ['not-ours', 'These files do not belong to a household'],
  ['not-joined', 'You have not joined this household yet'],
] as const)('says so when they are %s', async (kind, heading) => {
  fromDrive();
  vi.mocked(opening.openLaunched).mockResolvedValue({ kind });
  show();
  await expect.element(title()).toHaveTextContent(heading);
  await expectAccessible();
  await userEvent.click(page.getByRole('button', { name: 'Go to Home' }));
  expect(launch.value).toBeNull();
});

it('suggests the account from Drive when it cannot reach them', async () => {
  fromDrive();
  vi.mocked(opening.openLaunched).mockResolvedValue({ kind: 'out-of-reach' });
  const { signIn } = show();
  await expect.element(title()).toHaveTextContent('Deedbox cannot open these files');
  await expect.element(page.getByText(/bob@example\.com/)).toBeVisible();
  await expectAccessible();
  await userEvent.click(page.getByRole('button', { name: 'Sign in with another account' }));
  expect(signIn).toHaveBeenCalledWith('99');
});

it('opens once although the screen is built again, and tries again after a failure', async () => {
  const opened = fromDrive();
  const open = vi.mocked(opening.openLaunched).mockClear();
  open.mockRejectedValueOnce(new Error('offline'));
  const { phase } = show();
  await expect.element(title()).toHaveTextContent('The files could not be opened');
  await expectAccessible();
  let finish: (o: opening.Outcome) => void = () => {};
  open.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  await userEvent.click(page.getByRole('button', { name: 'Try again' }));
  await expect.poll(() => open.mock.calls.length).toBe(2);
  phase.value = { kind: 'opening' };
  await expect.element(page.getByRole('status').first()).toBeVisible();
  phase.value = { kind: 'create' };
  expect(launch.value).toBe(opened);
  finish({ kind: 'opened', path: '/f/a', missing: 0 });
  await expect.poll(() => launch.value).toBeNull();
  expect(open).toHaveBeenCalledTimes(2);
  expect(location.hash).toBe('#/f/a');
});
