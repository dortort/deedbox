import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from '../app.ts';
import type { Account, AuthState } from '../google/auth.ts';
import type { DriveItem } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import type { CachedItem, Session } from '../store/cache.ts';
import type { Member } from '../vault/formats.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { cachedRef, createHouseholds, householdName } from './households.ts';
import type { Households } from './households.ts';
import { launch } from './launch.ts';

const ann: Account = {
  memberId: 'ann',
  email: 'ann@example.com',
  name: 'Ann Stone',
  photoUrl: null,
};
const bob: Account = { ...ann, memberId: 'bob', email: 'bob@example.com', name: 'Bob Reed' };
const ref = (id: string, name = id): VaultRef => ({ id, name, driveId: null, role: 'owner' });
const root = (id: string, o: Partial<DriveItem> = {}): CachedItem => ({
  item: { id, name: `Cached ${id}`, ownedByMe: true, capabilities: {}, ...o } as DriveItem,
});
const noAccess = new GoogleError('no-access', 404, 'notFound');

function setup(
  o: { state?: AuthState; session?: Session; items?: CachedItem[]; found?: VaultRef[] } = {},
) {
  const state = signal<AuthState>(o.state ?? { status: 'active', account: ann, expiresAt: 0 });
  let session = o.session ?? null;
  const log: string[] = [];
  const app = {
    auth: {
      state,
      signOut: vi.fn(async () => {
        log.push('auth.signOut');
        state.value = { status: 'signed-out' };
      }),
    },
    cache: {
      session: { get: async () => session, set: vi.fn(async (s: Session) => void (session = s)) },
      loadVault: async () => o.items ?? [],
    },
    vault: signal<OpenVault | null>(null),
  } as unknown as App;
  const stops: string[] = [];
  const vaults = {
    findVaults: vi.fn(async () => o.found ?? []),
    createVault: vi.fn(async (_app: App, c: { name: string }) => ref('new', c.name)),
    openVault: vi.fn(async (_app: App, r: VaultRef) => {
      const feed = { stop: () => void (stops.push(r.id), log.push(`stop ${r.id}`)) };
      const model = { vault: signal({ name: { v: r.name } }) };
      return { id: r.id, role: r.role, model, feed } as unknown as OpenVault;
    }),
  };
  const households = createHouseholds(app, vaults);
  made.push(households);
  return { app, state, vaults, households, stops, log, session: () => session };
}

const made: Households[] = [];
beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => {
  for (const households of made.splice(0)) households.stop();
  launch.value = null;
  vi.restoreAllMocks();
});
const settled = (h: Households, kind: string) =>
  expect.poll(() => h.phase.value.kind, { interval: 1 }).toBe(kind);

describe('after sign-in', () => {
  it('waits while signed out', () => {
    const { households, vaults } = setup({ state: { status: 'signed-out' } });
    expect(households.phase.value.kind).toBe('closed');
    expect(vaults.findVaults).not.toHaveBeenCalled();
  });

  it('offers to create the first household', async () => {
    const { households } = setup();
    expect(households.phase.value.kind).toBe('opening');
    await settled(households, 'create');
  });

  it('opens the only household and remembers it', async () => {
    const { app, households, session } = setup({ found: [ref('v1')] });
    await settled(households, 'open');
    expect(app.vault.value?.id).toBe('v1');
    expect(session()).toEqual({ account: ann, vaultId: 'v1' });
  });

  it('asks when there are several, and reopens the last one', async () => {
    const found = [ref('v1'), ref('v2')];
    const { households } = setup({ found });
    await settled(households, 'choose');
    const again = setup({ found, session: { account: ann, vaultId: 'v2' } });
    await settled(again.households, 'open');
    expect(again.app.vault.value?.id).toBe('v2');
  });

  it('asks for a new household when there is none to choose from', async () => {
    const { households } = setup({ session: { account: ann, vaultId: 'gone' } });
    await settled(households, 'missing');
    await households.choose();
    expect(households.phase.value).toEqual({ kind: 'create', vaults: [] });
  });

  it('says so when the last household is gone, and does not offer to replace it silently', async () => {
    const { households } = setup({ session: { account: ann, vaultId: 'gone' } });
    await settled(households, 'missing');
    expect(households.phase.value).toMatchObject({ name: null, vaults: [] });
  });
});

