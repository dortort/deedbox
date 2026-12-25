import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../test/ui.tsx';
import { AppContext } from '../app.ts';
import type { App } from '../app.ts';
import type { Permission } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import type { VaultRef } from '../vault/open.ts';
import { CreateHousehold } from './createHousehold.tsx';
import { HouseholdsContext } from './households.ts';
import type { Households } from './households.ts';
import { launch } from './launch.ts';

const bob: Permission = {
  id: 'bob',
  type: 'user',
  role: 'fileOrganizer',
  emailAddress: 'bob@example.com',
  displayName: 'Bob Reed',
  inherited: false,
};
const folder = {
  id: 'papers',
  name: 'Papers',
  driveId: 'drive' as string | undefined,
  trashed: false,
  capabilities: { canAddChildren: true },
};

function setup(o: {
  canCreateDrives?: boolean;
  item?: Partial<typeof folder> & object;
  others?: Permission[];
  vaults?: VaultRef[];
}) {
  const account = { memberId: 'sam', email: 'sam@example.com', name: 'Sam Rivers', photoUrl: null };
  const pick = vi.fn(async () => ['papers']);
  const get = vi.fn(async () => ({ ...folder, ...o.item }));
  const list = vi.fn(async () => [{ ...bob, id: 'sam', role: 'organizer' }, ...(o.others ?? [])]);
  const about = vi.fn(async () => ({ canCreateDrives: o.canCreateDrives ?? false }));
  const app = {
    auth: { state: signal({ status: 'active', account, expiresAt: Infinity }) },
    clock: { now: () => 0 },
    drive: { about, get, permissions: { list } },
    picker: { pick },
  } as unknown as App;
  const create = vi.fn<Households['create']>(async () => {});
  const households = { create, choose: vi.fn(async () => {}) } as unknown as Households;
  mount(
    <AppContext.Provider value={app}>
      <HouseholdsContext.Provider value={households}>
        <CreateHousehold vaults={o.vaults ?? []} />
      </HouseholdsContext.Provider>
    </AppContext.Provider>,
  );
  return { about, create, get, list, pick };
}

beforeEach(() => {
  history.replaceState(null, '', '#/');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  launch.value = null;
  vi.restoreAllMocks();
});

const button = (name: string) => page.getByRole('button', { name, exact: true });
const box = (name: RegExp) => page.getByRole('checkbox', { name });
const useOthers = () => userEvent.click(button('Use a shared drive someone else made'));

it('makes a household in a shared drive once its members are confirmed', async () => {
  const { create, pick } = setup({ canCreateDrives: true, others: [bob] });
  await userEvent.click(page.getByRole('radio', { name: /In a shared drive/ }));
  await expect
    .element(page.getByRole('link', { name: 'Open shared drives' }))
    .toHaveAttribute('href', 'https://drive.google.com/drive/shared-drives');
  await userEvent.click(button('Create household'));
  await expect.element(page.getByRole('alert')).toHaveTextContent('Choose a folder first.');

  await userEvent.click(button('Choose a folder'));
  expect(pick).toHaveBeenCalledWith({ kind: 'folder', sharedDrives: true });
  await expect.element(page.getByText('Papers', { exact: true })).toBeVisible();
  await expect.element(page.getByText('Bob Reed')).toBeVisible();
  await expect.element(page.getByText('bob@example.com')).toBeVisible();
  await expect.element(page.getByText('Sam Rivers')).not.toBeInTheDocument();
  await expectAccessible();

  await userEvent.click(box(/Everyone with access/));
  await userEvent.click(button('Create household'));
  await expect
    .element(page.getByRole('alert'))
    .toHaveTextContent('Confirm the points above first.');
  expect(create).not.toHaveBeenCalled();

  await userEvent.click(box(/used only for Deedbox/));
  await userEvent.click(button('Create household'));
  await expect.poll(() => create.mock.calls.length).toBe(1);
  expect(create).toHaveBeenCalledWith('Rivers household', {
    parentId: 'papers',
    members: { bob: expect.objectContaining({ email: 'bob@example.com', role: 'full' }) },
  });
});

it('asks again after another folder was chosen, and keeps the folder when none was', async () => {
  const { pick } = setup({ others: [bob] });
  await useOthers();
  await expect
    .element(page.getByRole('link', { name: 'Open shared drives' }))
    .not.toBeInTheDocument();
  await userEvent.click(button('Choose a folder'));
  await userEvent.click(box(/Everyone with access/));
  pick.mockResolvedValueOnce([]);
  await userEvent.click(button('Choose another folder'));
  await expect.element(box(/Everyone with access/)).toBeChecked();
  await userEvent.click(button('Choose another folder'));
  await expect.element(box(/Everyone with access/)).not.toBeChecked();
});

