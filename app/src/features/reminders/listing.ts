import { registryLabel } from '../../i18n/messages.ts';
import { isPressing, nextDue, whenOf } from '../../reminders/schedule.ts';
import type { When } from '../../reminders/schedule.ts';
import { live } from '../../sync/registers.ts';
import type { Reminder, ReminderState } from '../../vault/formats.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { canAddTo } from '../../vault/rights.ts';
import { currentDay } from './day.ts';

/** Where a reminder for the whole household goes. */
export const HOUSEHOLD_CATEGORY = 'resources';

export interface Listed {
  id: string;
  page: Page;
  reminder: Reminder;
  state: ReminderState;
  title: string;
  /** Null when it is done. */
  next: string | null;
  when: When;
  isPressing: boolean;
}

export const NO_STATE: ReminderState = { doneThrough: null, muted: false };

/** One that nobody has renamed is in the language of the interface. */
export function titleOf({ auto, title }: Reminder, { type }: Page): string {
  const rule = type?.reminders.find(({ id }) => id === auto);
  return rule?.title === title ? registryLabel(title) : title;
}

export function remindersOn(page: Page, today: string): Listed[] {
  return Object.entries(live(page.doc.reminders)).flatMap(([id, { v: reminder }]) => {
    if (!reminder) return [];
    const state = page.doc.reminderState[id]?.v ?? NO_STATE;
    return {
      id,
      page,
      reminder,
      state,
      title: titleOf(reminder, page),
      next: nextDue(reminder, state),
      when: whenOf(reminder, state, today),
      isPressing: !state.muted && isPressing(reminder, state, today),
    };
  });
}

function byDate(a: Listed, b: Listed): number {
  if (a.next !== null && b.next !== null && a.next !== b.next) return a.next < b.next ? -1 : 1;
  return a.title.localeCompare(b.title);
}

/** The latest first, because that is the one somebody wants to look up or take back. */
function byLastDone(a: Listed, b: Listed): number {
  const [x, y] = [a, b].map(({ state }) => state.doneThrough ?? '');
  return (y ?? '').localeCompare(x ?? '') || a.title.localeCompare(b.title);
}

export interface Grouped {
  open: { when: Exclude<When, 'done'>; items: Listed[] }[];
  done: Listed[];
  muted: Listed[];
}

export function grouped(all: readonly Listed[]): Grouped {
  const loud = all.filter(({ state }) => !state.muted);
  return {
    open: (['overdue', 'week', 'month', 'later'] as const)
      .map((when) => ({ when, items: loud.filter((one) => one.when === when).toSorted(byDate) }))
      .filter(({ items }) => items.length > 0),
    done: loud.filter(({ when }) => when === 'done').toSorted(byLastDone),
    muted: all.filter(({ state }) => state.muted).toSorted(byDate),
  };
}

/** Of the whole household, or of what is shared of it. An archived record reminds nobody. */
export function allReminders(v: OpenVault): Listed[] {
  const today = currentDay(v.app);
  return [...v.model.pages.value.values()]
    .filter(({ doc }) => doc.archived.v !== true)
    .flatMap((page) => remindersOn(page, today));
}

export function pressingCount(v: OpenVault): number {
  return allReminders(v).filter((one) => one.isPressing).length;
}

export function canChange(v: OpenVault, page: Page): boolean {
  return v.editable.value && page.can.canEdit;
}

/** The records that this person can add a reminder to. */
export function openRecords(v: OpenVault): Page[] {
  return [...v.model.pages.value.values()].filter(
    (page) => canChange(v, page) && page.doc.archived.v !== true,
  );
}

export function canAdd(v: OpenVault): boolean {
  return openRecords(v).length > 0 || canAddTo(v, HOUSEHOLD_CATEGORY);
}