it('does not offer a household that the person has left', async () => {
  const { app, households } = setup({ found: [{ ...ref('v1'), left: true }, ref('v2')] });
  await settled(households, 'open');
  expect(app.vault.value?.id).toBe('v2');
  await households.choose();
  expect(households.phase.value).toEqual({ kind: 'choose', vaults: [ref('v2')] });
});

describe('from the cache', () => {
  it('opens without asking Drive which households there are', async () => {
    const { app, households, vaults } = setup({
      state: { status: 'expired', account: ann },
      session: { account: ann, vaultId: 'v1' },
      items: [root('v1')],
    });
    await settled(households, 'open');
    expect(vaults.findVaults).not.toHaveBeenCalled();
    expect(vaults.openVault.mock.calls[0]?.[1].name).toBe('Cached v1');
    expect(app.vault.value?.id).toBe('v1');
  });

  it('cachedRef reads the role from the root, or from the manifest of a partial member', () => {
    expect(cachedRef('v', [])).toBeNull();
    expect(cachedRef('v', [root('v', { driveId: 'd' })])).toMatchObject({
      role: 'owner',
      driveId: 'd',
    });
    const editable = { ownedByMe: false, capabilities: { canEdit: true } } as Partial<DriveItem>;
    const readable = { ownedByMe: false, capabilities: { canEdit: false } } as Partial<DriveItem>;
    expect(cachedRef('v', [root('v', editable)])?.role).toBe('full');
    expect(cachedRef('v', [root('v', readable)])?.role).toBe('partial');
    const manifest = {
      item: { id: 'm', appProperties: { 'vf.kind': 'manifest' } } as unknown as DriveItem,
      doc: { vaultName: { v: 'Stone', t: '', by: '' } },
    };
    expect(cachedRef('v', [manifest])).toEqual({
      id: 'v',
      name: 'Stone',
      driveId: null,
      role: 'partial',
    });
  });
});

describe('when opening fails', () => {
  it('tells a lost household from a bad connection', async () => {
    const lost = setup({ found: [ref('v1', 'Stone'), ref('v2')] });
    await settled(lost.households, 'choose');
    lost.vaults.openVault.mockRejectedValueOnce(noAccess);
    await lost.households.open(ref('v1', 'Stone'));
    expect(lost.households.phase.value).toEqual({
      kind: 'missing',
      name: 'Stone',
      vaults: [ref('v2')],
    });

    lost.vaults.openVault.mockRejectedValueOnce(new GoogleError('offline', 0, ''));
    await lost.households.open(ref('v2'));
    expect(lost.households.phase.value).toEqual({ kind: 'failed', offline: true });
    lost.vaults.findVaults.mockRejectedValueOnce(new Error('odd'));
    await lost.households.choose();
    expect(lost.households.phase.value).toEqual({ kind: 'failed', offline: false });
    await lost.households.retry();
    expect(lost.households.phase.value.kind).toBe('choose');
  });

  it('the choice made last wins, and the overtaken vault stops', async () => {
    const { app, households, vaults, stops } = setup({ found: [ref('v1'), ref('v2')] });
    await settled(households, 'choose');
    let arrive: (v: OpenVault) => void = () => {};
    vaults.openVault.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
    const first = households.open(ref('v1'));
    await households.open(ref('v2'));
    arrive({ id: 'v1', feed: { stop: () => void stops.push('v1') } } as unknown as OpenVault);
    await first;
    expect(app.vault.value?.id).toBe('v2');
    expect(stops).toEqual(['v1']);
  });
});

