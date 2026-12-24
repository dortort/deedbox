import { live } from '../sync/registers.ts';
import { readField } from '../vault/fieldLock.ts';
import type { Register, Reminder } from '../vault/formats.ts';
import type { Page } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { editPage } from '../vault/ops/pages.ts';
import { autoReminders } from './auto.ts';

type Rule = NonNullable<Page['type']>['reminders'][number];

export interface AutoChange {
  id: string;
  /** Null takes it away. */
  reminder: Reminder | null;
  /** The date it comes from. */
  from: Register<unknown>;
}

/**
 * The rule whose date a reminder follows. Null when a person decides on the date: it is their own
 * reminder, or the record has changed its type since, or lost its date.
 */
export function ruleOf(page: Page, { auto }: Pick<Reminder, 'auto'>): Rule | null {
  const rule = page.type?.reminders.find(({ id }) => id === auto);
  return rule && readField(page, rule.field).state !== 'empty' ? rule : null;
}

/** What makes the automatic reminders of a record agree with its dates. */
export function autoChanges(page: Page): AutoChange[] {
  const { doc, type } = page;
  if (!type) return [];
  const reads = new Map(type.reminders.map(({ field }) => [field, readField(page, field)]));
  const values = Object.fromEntries(
    [...reads].flatMap(([key, read]) => (read.state === 'value' ? [[key, read.v]] : [])),
  );
  const wanted = new Map(autoReminders(type, values).map((one) => [one.ruleId, one]));
  // One whose rule this build does not know is left alone: a newer build may have made it.
  return type.reminders.flatMap(({ id: ruleId, field }): AutoChange[] => {
    const from = doc.fields[field];
    if (!from || reads.get(field)?.state === 'locked') return [];
    const id = `auto:${ruleId}`;
    const known = live(doc.reminders)[id]?.v;
    const one = wanted.get(ruleId);
    if (!one) return known ? [{ id, reminder: null, from }] : [];
    const { title, due, notify, repeat } = one;
    if (known?.due === due) return [];
    const reminder = known
      ? { ...known, due }
      : { title, due, notify, repeat, notes: '', auto: ruleId };
    return [{ id, reminder, from }];
  });
}

/** Records that this person cannot edit, or that are archived, stay as they are. */
export async function updateAutoReminders(v: OpenVault, signal: AbortSignal): Promise<void> {
  if (!v.editable.peek()) return;
  let failure: unknown;
  for (const page of v.model.pages.peek().values()) {
    if (!page.can.canEdit || page.doc.archived.v === true) continue;
    const changes = autoChanges(page);
    if (changes.length === 0) continue;
    signal.throwIfAborted();
    try {
      await editPage(v, page.id, (e) => {
        for (const { id, reminder, from } of changes) e.reminder(id, reminder, { from });
      });
    } catch (error) {
      failure ??= error;
    }
  }
  if (failure !== undefined) throw failure;
}
