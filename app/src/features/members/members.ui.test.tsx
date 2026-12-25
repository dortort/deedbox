import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import type { DriveItem, Permission } from '../../google/drive.ts';
import { GoogleError } from '../../google/http.ts';
import { accept, endOutside } from '../../sharing/drift.ts';
import { stateOf } from '../../sharing/drift/state.ts';
import type { Finding } from '../../sharing/drift/state.ts';
import { changeMember, invite, removeMember } from '../../sharing/members.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { ToastHost } from '../../shell/toasts.tsx';
import type { Member } from '../../vault/formats.ts';
import { createModel } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { writeTags } from '../../vault/tags.ts';
import type { Tags } from '../../vault/tags.ts';
import MembersScreen from './MembersScreen.tsx';

vi.mock(import('../../sharing/members.ts'), async (original) => ({
  ...(await original()),
  invite: vi.fn(),
  changeMember: vi.fn(),
  removeMember: vi.fn(),
}));
vi.mock(import('../../sharing/drift.ts'), async (original) => ({
  ...(await original()),
  accept: vi.fn(),
  checkDrift: vi.fn(async () => {}),
  endOutside: vi.fn(),
}));

const VAULT = 'root';
const NOW = Date.parse('2027-03-01T09:00:00Z');
const reg = <T,>(v: T) => ({ v, t: '', by: '' });
const can = {
  canEdit: true,
  canTrash: true,
  canDelete: true,
  canShare: true,
  canAddChildren: true,
};

const member = (m: Partial<Member>): Member => ({
  email: '',
  name: '',
  pageId: null,
  role: 'full',
  scope: [],
  grants: [],
  manifestId: 'list',
  invitedAt: '2027-02-01T09:00:00Z',
  expiresAt: null,
  enforcedBy: null,
  ...m,
});
const PEOPLE = {
  ann: member({ name: 'Ann Stone', email: 'ann@example.com', role: 'owner', manifestId: null }),
  bob: member({ name: 'Bob Reed', email: 'bob@example.com', pageId: 'w' }),
  cpa: member({
    name: 'Cleo Park',
    email: 'cleo@example.com',
    manifestId: 'other-list',
    role: 'partial',
    scope: [{ kind: 'category', id: 'taxes', access: 'view' }],
    expiresAt: '2027-04-30T20:00:00Z',
    enforcedBy: 'app',
  }),
};

interface Setup {
  members?: Record<string, Member>;
  driveId?: string;
  canShare?: boolean;
  /** Bob has added a file and made two links. Deedbox can reach the copy of one of them. */
  hasAdded?: boolean;
}

