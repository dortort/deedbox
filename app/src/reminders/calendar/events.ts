import type { Repeat } from '@deedbox/registry/fields.ts';
import { HIDDEN, hide, hideLong, hideNumbers, secretsOf } from '../../ask/hidden.ts';
import { addDays } from '../../core/dates.ts';
import { canonicalJson } from '../../core/json.ts';
import type { EventInput } from '../../google/calendar.ts';
import type { Reminder } from '../../vault/formats.ts';
import type { Page } from '../../vault/model.ts';
import { openReminders } from '../open.ts';
import { t } from './strings.ts';

export interface WantedEvent {
  /** Of everything that should bring an update when it changes. */
  hash: string;
  event: EventInput;
}

const NOTICE: Record<Reminder['notify'][number], number> = { P0D: 0, P7D: 10_080 };

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The same on every device of a person, so that none of them makes a second event. */
export async function eventId(
  vaultId: string,
  pageId: string,
  reminderId: string,
): Promise<string> {
  return `db${(await sha256(`${vaultId}|${pageId}|${reminderId}`)).slice(0, 40)}`;
}

/** Whether Deedbox has made it. Not so for a single day of a series that somebody has changed. */
export const isOwnEvent = (id: string): boolean => /^db[0-9a-f]{40}$/.test(id);

/** Counted from the first date, because a series can go on from a month that is too short for it. */
export function recurrenceOf(due: string, repeat: Repeat): string[] | null {
  if (repeat === 'NONE') return null;
  const day = Number(due.slice(8));
  const last = 'BYSETPOS=-1';
  if (repeat === 'YEARLY' && due.endsWith('-02-29')) {
    return [`RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=28,29;${last}`];
  }
  if (repeat === 'MONTHLY' && day > 28) {
    const days = [28, 29, 30, 31].filter((other) => other <= day);
    return [`RRULE:FREQ=MONTHLY;BYMONTHDAY=${days.join(',')};${last}`];
  }
  return [`RRULE:FREQ=${repeat}`];
}

interface EventText {
  summary: string;
  lines: string[];
}

/**
 * Devices where a record is locked must write the same as those where it is open, or they would
 * overwrite each other for ever. So a record with sealed values counts as locked everywhere.
 */
function textOf(page: Page, { title, notes }: Reminder): EventText {
  if (page.category === 'passwords') {
    return { summary: t('eventSecret'), lines: [t('eventSecretHelp')] };
  }
  const { fields, accountNumbers } = page.doc;
  const isSealed = [...Object.values(fields), ...Object.values(accountNumbers)].some(
    ({ e, del }) => e !== undefined && !del,
  );
  const secrets = isSealed ? [] : secretsOf(page);
  const cover = (text: string) => {
    const covered = hide(hideNumbers(text), secrets);
    return (isSealed ? hideLong(covered) : covered).replaceAll(HIDDEN, t('eventHidden'));
  };
  const lines = [t('eventRecord', { title: cover(page.title) })];
  if (notes && !isSealed) lines.push('', cover(notes));
  return { summary: cover(title), lines };
}

async function wantedEvent(
  page: Page,
  { reminder, next }: ReturnType<typeof openReminders>[number],
  url: string,
): Promise<WantedEvent> {
  const { summary, lines } = textOf(page, reminder);
  const recurrence = recurrenceOf(reminder.due, reminder.repeat);
  const overrides = reminder.notify.map((notice) => ({
    method: 'email' as const,
    minutes: NOTICE[notice],
  }));
  const event = {
    summary,
    start: { date: next },
    end: { date: addDays(next, 1) },
    transparency: 'transparent' as const,
    ...(recurrence && { recurrence }),
    reminders: { useDefault: false as const, overrides },
  };
  // Without the address, which differs between copies of the app and is no reason for an update.
  const hash = await sha256(canonicalJson({ event, lines }));
  const description = [...lines, '', t('eventLink', { url })].join('\n');
  const extendedProperties = { private: { vfHash: hash } };
  return { hash, event: { ...event, description, extendedProperties } };
}

/** By event ID, for everything in the household that is still to be done. */
export async function wantedEvents(
  vaultId: string,
  pages: Iterable<Page>,
  appUrl: string,
): Promise<Map<string, WantedEvent>> {
  const all = Array.from(pages, (page) =>
    openReminders(page).map(
      async (open) =>
        [
          await eventId(vaultId, page.id, open.id),
          await wantedEvent(page, open, `${appUrl}#/p/${encodeURIComponent(page.id)}`),
        ] as const,
    ),
  );
  return new Map(await Promise.all(all.flat()));
}
