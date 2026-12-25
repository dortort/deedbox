import type { App } from '../../app.ts';
import { cachedRef } from '../../shell/households.ts';
import type { PrefsDoc } from '../../vault/formats.ts';
import { findVaults } from '../../vault/open.ts';
import type { VaultRef } from '../../vault/open.ts';
import { prefsOf } from '../../vault/privateStore.ts';

export interface KnownHousehold {
  ref: VaultRef;
  lastOpenedAt: string | null;
}

const withTime = (prefs: PrefsDoc | undefined, refs: VaultRef[]): KnownHousehold[] =>
  refs.map((ref) => ({ ref, lastOpenedAt: prefs?.vaults?.[ref.id]?.v?.lastOpenedAt ?? null }));

/** What this device can open without asking Google, the one opened last first. */
export async function householdsHere(app: App): Promise<KnownHousehold[]> {
  const prefs = prefsOf(app).value.peek();
  const lookUp = async (id: string) => cachedRef(id, await app.cache.loadVault(id));
  const refs = await Promise.all(Object.keys(prefs?.vaults ?? {}).map(lookUp));
  const known = withTime(
    prefs,
    refs.flatMap((ref) => ref ?? []),
  );
  return known.toSorted((a, b) => ((a.lastOpenedAt ?? '') < (b.lastOpenedAt ?? '') ? 1 : -1));
}

export async function householdsInDrive(app: App): Promise<KnownHousehold[]> {
  const refs = await findVaults(app);
  return withTime(
    prefsOf(app).value.peek(),
    refs.filter(({ left }) => !left),
  );
}