describe('creating', () => {
  it('opens the new household', async () => {
    const { app, households, vaults } = setup();
    await settled(households, 'create');
    await households.create('Stone');
    expect(vaults.createVault).toHaveBeenCalledWith(app, { name: 'Stone' });
    expect(app.vault.value?.id).toBe('new');
  });

  it('after a failure picks up what was left in Drive instead of making a second one', async () => {
    const { app, households, vaults } = setup({ found: [ref('old', 'Stone'), ref('other')] });
    await settled(households, 'choose');
    await households.startCreating();
    vaults.createVault.mockRejectedValueOnce(new Error('connection'));
    await expect(households.create('Stone')).rejects.toThrow('connection');
    expect(households.phase.value.kind).toBe('create');
    vaults.findVaults.mockResolvedValueOnce([ref('old', 'Stone'), ref('half', 'Stone')]);
    await households.create('Stone');
    expect(vaults.createVault).toHaveBeenCalledTimes(1);
    expect(app.vault.value?.id).toBe('half');
  });

  it('after a failure that left nothing it creates again', async () => {
    const { app, households, vaults } = setup();
    await settled(households, 'create');
    vaults.createVault.mockRejectedValueOnce(new Error('connection'));
    await expect(households.create('Stone')).rejects.toThrow('connection');
    await households.create('Stone');
    expect(vaults.createVault).toHaveBeenCalledTimes(2);
    expect(app.vault.value?.id).toBe('new');
  });

  it('does not take what was left in one place for the household in another', async () => {
    const { app, households, vaults } = setup();
    await settled(households, 'create');
    vaults.createVault.mockRejectedValueOnce(new Error('refused'));
    const members = { bob: { email: bob.email } as Member };
    const place = { parentId: 'folder', members };
    await expect(households.create('Stone', place)).rejects.toThrow('refused');
    expect(vaults.createVault).toHaveBeenLastCalledWith(app, { name: 'Stone', ...place });
    vaults.findVaults.mockResolvedValueOnce([ref('half', 'Stone')]);
    await households.create('Stone');
    expect(vaults.createVault).toHaveBeenLastCalledWith(app, { name: 'Stone' });
    expect(app.vault.value?.id).toBe('new');
  });

  it('starts from an open household, which is closed, and knows the others', async () => {
    const { app, households, stops } = setup({ found: [ref('v1')] });
    await settled(households, 'open');
    await households.startCreating();
    expect(households.phase.value).toEqual({ kind: 'create', vaults: [ref('v1')] });
    expect(app.vault.value).toBeNull();
    expect(stops).toEqual(['v1']);
  });

  it('uses the folder that Drive’s New menu named, also when a household is cached', async () => {
    launch.value = { action: 'create', folderId: 'f1', userId: '7' };
    const { app, households, vaults } = setup({
      found: [ref('v1')],
      session: { account: ann, vaultId: 'v1' },
      items: [root('v1')],
    });
    await settled(households, 'create');
    await households.create('Stone');
    expect(vaults.createVault).toHaveBeenCalledWith(app, { name: 'Stone', parentId: 'f1' });
    expect(launch.value).toBeNull();
  });
});

describe('leaving', () => {
  it('closes the household before the cache is wiped', async () => {
    const { app, households, log } = setup({ found: [ref('v1')] });
    await settled(households, 'open');
    await households.signOut();
    expect(log).toEqual(['stop v1', 'auth.signOut']);
    expect(app.vault.value).toBeNull();
    expect(households.phase.value.kind).toBe('closed');
  });

  it('starts over for another account, not for a renewed session', async () => {
    const { app, state, households, vaults } = setup({ found: [ref('v1')] });
    await settled(households, 'open');
    const before = app.vault.value;
    state.value = { status: 'expired', account: ann };
    state.value = { status: 'active', account: { ...ann }, expiresAt: 9 };
    expect(app.vault.value).toBe(before);
    vaults.findVaults.mockResolvedValue([]);
    state.value = { status: 'active', account: bob, expiresAt: 9 };
    expect(app.vault.value).toBeNull();
    await settled(households, 'missing');
  });
});

it('householdName comes from the vault, or from the manifest of a partial member', () => {
  const model = (own: string | null, given: string | null) =>
    ({
      model: {
        vault: signal(own && { name: { v: own } }),
        system: () => signal(given && { vaultName: { v: given } }),
      },
    }) as unknown as OpenVault;
  expect(householdName(model('Stone', null))).toBe('Stone');
  expect(householdName(model(null, 'Reed'))).toBe('Reed');
  expect(householdName(model(null, null))).toBe('');
});
