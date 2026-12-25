import { computed, effect, signal, untracked } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { App } from '../app.ts';
import { GoogleError } from '../google/http.ts';
import { accessNow, seemsLost } from '../household/access.ts';
import type { CachedItem } from '../store/cache.ts';
import type { ManifestDoc, Member } from '../vault/formats.ts';
import { createVault, findVaults, openVault } from '../vault/open.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { launch } from './launch.ts';
import { navigate } from './router.ts';

export type Phase =
  | { kind: 'closed' }
  /** Asking Drive which households there are. Needs a token. */
  | { kind: 'looking' }
  | { kind: 'opening' }
  | { kind: 'open' }
  | { kind: 'choose'; vaults: VaultRef[] }
  | { kind: 'create'; vaults: VaultRef[] }
  | { kind: 'missing'; name: string | null; vaults: VaultRef[] }
  | { kind: 'failed'; offline: boolean };

/** The folder a household is made in, with the people who can open that folder already. */
export interface Place {
  parentId: string;
  members?: Record<string, Member>;
}

/** Which household this tab shows. The open one is in `app.vault`. */
export interface Households {
  phase: ReadonlySignal<Phase>;
  open(ref: VaultRef): Promise<void>;
  /** Rejects when the household could not be created. Without a place it is made in My Drive. */
  create(name: string, place?: Place): Promise<void>;
  /** Shows the form for a new household. An open one is closed first. */
  startCreating(): Promise<void>;
  /** Looks again, and shows the list even when there is only one. With none, it asks for one. */
  choose(): Promise<void>;
  retry(): Promise<void>;
  /** Edits on this device that Drive does not have yet, in any household. */
  unsaved(): Promise<number>;
  signOut(): Promise<void>;
  stop(): void;
}

/** What the cache knows of a household, so that it can open before there is a token. */
export function cachedRef(vaultId: string, items: readonly CachedItem[]): VaultRef | null {
  const root = items.find(({ item }) => item.id === vaultId)?.item;
  if (root) {
    const role = root.ownedByMe ? 'owner' : root.capabilities.canEdit ? 'full' : 'partial';
    return { id: vaultId, name: root.name, driveId: root.driveId ?? null, role };
  }
  // A partial member cannot see the root, only the manifest they were given.
  const manifest = items.find(({ item }) => item.appProperties?.['vf.kind'] === 'manifest');
  const doc = manifest?.doc as unknown as ManifestDoc | undefined;
  if (!manifest || !doc) return null;
  const driveId = manifest.item.driveId ?? null;
  return { id: vaultId, name: doc.vaultName.v ?? '', driveId, role: 'partial' };
}

const vaultFunctions = { createVault, findVaults, openVault };