it('goes back to My Drive, where nothing has to be confirmed', async () => {
  const { create } = setup({ others: [bob] });
  await useOthers();
  await userEvent.click(button('Choose a folder'));
  await userEvent.click(button('Keep it in My Drive instead'));
  await expect.element(box(/Everyone with access/)).not.toBeInTheDocument();
  await userEvent.click(button('Create household'));
  await expect.poll(() => create.mock.calls).toEqual([['Rivers household']]);
});

it('tells who can only view, and that a group or a link has no names', async () => {
  const everyone: Permission[] = [
    { ...bob, role: 'reader' },
    { ...bob, id: 'group', type: 'group', displayName: 'Rivers', emailAddress: 'all@example.com' },
    { id: 'anyoneWithLink', type: 'anyone', role: 'reader', inherited: false },
  ];
  setup({ others: everyone });
  await useOthers();
  await userEvent.click(button('Choose a folder'));
  await expect.element(page.getByText('Everyone in the group Rivers')).toBeVisible();
  await expect.element(page.getByText('Anyone with the link')).toBeVisible();
  await expect.element(page.getByText(/make them a Content manager/)).toBeVisible();
  await expect.element(page.getByText(/cannot tell who is in a group/)).toBeVisible();
  expect(page.getByText('Can only view', { exact: true }).elements()).toHaveLength(2);
  await expectAccessible();
});

it('says when Google does not tell who has access, and still asks', async () => {
  const { create, list } = setup({});
  list.mockRejectedValue(new GoogleError('policy', 403, 'forbidden'));
  await useOthers();
  await userEvent.click(button('Choose a folder'));
  await expect.element(page.getByText(/does not tell Deedbox who has access/)).toBeVisible();
  await userEvent.click(box(/Everyone with access/));
  await userEvent.click(box(/used only for Deedbox/));
  await userEvent.click(button('Create household'));
  await expect
    .poll(() => create.mock.calls)
    .toEqual([['Rivers household', { parentId: 'papers' }]]);
});

it.each([
  ['is in My Drive', { driveId: undefined }, /is not in a shared drive/],
  ['can only be viewed', { capabilities: { canAddChildren: false } }, /only view that folder/],
  ['is in the trash', { trashed: true }, /is in the trash/],
  [
    'is a household',
    { appProperties: { 'vf.kind': 'vault', 'vf.vault': 'papers' } },
    /already belongs to a household/,
  ],
])('does not take a folder that %s', async (_, item, text) => {
  const { create } = setup({ item });
  await useOthers();
  await userEvent.click(button('Choose a folder'));
  await expect.element(page.getByRole('alert').getByText(text)).toBeVisible();
  await userEvent.click(button('Create household'));
  expect(page.getByRole('alert').elements()).toHaveLength(1);
  expect(create).not.toHaveBeenCalled();
});

it.each([
  ['policy', 'domainPolicy', /organization may restrict apps/],
  ['quota', 'teamDriveFileLimitExceeded', /This shared drive is full/],
  ['server', 'backendError', /could not be created/],
] as const)('explains the refusal %s of a shared drive', async (kind, reason, text) => {
  const { create } = setup({});
  create.mockRejectedValueOnce(new GoogleError(kind, 403, reason));
  await useOthers();
  await userEvent.click(button('Choose a folder'));
  await userEvent.click(box(/used only for Deedbox/));
  await userEvent.click(button('Create household'));
  await expect.element(page.getByRole('alert').getByText(text)).toBeVisible();
});

it('looks at the folder that Drive’s New menu was used in', async () => {
  launch.value = { action: 'create', folderId: 'papers', userId: 'sam' };
  const { create, get } = setup({ others: [bob] });
  get.mockRejectedValueOnce(new GoogleError('server', 500, 'backendError'));
  await expect.element(page.getByText(/could not open that folder/)).toBeVisible();
  await userEvent.click(button('Try again'));
  await expect.element(page.getByText('Bob Reed')).toBeVisible();
  await expect.element(button('Use a shared drive someone else made')).not.toBeInTheDocument();
  await userEvent.click(box(/Everyone with access/));
  await userEvent.click(box(/used only for Deedbox/));
  await userEvent.click(button('Create household'));
  await expect.poll(() => create.mock.calls.length).toBe(1);
  expect(create.mock.calls[0]?.[1]).toMatchObject({ parentId: 'papers', members: { bob: {} } });
});

it('asks nothing for a folder of one’s own that nobody else can open', async () => {
  launch.value = { action: 'create', folderId: 'papers', userId: 'sam' };
  const { create, get } = setup({ item: { driveId: undefined } });
  await expect.poll(() => get.mock.calls.length).toBe(1);
  await expect.element(page.getByText(/Looking at/)).not.toBeInTheDocument();
  await userEvent.click(button('Create household'));
  await expect
    .poll(() => create.mock.calls)
    .toEqual([['Rivers household', { parentId: 'papers' }]]);
});

it('does not suggest a name that is taken', async () => {
  const vaults: VaultRef[] = [{ id: 'v1', name: 'Rivers household', driveId: null, role: 'owner' }];
  setup({ vaults });
  await expect.element(page.getByLabelText('Household name')).toHaveValue('');
});
