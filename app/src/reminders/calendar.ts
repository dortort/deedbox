import type { App } from '../app.ts';
import { createCalendar } from '../google/calendar.ts';
import type { Calendar } from '../google/calendar.ts';
import { GoogleError } from '../google/http.ts';
import { isMissing } from '../sync/converge.ts';
import type { OpenVault } from '../vault/open.ts';
import { prefsOf } from '../vault/privateStore.ts';
import { isOwnEvent, wantedEvents } from './calendar/events.ts';
import type { WantedEvent } from './calendar/events.ts';
import { calendarOf, offerKey } from './calendar/state.ts';
import type { Offer } from './calendar/state.ts';
import { t } from './calendar/strings.ts';

/** What a household has in the calendar of this person, as this tab has left it. */
const mirrored = new WeakMap<OpenVault, { calendarId: string; wanted: string }>();

/** Nothing may write to a calendar while it is being made or deleted. */
const lockOf = (vaultId: string) => `calendar:${vaultId}`;

const isGone = (error: unknown) =>
  error instanceof GoogleError && (error.status === 404 || error.status === 410);

async function unlessGone(work: Promise<unknown>): Promise<void> {
  try {
    await work;
  } catch (error) {
    if (!isGone(error)) throw error;
  }
}

/** Succeeds when it was deleted before. */
export const deleteCalendar = (app: App, calendarId: string): Promise<void> =>
  unlessGone(createCalendar(app).calendars.delete(calendarId));

/**
 * Makes the calendar of this person for the household. False when Google was not given the
 * permission. It may open Google's window, so call it straight from a click.
 */
export async function turnOnCalendar(v: OpenVault): Promise<boolean> {
  const { app, id: vaultId, model } = v;
  if (!(await allowCalendar(app))) return false;
  const prefs = prefsOf(app);
  await app.locks.run(lockOf(vaultId), async () => {
    // Another device may have made one since this one last looked.
    if (calendarOf(await prefs.load(), vaultId) !== null) return;
    const { timeZone } = new Intl.DateTimeFormat().resolvedOptions();
    const summary = calendarName(model.vault.peek()?.name.v ?? '');
    const { id } = await createCalendar(app).calendars.insert({ summary, timeZone });
    await prefs.edit((e) => {
      e.set(['calendars', vaultId], id);
      e.del(['ui', offerKey(vaultId)]);
    });
  });
  return true;
}

export const calendarName = (household: string): string => t('calendarName', { name: household });

/** Asks Google only when needed. Call it straight from a click. */
export async function allowCalendar({ auth }: App): Promise<boolean> {
  const isReady = auth.state.peek().status === 'active' && auth.hasScope('calendar');
  return isReady || auth.requestScope('calendar');
}

export function setOffer(app: App, vaultId: string, offer: Offer): Promise<void> {
  return prefsOf(app).edit((e) => e.set(['ui', offerKey(vaultId)], offer));
}

/**
 * Deletes the calendar of this person for a household. While that fails, the entry stays, because
 * nothing else can find the calendar.
 */
export async function removeCalendar(app: App, vaultId: string): Promise<boolean> {
  const prefs = prefsOf(app);
  try {
    await app.locks.run(lockOf(vaultId), async () => {
      const calendarId = calendarOf(await prefs.load(), vaultId);
      if (calendarId === null) return;
      await deleteCalendar(app, calendarId);
      await prefs.edit((e) => e.del(['calendars', vaultId]));
    });
    return true;
  } catch (error) {
    console.warn(error);
    return false;
  }
}

/** The households that this person has a calendar for. */
export async function householdsWithCalendar(app: App): Promise<string[]> {
  if (!app.config.calendar) return [];
  const prefs = prefsOf(app);
  // Without a session there is only what this device remembers, and asking would wait for one.
  const isActive = app.auth.state.peek().status === 'active';
  const known = isActive ? await prefs.load().catch(() => prefs.value.peek()) : prefs.value.peek();
  return Object.entries(known?.calendars ?? {}).flatMap(([id, { v }]) => (v ? [id] : []));
}

