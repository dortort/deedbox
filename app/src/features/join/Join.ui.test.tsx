import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { loadGoogle } from '../../shell/google.ts';
import { HouseholdsContext } from '../../shell/households.ts';
import type { Households } from '../../shell/households.ts';
import Join from './Join.tsx';
import * as joining from './joining.ts';
import type { Look } from './joining.ts';

vi.mock('./joining.ts', { spy: true });
beforeEach(() => loadGoogle(async () => {}));
afterEach(() => {
  closeDialogs();
  history.replaceState(null, '', '#/');
});

const ref = { id: 'home', name: 'Moss household', driveId: null, role: 'partial' as const };
const entry = { kind: 'file', pageId: 'will' };
function invited(have: number, all: number): Look {
  const entries = Array.from({ length: all }, (_, i): [string, typeof entry] => [`f${i}`, entry]);
  const missing = entries.slice(have).map(([id]) => id);
  return { kind: 'invited', invitation: { ref, entries, reachable: new Map(), missing } };
}

function show(o: { looks: (Look | Error)[]; for?: string; drive?: boolean; unsaved?: number }) {
  const looks = [...o.looks];
  vi.mocked(joining.lookAt).mockImplementation(async () => {
    const next = looks.length > 1 ? looks.shift() : looks[0];
    if (next instanceof Error || !next) throw next;
    return next;
  });
  vi.mocked(joining.prepare).mockResolvedValue();
  const pick = vi.fn(async (): Promise<string[]> => []);
  const signIn = vi.fn(async () => {});
  const open = vi.fn(async () => {});
  const account = { memberId: '7', email: 'bob@example.com', name: 'Bob', picture: null };
  const app = {
    auth: { state: signal({ status: 'active', account }), signIn },
    vault: signal(null),
    config: { has: () => o.drive === true },
    picker: { pick },
  } as unknown as App;
  const households = {
    phase: signal({ kind: 'create' }),
    unsaved: async () => o.unsaved ?? 0,
    open,
  } as unknown as Households;
  mount(
    <AppContext.Provider value={app}>
      <HouseholdsContext.Provider value={households}>
        <Join
          params={{ manifestId: 'm1' }}
          query={new URLSearchParams(o.for ? { for: o.for } : {})}
        />
        <DialogHost />
      </HouseholdsContext.Provider>
    </AppContext.Provider>,
  );
  return { pick, signIn, open };
}
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
const title = () => page.getByRole('heading', { level: 1 });

describe('joining', () => {
  it('asks for the invitation, then for the documents', async () => {
    const { pick, open } = show({ looks: [{ kind: 'out-of-reach' }, invited(0, 41)] });
    await expectAccessible();
    pick.mockResolvedValueOnce(['m1']);
    await userEvent.click(button('Choose the invitation'));
    expect(pick).toHaveBeenLastCalledWith({ kind: 'grant', fileIds: ['m1'] });
    await expect.element(title()).toHaveTextContent('Join Moss household');
    await expect.element(page.getByText(/^Google shows a list of 41 items/)).toBeVisible();
    await expect.element(page.getByRole('progressbar')).not.toBeInTheDocument();

    const [some, all] = [invited(38, 41), invited(41, 41)];
    if (some.kind !== 'invited' || all.kind !== 'invited') throw new Error('unreachable');
    vi.mocked(joining.addPicked)
      .mockResolvedValueOnce(some.invitation)
      .mockResolvedValueOnce(all.invitation);
    pick.mockResolvedValue(['f1']);
    await userEvent.click(button('Choose the documents'));
    await expect.element(page.getByText('38 of 41 items')).toBeVisible();
    await expectAccessible();
    await userEvent.click(button('Choose the rest'));
    expect(pick).toHaveBeenLastCalledWith({ kind: 'grant', fileIds: ['f38', 'f39', 'f40'] });
    await expect.poll(() => open.mock.calls).toEqual([[ref]]);
  });

  it('says that the window opens more than once for many documents', async () => {
    show({ looks: [invited(0, 101)] });
    await expect.element(page.getByText(/Google shows up to 100 at a time/)).toBeVisible();
  });

  it('opens the household with what there is', async () => {
    const { pick, open } = show({ looks: [invited(1, 3)] });
    await userEvent.click(button('Open the household now'));
    await expect.poll(() => open.mock.calls).toEqual([[ref]]);
    expect(pick).not.toHaveBeenCalled();
  });

  it('needs no picker with access to the whole Drive', async () => {
    const { pick, open } = show({ looks: [invited(1, 3)], drive: true });
    await expect.poll(() => open.mock.calls).toEqual([[ref]]);
    expect(pick).not.toHaveBeenCalled();
  });

  it('tells what went wrong and tries again', async () => {
    const { open } = show({ looks: [new Error('offline'), invited(1, 1)] });
    await expect.element(page.getByText(/^That did not work/)).toBeVisible();
    await expectAccessible();
    await userEvent.click(button('Try again'));
    await expect.poll(() => open.mock.calls).toEqual([[ref]]);
  });

  it('comes back to the steps when the household could not be prepared', async () => {
    const { open } = show({ looks: [invited(1, 3)] });
    await expect.element(button('Open the household now')).toBeVisible();
    vi.mocked(joining.prepare).mockRejectedValueOnce(new Error('offline'));
    await userEvent.click(button('Open the household now'));
    await expect.element(page.getByText(/^That did not work/)).toBeVisible();
    await expect.element(button('Choose the rest')).toBeEnabled();
    expect(open).not.toHaveBeenCalled();
  });
});

describe('the wrong account', () => {
  it('is noticed before anything is asked, and warned about unsaved changes', async () => {
    const { signIn } = show({
      looks: [{ kind: 'out-of-reach' }],
      for: 'Ann@example.com',
      unsaved: 2,
    });
    await expect.element(title()).toHaveTextContent('This invitation is for Ann@example.com');
    await expect.element(page.getByText(/^2 changes on this device/)).toBeVisible();
    await expectAccessible();
    await userEvent.click(button('Sign in as Ann@example.com'));
    expect(signIn).toHaveBeenCalledWith('Ann@example.com');
    await userEvent.click(button('Continue as bob@example.com'));
    await expect.element(button('Choose the invitation')).toBeVisible();
  });

  it('does not depend on how the address is spelt', async () => {
    show({ looks: [{ kind: 'out-of-reach' }], for: 'BOB@example.com' });
    await expect.element(button('Choose the invitation')).toBeVisible();
  });

  it.each<[Look, boolean, string]>([
    [{ kind: 'other-person' }, false, 'This invitation is for somebody else'],
    [{ kind: 'out-of-reach' }, true, 'Deedbox cannot open this invitation'],
  ])('can be changed on %o', async (look, drive, heading) => {
    const { signIn } = show({ looks: [look], drive });
    await expect.element(title()).toHaveTextContent(heading);
    await expectAccessible();
    signIn.mockRejectedValueOnce(new Error('blocked'));
    await userEvent.click(button('Sign in with another account'));
    await expect.element(page.getByText(/^Google did not complete the sign-in/)).toBeVisible();
  });

  it('is told when the link is no invitation', async () => {
    show({ looks: [{ kind: 'no-invitation' }] });
    await expect.element(title()).toHaveTextContent('This link does not lead to an invitation');
    await expectAccessible();
  });
});
