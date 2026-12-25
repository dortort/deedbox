import type { App } from '../../app.ts';
import { forgetHousehold } from '../../household/delete.ts';
import { householdsWithCalendar, removeCalendar } from '../../reminders/calendar.ts';
import { leftVaults, markLeft } from '../../vault/open.ts';
import type { OpenVault } from '../../vault/open.ts';
import { prefsOf } from '../../vault/privateStore.ts';

/**
 * For everybody but the owner. False when the reminder calendar of this person could not be
 * deleted: nothing else has happened then, because nothing could find the calendar afterwards.
 */
export async function leaveHousehold({ app, id, role }: OpenVault): Promise<boolean> {
  if (role === 'owner') throw new RangeError('the owner deletes a household instead');
  const hasCalendar = (await householdsWithCalendar(app)).includes(id);
  if (hasCalendar && !(await removeCalendar(app, id))) return false;
  await markLeft(app, id);
  await forgetHousehold(app, id);
  return true;
}

/** Removes from this device what the person has left on another one. */
export async function finishLeaving(app: App): Promise<void> {
  const prefs = await prefsOf(app).load();
  const session = await app.cache.session.get();
  for (const id of leftVaults(prefs)) {
    // It is open, or about to be, for somebody who is reading in it.
    if (session?.vaultId === id || app.vault.peek()?.id === id) continue;
    // Somebody who joins again can still send these.
    if ((await app.cache.outbox(id)).length === 0) await app.cache.wipe(id);
  }
}