function setup(o: Setup = {}) {
  const items = new Map<string, { item: DriveItem; doc?: never }>();
  const put = (
    id: string,
    tags: Omit<Tags, 'vault'>,
    rest: Partial<DriveItem> = {},
    doc?: object,
  ) =>
    items.set(id, {
      item: {
        id,
        name: id,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [VAULT],
        createdTime: '',
        modifiedTime: '',
        trashed: false,
        capabilities: can,
        appProperties: writeTags({ vault: VAULT, ...tags }),
        ...rest,
      },
      ...(doc && { doc: doc as never }),
    });
  put(VAULT, { kind: 'vault' }, { capabilities: { ...can, canShare: o.canShare ?? true } });
  put('taxes', { kind: 'category', cat: 'taxes' });
  put('legal', { kind: 'category', cat: 'legal' }, { capabilities: { ...can, canShare: false } });
  put('w-folder', { kind: 'page', id: 'w', cat: 'family' });
  put(
    'w-doc',
    { kind: 'record', id: 'w', cat: 'family', type: 'family.person' },
    { parents: ['w-folder'] },
    {
      id: 'w',
      type: reg('family.person'),
      title: reg('Robert Reed'),
    },
  );
  put(
    'passport',
    { kind: 'file', id: 'w' },
    {
      name: 'Passport.pdf',
      parents: ['w-folder'],
      owners: [{ permissionId: 'bob', displayName: 'Bob Reed' }],
    },
  );
  const members = Object.fromEntries(
    Object.entries(o.members ?? PEOPLE).map(([id, one]) => [id, reg(one)]),
  );
  const folders = {
    system: reg('system'),
    'system.access': reg('lists'),
    'system.links': reg('links'),
  };
  put('vault.json', { kind: 'vaultdoc' }, {}, { folders });
  if (o.hasAdded) {
    const added = { 'by-bob': reg({ kind: 'file', pageId: 'w' }) };
    const list = { memberId: 'bob', role: reg('full'), items: added };
    put('list', { kind: 'manifest' }, { parents: ['lists'] }, list);
    const open = {
      status: 'active',
      createdBy: 'bob',
      createdAt: '2027-02-01T09:00:00Z',
      expiresAt: '2027-05-01T09:00:00Z',
      permissionId: 'anyoneWithLink',
    };
    const links = {
      near: reg({ ...open, copyFileId: 'near' }),
      far: reg({ ...open, copyFileId: 'far' }),
    };
    put('links.json', { kind: 'links' }, { parents: ['system'] }, { links });
    put('near', { kind: 'linkcopy', id: 'near' }, { parents: ['near-folder'] });
  }
  put('access.json', { kind: 'access' }, { parents: ['system'] }, { members });

  const pick = vi.fn(async ({ fileIds }: { fileIds: string[] }) => fileIds);
  const app = {
    clock: { now: () => NOW },
    http: { serverOffset: () => 0 },
    config: { calendar: true, has: () => false },
    picker: { pick },
    vault: signal<OpenVault | null>(null),
  } as unknown as App;
  const cached = signal(items);
  /** Takes somebody off the roster, as the real `removeMember` does. */
  const strike = (id: string) => {
    const { [id]: gone, ...rest } = members;
    expect(gone).toBeDefined();
    put('access.json', { kind: 'access' }, { parents: ['system'] }, { members: rest });
    cached.value = new Map(items);
  };
  const vault = {
    app,
    id: VAULT,
    driveId: o.driveId ?? null,
    me: 'ann',
    role: 'owner',
    model: createModel(cached, VAULT, 'ann'),
    editable: signal(true),
    docs: { get: (id: string) => items.get(id)?.doc },
    feed: {
      ingest: async (found: string[]) => {
        for (const id of found) put(id, { kind: 'linkcopy', id }, { parents: ['elsewhere'] });
        cached.value = new Map(items);
        return { found, missing: [] };
      },
    },
  } as unknown as OpenVault;
  app.vault.value = vault;
  const show = (findings: Finding[] = [], query = '') => {
    stateOf(vault).found.value = findings;
    mount(
      <AppContext.Provider value={app}>
        <MembersScreen query={new URLSearchParams(query)} />
        <DialogHost />
        <ToastHost />
      </AppContext.Provider>,
    );
  };
  return { pick, show, strike, vault };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  closeDialogs();
  vi.resetAllMocks();
});

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
const field = (name: string | RegExp) => page.getByRole('textbox', { name });
const row = (name: string) => page.getByRole('listitem').filter({ hasText: name }).first();
async function choose(person: string, action: string) {
  await userEvent.click(button(`Actions for ${person}`));
  await userEvent.click(page.getByRole('menuitem', { name: action }));
}

