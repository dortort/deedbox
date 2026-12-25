import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import { HouseholdsContext } from '../../shell/households.ts';
import type { Households } from '../../shell/households.ts';
import type { OpenVault, VaultRef } from '../../vault/open.ts';
import { householdsHere, householdsInDrive } from './known.ts';
import { leaveHousehold } from './leave.ts';
import LeaveDialog from './LeaveDialog.tsx';
import SwitchDialog from './SwitchDialog.tsx';

vi.mock('./known.ts');
vi.mock('./leave.ts');

const NOW = Date.parse('2027-03-01T09:00:00Z');
const ref = (id: string, name: string, role: VaultRef['role']): VaultRef => ({
  id,
  name,
  driveId: null,
  role,
});
const stone = { ref: ref('v1', 'Stone', 'full'), lastOpenedAt: '2027-03-01T08:59:00Z' };
const reed = { ref: ref('v2', 'Reed', 'partial'), lastOpenedAt: '2027-02-27T09:00:00Z' };
const lake = { ref: ref('v3', 'Lake', 'owner'), lastOpenedAt: null };

function setup(status = 'active') {
  const requestScope = vi.fn(async () => true);
  const app = {
    auth: { state: signal({ status }), hasScope: () => false, requestScope },
    clock: { now: () => NOW },
    vault: signal<OpenVault | null>(null),
  } as unknown as App;
  const vault = {
    app,
    id: 'v1',
    role: 'full',
    model: { vault: signal({ name: { v: 'Stone' } }) },
  } as unknown as OpenVault;
  app.vault.value = vault;
  const households = {
    open: vi.fn(async () => {}),
    choose: vi.fn(async () => {}),
    startCreating: vi.fn(async () => {}),
  };
  const close = vi.fn();
  const show = (dialog: preact.ComponentChild) =>
    mount(
      <AppContext.Provider value={app}>
        <HouseholdsContext.Provider value={households as unknown as Households}>
          {dialog}
        </HouseholdsContext.Provider>
      </AppContext.Provider>,
    );
  return { requestScope, vault, households, close, show };
}

beforeEach(() => {
  history.replaceState(null, '', '#/settings');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.mocked(householdsHere).mockResolvedValue([stone]);
  vi.mocked(householdsInDrive).mockResolvedValue([stone, reed, lake]);
  vi.mocked(leaveHousehold).mockResolvedValue(true);
});
afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });

it('lists the households with role and time, and goes home in the chosen one', async () => {
  const { vault, households, close, show } = setup();
  show(<SwitchDialog vault={vault} close={close} />);
  await expect.element(page.getByText('Partial access, last opened 2 days ago')).toBeVisible();
  await expect.element(button(/^Stone/)).toHaveAttribute('aria-current', 'true');
  await expect.element(button(/^Stone/)).toHaveTextContent('StoneFull accessOpen now');
  await expect.element(button(/^Lake/)).toHaveTextContent('LakeOwner');
  await expectAccessible();
  await userEvent.click(button(/^Stone/));
  expect(close).toHaveBeenCalledOnce();
  expect(households.open).not.toHaveBeenCalled();
  await userEvent.click(button(/^Reed/));
  expect(households.open).toHaveBeenCalledWith(reed.ref);
  expect(location.hash).toBe('#/');
});

it('starts another household', async () => {
  const { vault, households, close, show } = setup();
  show(<SwitchDialog vault={vault} close={close} />);
  await userEvent.click(button('Create a new household'));
  expect(households.startCreating).toHaveBeenCalledOnce();
  expect(location.hash).toBe('#/');
});

it.each(['no session', 'no answer'])('shows those on this device with %s', async (reason) => {
  const { vault, close, show } = setup(reason === 'no session' ? 'expired' : 'active');
  vi.mocked(householdsInDrive).mockRejectedValue(new TypeError('no network'));
  show(<SwitchDialog vault={vault} close={close} />);
  await expect.element(page.getByText(/only the households on this device/)).toBeVisible();
  await expect.element(button(/^Stone/)).toBeVisible();
  expect(householdsInDrive).toHaveBeenCalledTimes(reason === 'no session' ? 0 : 1);
});

const leaving = (o: { unsaved?: number; hasCalendar?: boolean } = {}) => {
  const s = setup();
  const households = s.households as unknown as Households;
  s.show(
    <LeaveDialog
      vault={s.vault}
      households={households}
      unsaved={o.unsaved ?? 0}
      hasCalendar={o.hasCalendar ?? false}
      close={s.close}
    />,
  );
  return s;
};

it('says what leaving does, and what is lost', async () => {
  const { households, requestScope } = leaving({ unsaved: 2 });
  await expect.element(page.getByRole('heading', { name: 'Leave “Stone”?' })).toBeVisible();
  await expect.element(page.getByText(/2 changes have not reached/)).toBeVisible();
  await expect.element(page.getByText(/until the owner removes you/)).toBeVisible();
  expect(page.getByText(/calendar/).elements()).toHaveLength(0);
  await expectAccessible();
  await userEvent.click(button('Leave household'));
  await expect.poll(() => households.choose.mock.calls.length).toBe(1);
  expect(requestScope).not.toHaveBeenCalled();
  expect(location.hash).toBe('#/');
});

it('stays when the calendar cannot be deleted', async () => {
  const { households, requestScope } = leaving({ hasCalendar: true });
  requestScope.mockImplementation(async () => {
    // A popup only opens while the click is still being handled.
    expect(navigator.userActivation.isActive).toBe(true);
    return false;
  });
  await userEvent.click(button('Leave household'));
  const alert = page.getByRole('alert');
  await expect.element(alert.getByText(/so you have not left/)).toBeVisible();
  expect(leaveHousehold).not.toHaveBeenCalled();
  await expectAccessible();

  requestScope.mockResolvedValue(true);
  vi.mocked(leaveHousehold).mockResolvedValueOnce(false);
  await userEvent.click(button('Leave household'));
  await expect.poll(() => vi.mocked(leaveHousehold).mock.calls.length).toBe(1);
  await expect.element(alert.getByText(/so you have not left/)).toBeVisible();
  expect(households.choose).not.toHaveBeenCalled();

  vi.mocked(leaveHousehold).mockRejectedValueOnce(new TypeError('no network'));
  await userEvent.click(button('Leave household'));
  await expect.element(alert.getByText(/could not leave the household/)).toBeVisible();
});