/** The households whose calendar goes on although this person no longer has full access to them. */
export async function leftCalendars(app: App): Promise<{ vaultId: string; name: string | null }[]> {
  const prefs = await prefsOf(app).load();
  const left: { vaultId: string; name: string | null }[] = [];
  for (const [vaultId, entry] of Object.entries(prefs?.calendars ?? {})) {
    if (!entry.v || (await isFullMember(app, vaultId))) continue;
    left.push({ vaultId, name: prefs?.vaults?.[vaultId]?.v?.name || null });
  }
  return left;
}

async function isFullMember(app: App, vaultId: string): Promise<boolean> {
  try {
    const { trashed, capabilities } = await app.drive.get(vaultId);
    return !trashed && capabilities.canEdit;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

/** The job: brings the calendar of this person in line with the reminders of the household. */
export async function mirrorReminders(
  v: OpenVault,
  signal: AbortSignal,
  appUrl: string,
): Promise<void> {
  const { app, feed, id: vaultId, model } = v;
  if (!app.config.calendar || !app.auth.hasScope('calendar')) return;
  const prefs = prefsOf(app);
  const events = () => wantedEvents(vaultId, model.pages.peek().values(), appUrl);
  const name = () => calendarName(model.vault.peek()?.name.v ?? '');
  const last = mirrored.get(v);
  if (last && last.calendarId === calendarOf(prefs.value.peek(), vaultId)) {
    if (last.wanted === summaryOf(name(), await events())) return;
  }

  await app.locks.run(lockOf(vaultId), async () => {
    const calendarId = calendarOf(await prefs.load(), vaultId);
    if (calendarId === null) return;
    // What this device has not heard of yet could undo what another device has put there.
    await feed.poll();
    if (feed.status.peek() !== 'idle')
      throw new Error('The household could not be brought up to date');
    const wanted = await events();
    const summary = name();
    const calendar = createCalendar(app);
    try {
      // People look for the calendar by the name that Settings shows them.
      const present = await calendar.calendars.get(calendarId);
      if (present.summary !== summary) await calendar.calendars.patch(calendarId, { summary });
      await reconcile(calendar, calendarId, wanted, signal);
    } catch (error) {
      if (!isGone(error) || (await exists(calendar, calendarId))) throw error;
      await noteGone(app, vaultId, calendarId);
      return;
    }
    mirrored.set(v, { calendarId, wanted: summaryOf(summary, wanted) });
  });
}

const summaryOf = (name: string, wanted: ReadonlyMap<string, WantedEvent>): string =>
  [name, ...Array.from(wanted, ([id, { hash }]) => `${id} ${hash}`).toSorted()].join('\n');

async function exists({ calendars }: Calendar, calendarId: string): Promise<boolean> {
  try {
    await calendars.get(calendarId);
    return true;
  } catch (error) {
    if (isGone(error)) return false;
    throw error;
  }
}

/** Turns it off, unless this person has just done that on another device, or made a new one. */
async function noteGone(app: App, vaultId: string, calendarId: string): Promise<void> {
  const prefs = prefsOf(app);
  await prefs.load();
  await prefs.edit((e, now) => {
    if (calendarOf(now, vaultId) !== calendarId) return;
    e.del(['calendars', vaultId]);
    e.set(['ui', offerKey(vaultId)], 'gone' satisfies Offer);
  });
}

async function reconcile(
  { events }: Calendar,
  calendarId: string,
  wanted: ReadonlyMap<string, WantedEvent>,
  signal: AbortSignal,
): Promise<void> {
  const present = new Map<string, string | undefined>();
  for await (const { id, extendedProperties } of events.list(calendarId)) {
    // What the person has put there is theirs.
    if (isOwnEvent(id)) present.set(id, extendedProperties?.private['vfHash']);
  }
  const patch = (id: string, event: WantedEvent['event']) =>
    // An event that was deleted keeps its ID for a while, and comes back confirmed.
    events.patch(calendarId, id, { recurrence: null, ...event, status: 'confirmed' });

  for (const [id, { event, hash }] of wanted) {
    signal.throwIfAborted();
    if (present.has(id)) {
      if (present.get(id) !== hash) await patch(id, event);
      continue;
    }
    try {
      await events.insert(calendarId, { id, ...event });
    } catch (error) {
      if (!(error instanceof GoogleError) || error.kind !== 'conflict') throw error;
      await patch(id, event);
    }
  }
  for (const id of present.keys()) {
    signal.throwIfAborted();
    if (!wanted.has(id)) await unlessGone(events.delete(calendarId, id));
  }
}
