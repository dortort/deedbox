import { isDate } from '../core/dates.ts';
import { live } from '../sync/registers.ts';
import type { Reminder } from '../vault/formats.ts';
import type { Page } from '../vault/model.ts';
import { nextDue } from './schedule.ts';

export interface OpenReminder {
  id: string;
  reminder: Reminder;
  /** The first occurrence that nobody has marked done. */
  next: string;
}

/** What a record still reminds of. Nothing that is muted, and nothing once it is archived. */
export function openReminders({ doc }: Page): OpenReminder[] {
  if (doc.archived.v) return [];
  return Object.entries(live(doc.reminders)).flatMap(([id, { v: reminder }]) => {
    const state = doc.reminderState[id]?.v;
    if (!reminder || !isDate(reminder.due) || state?.muted) return [];
    const next = nextDue(reminder, state);
    return next === null ? [] : [{ id, reminder, next }];
  });
}