export function createHouseholds(
  app: App,
  vaults: typeof vaultFunctions = vaultFunctions,
): Households {
  const phase = signal<Phase>({ kind: 'closed' });
  const memberId = computed(() => {
    const state = app.auth.state.value;
    return state.status === 'signed-out' ? null : state.account.memberId;
  });
  /** Only the newest attempt may change what is shown. */
  let attempt = 0;
  /** Set by a creation that failed, which may have left a household behind in Drive. */
  let halfMade: { name: string; parentId: string | undefined; known: Set<string> } | null = null;

  const close = () => {
    app.vault.peek()?.feed.stop();
    app.vault.value = null;
  };

  const begin = (kind: 'looking' | 'opening') => {
    attempt += 1;
    const mine = attempt;
    phase.value = { kind };
    return () => mine === attempt;
  };

  const fail = (error: unknown) => {
    // The screen only says that it did not work. This is for whoever is asked why.
    console.warn(error);
    const offline = error instanceof GoogleError && error.kind === 'offline';
    phase.value = { kind: 'failed', offline };
  };

  const known = (): VaultRef[] => {
    const shown = phase.peek();
    return 'vaults' in shown ? shown.vaults : [];
  };

  const open = async (ref: VaultRef) => {
    const others = known().filter((other) => other.id !== ref.id);
    const current = begin('opening');
    close();
    try {
      const vault = await vaults.openVault(app, ref);
      if (!current()) {
        vault.feed.stop();
        return;
      }
      const state = app.auth.state.peek();
      if (state.status !== 'signed-out') {
        await app.cache.session.set({ account: state.account, vaultId: ref.id });
      }
      if (!current()) {
        vault.feed.stop();
        return;
      }
      app.vault.value = vault;
      phase.value = { kind: 'open' };
    } catch (error) {
      if (!current()) return;
      if (error instanceof GoogleError && error.kind === 'no-access') {
        phase.value = { kind: 'missing', name: ref.name || null, vaults: others };
      } else {
        fail(error);
      }
    }
  };

  const look = async (lastId: string | null, show?: 'list' | 'create') => {
    const current = begin('looking');
    try {
      const found = (await vaults.findVaults(app)).filter((ref) => !ref.left);
      if (!current()) return;
      if (show === 'create' || launch.peek()?.action === 'create') {
        phase.value = { kind: 'create', vaults: found };
        return;
      }
      const last = found.find((ref) => ref.id === lastId);
      const only = found.length === 1 ? found[0] : undefined;
      if (show === 'list' && found.length > 0) phase.value = { kind: 'choose', vaults: found };
      else if (last) await open(last);
      else if (lastId) phase.value = { kind: 'missing', name: null, vaults: found };
      else if (only) await open(only);
      else phase.value = { kind: found.length > 0 ? 'choose' : 'create', vaults: found };
    } catch (error) {
      if (current()) fail(error);
    }
  };

  const start = async () => {
    const current = begin('opening');
    try {
      const session = await app.cache.session.get();
      const lastId = session?.vaultId ?? null;
      const items = lastId ? await app.cache.loadVault(lastId) : [];
      if (!current()) return;
      const cached = lastId ? cachedRef(lastId, items) : null;
      if (cached && launch.peek()?.action !== 'create') await open(cached);
      else await look(lastId);
    } catch (error) {
      if (current()) fail(error);
    }
  };

  /** Closes a household that others have closed to this person, or opens what is left of it. */
  const follow = async (v: OpenVault, name: string) => {
    const now = await accessNow(v);
    if (app.vault.peek() !== v || now?.role === v.role) return;
    const current = begin('opening');
    close();
    navigate('/', { replace: true });
    const show = (others: VaultRef[]) => {
      if (current()) phase.value = { kind: 'missing', name: name || null, vaults: others };
    };
    if (!now) show([]);
    try {
      const { forgetHousehold } = await import('../household/delete.ts');
      await forgetHousehold(app, v.id, { keepUnsent: true });
      if (!now) show((await vaults.findVaults(app)).filter((ref) => !ref.left && ref.id !== v.id));
      else if (current()) await open(now);
    } catch (error) {
      if (now && current()) fail(error);
      else console.warn(error);
    }
  };

  const stopWatching = effect(() => {
    const v = app.vault.value;
    if (!v) return undefined;
    // The household no longer says what it is called once it is out of reach.
    const name = untracked(() => householdName(v));
    let asking = false;
    return effect(() => {
      // Drive can be behind, or out of reach. It is then asked again after the next poll that works.
      const isLost = seemsLost(v) && v.feed.status.value === 'idle';
      if (asking || !isLost) return;
      asking = true;
      follow(v, name)
        .catch((error: unknown) => console.warn(error))
        .finally(() => {
          asking = false;
        });
    });
  });

  const stopFollowing = effect(() => {
    const id = memberId.value;
    untracked(() => {
      close();
      halfMade = null;
      if (id !== null) {
        void start();
        return;
      }
      attempt += 1;
      phase.value = { kind: 'closed' };
    });
  });

  return {
    phase,
    open,
    async create(name, place) {
      const target = launch.peek();
      const launched = target?.action === 'create' ? { parentId: target.folderId } : undefined;
      const { parentId, members }: Partial<Place> = place ?? launched ?? {};
      let ref: VaultRef | undefined;
      if (halfMade?.name === name && halfMade.parentId === parentId) {
        const before = halfMade.known;
        const found = await vaults.findVaults(app);
        ref = found.find((other) => other.name === name && !before.has(other.id));
      }
      const before = halfMade?.known ?? new Set(known().map((other) => other.id));
      try {
        ref ??= await vaults.createVault(app, {
          name,
          ...(parentId && { parentId }),
          ...(members && { members }),
        });
      } catch (error) {
        halfMade = { name, parentId, known: before };
        throw error;
      }
      halfMade = null;
      if (target?.action === 'create') launch.value = null;
      await open(ref);
    },
    async startCreating() {
      if ('vaults' in phase.peek()) {
        phase.value = { kind: 'create', vaults: known() };
        return;
      }
      close();
      await look(null, 'create');
    },
    async choose() {
      close();
      await look(null, 'list');
    },
    retry: start,
    unsaved: () => app.cache.unsent(),
    async signOut() {
      attempt += 1;
      // First, so that no job or poll writes to the cache while it is being wiped.
      close();
      phase.value = { kind: 'closed' };
      await app.auth.signOut();
    },
    stop() {
      stopFollowing();
      stopWatching();
      attempt += 1;
      close();
    },
  };
}

export function householdName(v: OpenVault): string {
  const own = v.model.vault.value?.name.v;
  return own ?? v.model.system<ManifestDoc>('manifest').value?.vaultName.v ?? '';
}

export const HouseholdsContext = createContext<Households | null>(null);

export function useHouseholds(): Households {
  const households = useContext(HouseholdsContext);
  if (!households) throw new Error('useHouseholds needs the shell around it');
  return households;
}
