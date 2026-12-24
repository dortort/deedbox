import { addDays, nextOccurrence } from '../core/dates.ts';
import type { Reminder, ReminderState } from '../vault/formats.ts';

type Timed = Pick<Reminder, 'due' | 'repeat'>;
type Done = Pick<ReminderState, 'doneThrough'> | null | undefined;

/** The first occurrence that is still open, or null when everything is done. */
export function nextDue({ due, repeat }: Timed, state: Done): string | null {
  return nextOccurrence(due, repeat, state?.doneThrough ?? null);
}

export function isOverdue(reminder: Timed, state: Done, today: string): boolean {
  const next = nextDue(reminder, state);
  return next !== null && next < today;
}

/** Whether somebody should look at it now: from a week before, if that is wanted, and from the day. */
export function isPressing(
  reminder: Timed & Pick<Reminder, 'notify'>,
  state: Done,
  today: string,
): boolean {
  const next = nextDue(reminder, state);
  return next !== null && next <= (reminder.notify.includes('P7D') ? addDays(today, 7) : today);
}

/**
 * The new `doneThrough` when somebody says that it is done. That covers every occurrence that has
 * passed, so that nobody has to catch up one by one, or else the next one ahead of its day.
 */
export function complete({ due, repeat }: Timed, state: Done, today: string): string | null {
  let done = nextOccurrence(due, repeat, state?.doneThrough ?? null);
  if (done === null) return state?.doneThrough ?? null;
  for (;;) {
    const next = nextOccurrence(due, repeat, done);
    if (next === null || next > today) return done;
    done = next;
  }
}

/** The new `doneThrough` that opens the last occurrence again. */
export function reopen({ due }: Timed, state: Done): string | null {
  const done = state?.doneThrough ?? null;
  return done === null || done <= due ? null : addDays(done, -1);
}

export type When = 'overdue' | 'week' | 'month' | 'later' | 'done';

export function whenOf(reminder: Timed, state: Done, today: string): When {
  const next = nextDue(reminder, state);
  if (next === null) return 'done';
  if (isOverdue(reminder, state, today)) return 'overdue';
  if (next < addDays(today, 7)) return 'week';
  return next < addDays(today, 30) ? 'month' : 'later';
}
