import type { App } from '../app.ts';
import { isMissing } from '../sync/converge.ts';
import type { PrefsDoc } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';

/** 'trash': the folder in Drive. 'forget': the list of households and this device. */
export type DeleteStep = 'trash' | 'forget';

const prefsOf = (app: App) => app.private.doc<PrefsDoc>('prefs.json');

/**
 * The owner's household goes to the trash of Drive, which keeps it for 30 days. When it stops
 * halfway, calling it again does the rest.
 */
export async function deleteHousehold(
  v: OpenVault,
  onStep: (step: DeleteStep) => void = () => {},
): Promise<void> {
  if (v.role !== 'owner') throw new RangeError('only the owner can delete a household');
  onStep('trash');
  await v.app.drive.update(v.id, { trashed: true });
  onStep('forget');
  await forgetHousehold(v.app, v.id);
}

/** Closes it and removes it from this person's list and this device. Drive keeps what it has. */
export async function forgetHousehold(app: App, id: string): Promise<void> {
  const open = app.vault.peek();
  if (open?.id === id) {
    // First, so that no job or poll writes to the cache after it was emptied.
    open.feed.stop();
    app.vault.value = null;
  }
  await app.cache.wipe(id);
  const session = await app.cache.session.get();
  if (session?.vaultId === id) await app.cache.session.set({ ...session, vaultId: null });
  // Last, because the entry is what a later start goes by when this stops halfway.
  await prefsOf(app).edit((e, prefs) => {
    if (prefs?.vaults?.[id]?.v) e.del(['vaults', id]);
  });
}

/**
 * Forgets the person's own households whose folder is in the trash: a deletion that stopped
 * halfway, or one from another device.
 */
export async function finishDeletions(app: App): Promise<void> {
  const prefs = await prefsOf(app).load();
  const session = await app.cache.session.get();
  for (const [id, entry] of Object.entries(prefs?.vaults ?? {})) {
    if (entry.v?.role !== 'owner' || !(await isTrashed(app, id))) continue;
    // Somebody who trashed the folder by mistake can still restore it with these changes.
    if ((await app.cache.outbox(id)).length > 0) continue;
    // It is open, or about to be. The person then sees that it is gone, and closes it.
    const isOpening =
      session?.vaultId === id && (await app.cache.loadVault(id)).some(({ item }) => item.id === id);
    if (isOpening || app.vault.peek()?.id === id) continue;
    await forgetHousehold(app, id);
  }
}

async function isTrashed(app: App, id: string): Promise<boolean> {
  try {
    return (await app.drive.get(id)).trashed;
  } catch (error) {
    // Not proof of anything: access may only be missing on this account for now.
    if (isMissing(error)) return false;
    throw error;
  }
}
