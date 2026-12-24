import type { PageType } from '@deedbox/registry';
import { normaliseField } from '@deedbox/registry/fields.ts';

type Rule = PageType['reminders'][number];

export interface AutoReminder {
  ruleId: string;
  title: string;
  /** YYYY-MM-DD */
  due: string;
  notify: Rule['notify'];
  repeat: Rule['repeat'];
}

/** The reminders that the dates of a record call for. A rule without its date gives none. */
export function autoReminders(
  type: PageType,
  fields: Readonly<Record<string, unknown>>,
): AutoReminder[] {
  return type.reminders.flatMap(({ id: ruleId, field, title, notify, repeat }) => {
    const def = type.fields.find(({ key }) => key === field);
    const due = def ? normaliseField(def, fields[field]) : null;
    return typeof due === 'string' ? [{ ruleId, title, due, notify, repeat }] : [];
  });
}
