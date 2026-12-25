import { signal } from '@preact/signals';
import { beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { GoogleError } from '../../google/http.ts';
import {
  CalendarStays,
  deleteHousehold,
  linksOutOfReach,
  ownedByOthers,
  peopleIn,
} from '../../household/delete.ts';
import { stateOf } from '../../sharing/drift/state.ts';
import { missingGrants } from '../../sharing/manifests.ts';
import { openLinks } from '../../sharing/links.ts';
import type { Households } from '../../shell/households.ts';
import type { Member, ShareLink } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import DeleteDialog from './DeleteDialog.tsx';

vi.mock(import('../../household/delete.ts'), async (actual) => ({
  ...(await actual()),
  deleteHousehold: vi.fn(),
  linksOutOfReach: vi.fn(),
  ownedByOthers: vi.fn(),
  peopleIn: vi.fn(),
}));
vi.mock(import('../../sharing/links.ts'), async (actual) => ({
  ...(await actual()),
  openLinks: vi.fn(),
}));
vi.mock(import('../../sharing/manifests.ts'), async (actual) => ({
  ...(await actual()),
  missingGrants: vi.fn(),
}));

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.mocked(deleteHousehold).mockReset().mockResolvedValue();
  vi.mocked(linksOutOfReach).mockReturnValue([]);
  vi.mocked(openLinks).mockReturnValue([]);
  vi.mocked(missingGrants).mockReturnValue(signal([]));
  vi.mocked(ownedByOthers).mockReturnValue([]);
  vi.mocked(peopleIn).mockReturnValue([]);
});

function show(o: { calendar?: boolean; hasCalendar?: boolean; isOutside?: boolean } = {}) {
  const requestScope = vi.fn(async () => true);
  const app = {
    auth: { state: signal({ status: 'active' }), hasScope: () => false, requestScope },
    config: { calendar: o.calendar ?? true },
    vault: signal<OpenVault | null>(null),
  };
  const model = {
    vault: signal({ name: { v: 'Stone' } }),
    item: (id: string) => ({ id, parents: ['papers'] }),
  };
  const vault = { app, id: 'v1', role: 'owner', model } as unknown as OpenVault;
  app.vault.value = vault;
  const choose = vi.fn(async () => {});
  const close = vi.fn();
  if (o.isOutside) {
    const one = { id: 'x', itemId: 'v1', permissionId: 'eve', who: null };
    stateOf(vault).found.value = [{ kind: 'outside', ...one }];
  }
  mount(
    <DeleteDialog
      vault={vault}
      households={{ choose } as unknown as Households}
      hasCalendar={o.hasCalendar ?? false}
      close={close}
    />,
  );
  return { requestScope, choose, close };
}

const said = (text: RegExp) => page.getByText(text).elements().length;
const sure = async () => {
  await userEvent.fill(page.getByRole('textbox'), 'stone');
  await userEvent.click(page.getByRole('button', { name: 'Delete household' }));
};
const member = (role: Member['role']): [string, Member] => [role, { role, name: 'Bob' } as Member];

it('says nothing of other people while there are none', async () => {
  show();
  await expect.element(page.getByText(/goes to the trash of Google Drive/)).toBeVisible();
  expect(said(/share link|calendar|owned by/)).toBe(0);
  await expectAccessible();
});

it('says what ends, what goes on and what others own', async () => {
  vi.mocked(peopleIn).mockReturnValue([member('full')]);
  vi.mocked(linksOutOfReach).mockReturnValue([{} as ShareLink, {} as ShareLink]);
  vi.mocked(ownedByOthers).mockReturnValue(
    Array.from({ length: 7 }, (_, i) => ({ id: `${i}`, name: `Bill ${i}.pdf`, owner: 'Bob' })),
  );
  show({ hasCalendar: true });
  await expect.element(page.getByText(/nobody else can open the household/)).toBeVisible();
  await expect.element(page.getByText(/until they next open Deedbox/)).toBeVisible();
  await expect.element(page.getByText(/Your calendar with the reminders/)).toBeVisible();
  await expect.element(page.getByText(/^2 share links go on working/)).toBeVisible();
  await expect.element(page.getByText('Bill 4.pdf, owned by Bob')).toBeVisible();
  await expect.element(page.getByText('and 2 more')).toBeVisible();
  expect(said(/Bill 5/)).toBe(0);
  await expectAccessible();
});

it.each<[boolean, Member['role']]>([
  [false, 'full'],
  [true, 'partial'],
])('no calendar of others is told of (on: %s, somebody with %s access)', async (calendar, role) => {
  vi.mocked(peopleIn).mockReturnValue([member(role)]);
  show({ calendar });
  await expect.element(page.getByText(/nobody else can open the household/)).toBeVisible();
  expect(said(/calendar/i)).toBe(0);
});

it('asks for the calendar straight from the click, and stays without it', async () => {
  const { choose, requestScope } = show({ hasCalendar: true });
  requestScope.mockImplementationOnce(async () => {
    expect(navigator.userActivation.isActive).toBe(true);
    return false;
  });
  await sure();
  await expect.element(page.getByText(/so the household is still there/)).toBeVisible();
  expect(deleteHousehold).not.toHaveBeenCalled();

  vi.mocked(deleteHousehold).mockRejectedValueOnce(new CalendarStays());
  await sure();
  await expect.element(page.getByText(/so the household is still there/)).toBeVisible();
  vi.mocked(deleteHousehold).mockRejectedValueOnce(new TypeError('no network'));
  await sure();
  await expect.element(page.getByText(/could not be deleted completely/)).toBeVisible();
  await expectAccessible();
  await sure();
  await expect.poll(() => choose.mock.calls.length).toBe(1);
});

it('says that access ends which was given in Google Drive itself', async () => {
  show({ isOutside: true });
  await expect.element(page.getByText(/nobody else can open the household/)).toBeVisible();
});

it('offers to give access first to what is not here yet', async () => {
  vi.mocked(missingGrants).mockReturnValue(signal(['a', 'b']));
  const { close } = show();
  await expect.element(page.getByText(/^2 items from somebody else are not here/)).toBeVisible();
  await expectAccessible();
  await userEvent.click(page.getByRole('button', { name: 'Give access' }));
  expect(close).toHaveBeenCalledWith(true);
});

it('leads to the folder that somebody has their access from', async () => {
  show();
  const error = new GoogleError('no-access', 403, 'they have it from a folder around it');
  vi.mocked(deleteHousehold).mockRejectedValueOnce(error);
  await sure();
  await expect
    .element(page.getByRole('link', { name: 'Open that folder' }))
    .toHaveAttribute('href', 'https://drive.google.com/drive/folders/papers');
  await expectAccessible();
});

it('says which step it is at', async () => {
  show();
  vi.mocked(deleteHousehold).mockImplementation(async (_, onStep) => {
    onStep?.('people');
    await new Promise(() => {});
  });
  await sure();
  await expect.element(page.getByText('Ending the access of everybody else')).toBeVisible();
  expect(page.getByRole('button', { name: 'Cancel' }).elements()).toHaveLength(0);
});
