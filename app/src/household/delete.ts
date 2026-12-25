import type { App } from '../app.ts';
import { householdsWithCalendar, removeCalendar } from '../reminders/calendar.ts';
import { endLink, openLinks } from '../sharing/links.ts';
import { stateOf } from '../sharing/drift/state.ts';
import { isPending, removeMember } from '../sharing/members.ts';
import {
  endAllOthers,
  isDenied,
  isOpenToOthers,
  ownerOf,
  refreshAccess,
} from '../sharing/members/access.ts';
import { rosterOf } from '../sharing/roster.ts';
import { isMissing } from '../sync/converge.ts';
import type { Member, ShareLink } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';
import { prefsOf } from '../vault/privateStore.ts';

/**
 * 'links', 'people' and 'calendar' only when there are any. 'trash': the folder in Drive.
 * 'forget': the list of households and this device.
 */
export type DeleteStep = 'links' | 'people' | 'calendar' | 'trash' | 'forget';

/** Nothing could find the calendar once the household is gone, so it has to go first. */
export class CalendarStays extends Error {
  override name = 'CalendarStays';
}

/** The links of others whose copy this person cannot reach. Only who made one can end it. */
export function linksOutOfReach(v: OpenVault): ShareLink[] {
  return openLinks(v)
    .map(([, link]) => link)
    .filter(({ copyFileId, createdBy }) => createdBy !== v.me && !v.model.item(copyFileId));
}

export interface Foreign {
  id: string;
  name: string;
  /** The name of that person. */
  owner: string;
}

/** Files and records of the household that belong to other accounts, which no deletion ends. */
export function ownedByOthers(v: OpenVault): Foreign[] {
  const members = rosterOf(v);
  return [...v.model.items('page'), ...v.model.items('file')].flatMap((item) => {
    const owner = ownerOf(item);
    if (owner === undefined || owner === v.me) return [];
    const name = members[owner]?.name || item.owners?.[0]?.displayName;
    return [
      { id: item.id, name: item.name, owner: name || (item.owners?.[0]?.emailAddress ?? '') },
    ];
  });
}

async function endLinks(v: OpenVault): Promise<void> {
  for (const [id, { createdBy }] of openLinks(v)) {
    try {
      await endLink(v, id);
    } catch (error) {
      if (createdBy === v.me || !isMissing(error)) throw error;
    }
  }
}

/** How many Deedbox knows of whom somebody has let in with Google Drive itself. */
export const outsidersIn = (v: OpenVault): number =>
  stateOf(v)
    .found.peek()
    .filter(({ kind }) => kind === 'outside').length;

/** Who has access besides the owner. */
export function peopleIn(v: OpenVault): [string, Member][] {
  return Object.entries(rosterOf(v)).filter(
    ([id, { role }]) => id !== v.me && ['full', 'partial'].includes(role) && !isPending(id),
  );
}

async function removePeople(v: OpenVault): Promise<void> {
  for (const [id] of peopleIn(v)) {
    try {
      await removeMember(v, id);
    } catch (error) {
      // Google may leave the members of a shared drive to its managers.
      if (v.driveId === null || !isDenied(error)) throw error;
    }
  }
}

/**
 * Ends what works without the household, then puts its folder into the trash of Drive, which keeps
 * it for 30 days. When it stops halfway, calling it again does the rest.
 */
export async function deleteHousehold(
  v: OpenVault,
  onStep: (step: DeleteStep) => void = () => {},
): Promise<void> {
  if (v.role !== 'owner') throw new RangeError('only the owner can delete a household');
  const { app, id, feed, model } = v;
  // Others may have made a link or let somebody in since this device last heard of it.
  await feed.ingest([...model.items('links'), ...model.items('access')].map((item) => item.id));
  if (openLinks(v).length > 0) {
    onStep('links');
    await endLinks(v);
  }
  // Whoever was let in directly would keep that access while the folder is in the trash.
  if (peopleIn(v).length > 0 || isOpenToOthers(v, await refreshAccess(v))) {
    onStep('people');
    await removePeople(v);
    await endAllOthers(v);
  }
  if ((await householdsWithCalendar(app)).includes(id)) {
    onStep('calendar');
    if (!(await removeCalendar(app, id))) throw new CalendarStays();
  }
  onStep('trash');
  await app.drive.update(id, { trashed: true });
  onStep('forget');
  await forgetHousehold(app, id);
}

/** Closes it and removes it from this person's list and this device. Drive keeps what it has. */
export async function forgetHousehold(
  app: App,
  id: string,
  o: { keepUnsent?: boolean } = {},
): Promise<void> {
  const open = app.vault.peek();
  if (open?.id === id) {
    // First, so that no job or poll writes to the cache after it was emptied.
    open.feed.stop();
    app.vault.value = null;
  }
  const isKept = o.keepUnsent === true && (await app.cache.outbox(id)).length > 0;
  if (!isKept) await app.cache.wipe(id);
  const session = await app.cache.session.get();
  if (session?.vaultId === id) await app.cache.session.set({ ...session, vaultId: null });
  // Last, because the entry is what a later start goes by when this stops halfway.
  await prefsOf(app).edit((e, prefs) => {
    for (const map of ['gmail', 'gmailRuns'] as const) {
      for (const [key, entry] of Object.entries(prefs?.[map] ?? {})) {
        if (entry.v && key.startsWith(`${id}/`)) e.del([map, key]);
      }
    }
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