describe('the list', () => {
  it('says who has what, until when, and who they are', async () => {
    const { show } = setup();
    show();
    await expect.element(row('Ann Stone')).toMatchTextContent(/Owner/);
    await expect.element(row('Bob Reed')).toMatchTextContent(/The whole household/);
    // They have added a file.
    await expect.element(row('Bob Reed')).toMatchTextContent(/Has access since/);
    await expect
      .element(page.getByRole('link', { name: 'Record: Robert Reed' }))
      .toHaveAttribute('href', '#/p/w');
    await expect.element(row('Cleo Park')).toMatchTextContent(/Taxes \(can view\)/);
    await expect.element(row('Cleo Park')).toMatchTextContent(/nothing added or changed yet/);
    await expect.element(row('Cleo Park')).toMatchTextContent(/Somebody with full access has to/);
    await expect.element(button('Actions for Ann Stone')).not.toBeInTheDocument();
    await expectAccessible();
  });

  it('offers nothing to somebody whom Google does not let share', async () => {
    const { show } = setup({ canShare: false });
    show([], 'invite=');
    await expect.element(page.getByText(/does not let you decide who has access/)).toBeVisible();
    await expect.element(button('Invite')).not.toBeInTheDocument();
    await expect.element(button('Actions for Bob Reed')).not.toBeInTheDocument();
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('says who can change that in a shared drive', async () => {
    const { show } = setup({ canShare: false, driveId: 'drive' });
    show();
    await expect.element(page.getByText(/“Allow Content managers to share folders”/)).toBeVisible();
    await expectAccessible();
  });

  it('marks who waits, who has lost access and whose time is up', async () => {
    const { bob, cpa } = PEOPLE;
    const members = {
      'pending:1': member({ email: 'dan@example.com' }),
      bob,
      cpa: { ...cpa, expiresAt: '2027-02-28T20:00:00Z' },
      'legacy:1': member({ name: 'Eve', role: 'legacy', manifestId: null }),
    };
    const { show } = setup({ members, driveId: 'drive' });
    show([{ kind: 'missing', id: 'm', itemId: VAULT, memberId: 'bob' }]);
    await expect.element(row('dan@example.com')).toMatchTextContent(/Waiting/);
    await expect.element(page.getByText('Time is up')).toBeVisible();
    await expect.element(page.getByText('No access', { exact: true })).toBeVisible();
    await expect.element(page.getByText('No access yet')).toBeVisible();
    await expect
      .element(page.getByRole('link', { name: 'Named in Legacy access' }))
      .toHaveAttribute('href', '#/legacy');
    await expectAccessible();
  });
});

describe('an invitation', () => {
  const open = async () => {
    const all = setup();
    all.show([], 'invite=');
    await expect.element(page.getByRole('dialog', { name: 'Invite somebody' })).toBeVisible();
    return all;
  };

  it('asks for a new address and for something to share, with what may be shared', async () => {
    const { vault } = await open();
    await userEvent.click(button('Send invitation'));
    await expect.element(page.getByText(/^Enter an email address/)).toBeVisible();
    await userEvent.fill(field(/^Email address/), ' BOB@example.com ');
    await userEvent.click(page.getByRole('radio', { name: /^Partial/ }));
    await userEvent.fill(page.getByLabelText(/^End date/), '2027-02-28');
    await userEvent.click(button('Send invitation'));
    await expect.element(page.getByText(/This person is on the list already/)).toBeVisible();
    await expect.element(page.getByText(/Choose at least one thing/)).toBeVisible();
    await expect.element(page.getByText('Choose today or a later day.')).toBeVisible();
    await expectAccessible();
    expect(invite).not.toHaveBeenCalled();

    // Each message goes once it is not true any more.
    await userEvent.fill(field(/^Email address/), 'dan@example.com');
    await expect.element(page.getByText(/This person is on the list/)).not.toBeInTheDocument();
    await userEvent.fill(page.getByLabelText(/^End date/), '2027-05-01');
    await expect.element(page.getByText('Choose today or a later day.')).not.toBeInTheDocument();
    const search = page.getByRole('combobox', { name: /^What they can see/ });
    await userEvent.fill(search, 'legal');
    await expect.element(page.getByText(/No matches/).first()).toBeInTheDocument();
    await userEvent.fill(search, 'taxes');
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByText(/Choose at least one thing/)).not.toBeInTheDocument();
    // The next one can be typed at once.
    await expect.element(search).toHaveFocus();
    await expect.element(search).toHaveValue('');
    await userEvent.keyboard('passport{Enter}');
    await userEvent.selectOptions(page.getByLabelText('Access to Taxes'), 'Can edit');
    await expectAccessible();
    await userEvent.click(button('Leave out Passport.pdf'));
    await expect.element(button('Leave out Taxes')).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect.element(search).toHaveFocus();
    await userEvent.keyboard('taxes{Enter}');
    await userEvent.selectOptions(page.getByLabelText('Access to Taxes'), 'Can edit');

    vi.mocked(invite).mockResolvedValue({
      joinUrl: 'https://deedbox.test/#/join/1',
      emailFailed: false,
      manageUrl: null,
    });
    await userEvent.click(button('Send invitation'));
    await expect.element(page.getByRole('dialog', { name: 'Invitation sent' })).toBeVisible();
    expect(invite).toHaveBeenCalledExactlyOnceWith(vault, {
      email: 'dan@example.com',
      role: 'partial',
      scope: [{ kind: 'category', id: 'taxes', access: 'edit' }],
      expiresAt: new Date('2027-05-01T23:59:59').toISOString(),
      pageId: null,
    });
    await expect.element(field('Invitation link')).toHaveValue('https://deedbox.test/#/join/1');
    await expectAccessible();
  });

  it('says why Google refused, and what is left to do by hand', async () => {
    await open();
    await userEvent.fill(field(/^Email address/), 'dan@example.com');
    vi.mocked(invite).mockRejectedValueOnce(
      new GoogleError('rate', 403, 'sharingRateLimitExceeded'),
    );
    await userEvent.click(button('Send invitation'));
    await expect.element(page.getByText(/Google allows only so much sharing/)).toBeVisible();
    vi.mocked(invite).mockResolvedValueOnce({
      joinUrl: 'https://deedbox.test/#/join/1',
      emailFailed: true,
      manageUrl: 'https://drive.google.com/drive/folders/drive',
    });
    await userEvent.click(button('Send invitation'));
    await expect
      .element(page.getByRole('dialog', { name: 'Add them in Google Drive' }))
      .toBeVisible();
    await expect
      .element(page.getByRole('link', { name: 'Open Google Drive' }))
      .toHaveAttribute('href', 'https://drive.google.com/drive/folders/drive');
    await expectAccessible();
  });
});

it('says what the rules of a shared drive do not allow, and what to do instead', async () => {
  const { show } = setup({ driveId: 'drive' });
  show([], 'invite=');
  await userEvent.fill(field(/^Email address/), 'dan@example.com');
  const policy = new GoogleError('policy', 403, 'cannotShareTeamDriveOutsideOrganization');
  vi.mocked(invite).mockRejectedValueOnce(policy);
  await userEvent.click(button('Send invitation'));
  await expect.element(page.getByText(/^Google does not allow this address/)).toBeVisible();
  await userEvent.click(page.getByRole('radio', { name: /^Partial/ }));
  await userEvent.fill(page.getByRole('combobox', { name: /^What they can see/ }), 'taxes');
  await userEvent.keyboard('{Enter}');
  vi.mocked(invite).mockRejectedValueOnce(new GoogleError('no-access', 403, 'x'));
  await userEvent.click(button('Send invitation'));
  await expect.element(page.getByText(/You are not allowed to share folders/)).toBeVisible();
});

describe('a member', () => {
  it('is told about when access is narrowed', async () => {
    const { show, vault } = setup();
    show();
    await choose('Bob Reed', 'Change access');
    const note = page.getByText(/goes on until they next open Deedbox/);
    await expect.element(page.getByRole('radio', { name: /^Full/ })).toBeChecked();
    await expect.element(note).not.toBeInTheDocument();
    await userEvent.click(page.getByRole('radio', { name: /^Partial/ }));
    await expect.element(note).toBeVisible();
    await userEvent.click(button('Save'));
    await expect.element(page.getByText(/Choose at least one thing/)).toBeVisible();
    await userEvent.fill(page.getByRole('combobox', { name: /^What they can see/ }), 'taxes');
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByText(/Choose at least one thing/)).not.toBeInTheDocument();
    await expectAccessible();
    vi.mocked(changeMember).mockResolvedValue();
    await userEvent.click(button('Save'));
    await expect.element(page.getByText('The access of Bob Reed is up to date.')).toBeVisible();
    expect(changeMember).toHaveBeenCalledExactlyOnceWith(vault, 'bob', {
      role: 'partial',
      scope: [{ kind: 'category', id: 'taxes', access: 'view' }],
      expiresAt: null,
    });
  });

  it('keeps the exact end when only something else changes', async () => {
    const { show, vault } = setup();
    show();
    await choose('Cleo Park', 'Change access');
    await userEvent.selectOptions(page.getByLabelText('Access to Taxes'), 'Can edit');
    vi.mocked(changeMember).mockResolvedValue();
    await userEvent.click(button('Save'));
    await expect.poll(() => vi.mocked(changeMember).mock.calls.length).toBe(1);
    expect(changeMember).toHaveBeenCalledWith(vault, 'cpa', {
      role: 'partial',
      scope: [{ kind: 'category', id: 'taxes', access: 'edit' }],
      expiresAt: '2027-04-30T20:00:00Z',
    });
  });

  it('is removed after saying what stays, or in Google Drive when it refuses', async () => {
    const { show, strike, vault } = setup();
    show();
    await choose('Bob Reed', 'Remove');
    const dialog = page.getByRole('dialog', { name: 'Remove Bob Reed?' });
    await expect.element(dialog).toMatchTextContent(/Passport\.pdf/);
    await expect.element(dialog).toMatchTextContent(/goes on until they next open Deedbox/);
    vi.mocked(removeMember).mockRejectedValueOnce(new GoogleError('no-access', 403, 'x'));
    await userEvent.click(dialog.getByRole('button', { name: 'Remove' }));
    await expect.element(dialog.getByRole('link', { name: 'Open Google Drive' })).toBeVisible();
    await expectAccessible();
    vi.mocked(removeMember).mockImplementationOnce(async () => {
      strike('bob');
      return { stillOwns: [] };
    });
    await userEvent.click(dialog.getByRole('button', { name: 'Remove' }));
    await expect.element(page.getByText('Bob Reed was removed.')).toBeVisible();
    await expect
      .element(page.getByRole('region', { name: 'Members' }).getByRole('list'))
      .toHaveFocus();
    expect(removeMember).toHaveBeenLastCalledWith(vault, 'bob');
  });
});

