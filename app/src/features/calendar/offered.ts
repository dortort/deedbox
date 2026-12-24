import { calendarOf, offerOf } from '../../reminders/calendar/state.ts';
import { openReminders } from '../../reminders/calendar/open.ts';
import type { OpenVault } from '../../vault/open.ts';
import { prefsOf } from '../../vault/privateStore.ts';

/** Once there is something to be reminded of, until the person has decided. */
export function isOffered({ app, id, model }: OpenVault): boolean {
  const prefs = prefsOf(app).value.value;
  // Not before it is known what the person has chosen.
  if (!prefs || calendarOf(prefs, id) !== null) return false;
  const offer = offerOf(prefs, id);
  if (offer !== null) return offer === 'gone';
  return [...model.pages.value.values()].some((page) => openReminders(page).length > 0);
}
