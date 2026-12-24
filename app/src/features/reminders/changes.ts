import { uuid } from '../../core/ids.ts';
import { complete, nextDue, reopen } from '../../reminders/schedule.ts';
import { derivedId } from '../../inbox/plan.ts';
import { formatDate } from '../../i18n/format.ts';
import { attempt } from '../../shell/attempt.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { toast } from '../../shell/toasts.tsx';
import type { Reminder, ReminderState } from '../../vault/formats.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { createPage, editPage, restorePage } from '../../vault/ops/pages.ts';
import { currentDay } from './day.ts';
import type { Listed } from './listing.ts';
import { t } from './strings.ts';

type State = Partial<ReminderState>;

/** True when it worked. The message offers to put the state back as it was. */
async function setState(
  v: OpenVault,
  { id, page, state }: Listed,
  patch: State,
  message: string,
): Promise<boolean> {
  const put = (next: State) => () => editPage(v, page.id, (e) => e.reminderState(id, next));
  if (!(await attempt(put(patch), t('failed')))) return false;
  const before = Object.fromEntries(
    Object.keys(patch).map((key) => [key, state[key as keyof ReminderState]]),
  );
  toast(message, {
    action: { label: t('undo'), run: () => void attempt(put(before), t('failed')) },
  });
  return true;
}

export function markDone(v: OpenVault, listed: Listed): Promise<boolean> {
  const { reminder, state, title } = listed;
  const doneThrough = complete(reminder, state, currentDay(v.app));
  const next = nextDue(reminder, { doneThrough });
  const message =
    next === null
      ? t('doneToast', { title })
      : t('doneToastNext', { title, date: formatDate(next) });
  return setState(v, listed, { doneThrough }, message);
}

export function markNotDone(v: OpenVault, { id, page, reminder, state }: Listed): Promise<boolean> {
  const doneThrough = reopen(reminder, state);
  return attempt(
    () => editPage(v, page.id, (e) => e.reminderState(id, { doneThrough })),
    t('failed'),
  );
}

export function setMuted(v: OpenVault, listed: Listed, muted: boolean): Promise<boolean> {
  if (muted) return setState(v, listed, { muted }, t('mutedToast', { title: listed.title }));
  const { id, page } = listed;
  return attempt(() => editPage(v, page.id, (e) => e.reminderState(id, { muted })), t('failed'));
}

export async function remove(v: OpenVault, listed: Listed): Promise<boolean> {
  const { id, page, reminder, state, title } = listed;
  if (!(await attempt(() => editPage(v, page.id, (e) => e.reminder(id, null)), t('failed')))) {
    return false;
  }
  const undo = () =>
    editPage(v, page.id, (e) => {
      e.reminder(id, reminder);
      e.reminderState(id, state);
    });
  toast(t('removed', { title }), {
    action: { label: t('undo'), run: () => void attempt(undo, t('failed')) },
  });
  return true;
}

/** Always the same one, so that two devices do not make two. */
export function householdRecordId(v: OpenVault): Promise<string> {
  return derivedId(`${v.id}/household-reminders`);
}

export async function householdRecord(v: OpenVault): Promise<string> {
  const id = await householdRecordId(v);
  await createPage(v, { id, type: 'resources.instructions', title: t('householdRecord') });
  // A member who deletes a record that somebody else owns can only hide it.
  if (!v.model.pages.peek().has(id)) await restorePage(v, id);
  return id;
}

/** Without a record, the dialog asks for one. */
export async function addReminder(v: OpenVault, page: Page | null): Promise<void> {
  const householdId = page ? null : await householdRecordId(v);
  await openDialog(() => import('./ReminderDialog.tsx'), { vault: v, page, householdId });
}

export async function editReminder(v: OpenVault, listed: Listed): Promise<void> {
  await openDialog(() => import('./ReminderDialog.tsx'), {
    vault: v,
    page: listed.page,
    householdId: null,
    listed,
  });
}

/** What somebody has entered. `date` is null when it follows a field of the record. */
export interface Entry extends Pick<Reminder, 'title' | 'notify' | 'repeat' | 'notes'> {
  date: string | null;
}

/** The day that a form shows for a reminder. */
export const shownDate = ({ next, reminder }: Listed): string => next ?? reminder.due;

export async function saveReminder(
  v: OpenVault,
  pageId: string,
  { date, ...entry }: Entry,
  listed?: Listed,
): Promise<void> {
  const doc = v.model.pages.peek().get(pageId)?.doc;
  if (!listed) {
    await editPage(v, pageId, (e) => {
      // Only the record of the household can be archived here, and there nobody would see it.
      if (doc?.archived.v) e.archived(false);
      e.reminder(uuid(), { ...entry, due: date ?? '', auto: null });
    });
    return;
  }
  const { id, reminder } = listed;
  // Its date may have moved since the form opened.
  const latest = doc?.reminders[id]?.v ?? reminder;
  const shown = shownDate(listed);
  // The day shown is the next one, not the first. It only counts as a new first one when somebody
  // changed it, or else a reminder for the 31st would stay on the 28th from February on.
  const isMoved =
    date !== null &&
    (date !== shown || (entry.repeat !== reminder.repeat && shown !== reminder.due));
  await editPage(v, pageId, (e) => {
    e.reminder(id, { ...latest, ...entry, ...(isMoved && { due: date }) });
    if (isMoved) e.reminderState(id, { doneThrough: null });
  });
}