it('says what of somebody is still out of reach, and gives access to it first', async () => {
  const { pick, show } = setup({ hasAdded: true });
  show();
  await choose('Bob Reed', 'Remove');
  const dialog = page.getByRole('dialog', { name: 'Remove Bob Reed?' });
  await expect.element(dialog).toMatchTextContent(/2 items from Bob Reed need access/);
  await expect.element(dialog).toMatchTextContent(/1 share link that they made ends as well/);
  await expect.element(dialog).toMatchTextContent(/1 share link that they made goes on working/);
  await expectAccessible();
  await userEvent.click(dialog.getByRole('button', { name: 'Give access' }));
  await expect.element(page.getByText('Deedbox can open 2 more items now.')).toBeVisible();
  expect(pick).toHaveBeenCalledWith({ kind: 'grant', fileIds: ['by-bob', 'far'] });
  await expect.element(dialog).toBeVisible();
  await expect.element(dialog).not.toMatchTextContent(/need access/);
});

it('leads to the folder that an access comes from', async () => {
  const { show } = setup();
  show();
  const around = new GoogleError('no-access', 403, 'they have it from a folder around it');
  const link = page.getByRole('link', { name: 'Open that folder' });
  await choose('Bob Reed', 'Remove');
  vi.mocked(removeMember).mockRejectedValueOnce(around);
  await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Remove' }));
  await expect.element(link).toBeVisible();
  await expectAccessible();
  await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Cancel' }));
  await choose('Bob Reed', 'Change access');
  vi.mocked(changeMember).mockRejectedValueOnce(around);
  await userEvent.click(button('Save'));
  await expect.element(link).toBeVisible();
});

it('says that somebody who is removed stays named in Legacy access', async () => {
  const legacy = { waitMonths: 6, confirmedAt: null, kitPrintedAt: null };
  const { show } = setup({ members: { ...PEOPLE, bob: { ...PEOPLE.bob, legacy } } });
  show();
  await choose('Cleo Park', 'Remove');
  const dialog = page.getByRole('dialog');
  await expect.element(dialog).toMatchTextContent(/Remove Cleo Park\?/);
  await expect.element(dialog).not.toMatchTextContent(/Legacy access/);
  await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  await choose('Bob Reed', 'Remove');
  await expect.element(dialog).toMatchTextContent(/They stay named in Legacy access/);
});

describe('what was shared outside Deedbox', () => {
  const who = (o: Partial<Permission>): Permission => ({
    id: 'eve',
    type: 'user',
    role: 'reader',
    inherited: false,
    ...o,
  });
  const outside = (id: string, itemId: string, permission: Permission | null): Finding => ({
    kind: 'outside',
    id,
    itemId,
    permissionId: permission?.id ?? 'x',
    who: permission,
  });

  it('is named, with what can be done about it', async () => {
    const { show, vault } = setup();
    const eve = outside('1', 'w-folder', who({ displayName: 'Eve', emailAddress: 'eve@x.com' }));
    show([
      eve,
      outside('2', 'passport', who({ id: 'anyoneWithLink', type: 'anyone' })),
      outside('3', 'legal', null),
      { kind: 'limited', id: '4', itemId: 'taxes' },
      { kind: 'missing', id: '5', itemId: VAULT, memberId: 'bob' },
    ]);
    const box = page.getByRole('region', { name: 'Shared outside Deedbox' });
    const one = (text: string) => box.getByRole('listitem').filter({ hasText: text });
    await expect.element(one('Eve (eve@x.com)')).toBeVisible();
    await expect.element(one('Anyone with the link has access to “Passport.pdf”')).toBeVisible();
    await expect.element(one('Somebody has access to “Legal')).toMatchTextContent(/Ask the owner/);
    await expect.element(one('Limited access is switched on for “Taxes”')).toBeVisible();
    await expectAccessible();

    vi.mocked(endOutside).mockRejectedValueOnce(new GoogleError('no-access', 403, 'x'));
    await userEvent.click(one('Eve').getByRole('button', { name: 'End access' }));
    await expect
      .element(one('Eve').getByRole('alert'))
      .toMatchTextContent(/End it in Google Drive/);
    const { found } = stateOf(vault);
    vi.mocked(accept).mockImplementation(async (_, { id }) => {
      found.value = found.value.filter((finding) => finding.id !== id);
    });
    await userEvent.click(one('Eve').getByRole('button', { name: 'Accept' }));
    await expect.element(page.getByText('Accepted.')).toBeVisible();
    await expect.element(box.getByRole('list')).toHaveFocus();
    expect(accept).toHaveBeenCalledExactlyOnceWith(vault, eve);

    vi.mocked(changeMember).mockResolvedValue();
    await userEvent.click(one('Bob').getByRole('button', { name: 'Give access again' }));
    await expect.poll(() => vi.mocked(changeMember).mock.calls[0]?.[1]).toBe('bob');

    found.value = found.value.filter(({ id }) => id === '4');
    await userEvent.click(one('Limited').getByRole('button', { name: 'Accept' }));
    await expect.element(page.getByRole('heading', { name: 'People' })).toHaveFocus();
  });
});
