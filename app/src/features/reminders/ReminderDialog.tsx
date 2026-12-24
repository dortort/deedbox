import type { Repeat } from '@deedbox/registry/fields.ts';
import type { VNode } from 'preact';
import { useId, useState } from 'preact/hooks';
import { fieldLabel } from '../../forms/values.ts';
import { formatDate } from '../../i18n/format.ts';
import { registryLabel } from '../../i18n/messages.ts';
import { ruleOf } from '../../reminders/autoJob.ts';
import { toast } from '../../shell/toasts.tsx';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { Combobox } from '../../ui/Combobox.tsx';
import { DateInput } from '../../ui/DateInput.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { Select } from '../../ui/Select.tsx';
import { TextArea } from '../../ui/TextArea.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import type { Reminder } from '../../vault/formats.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { canAddTo } from '../../vault/rights.ts';
import { householdRecord, saveReminder, shownDate } from './changes.ts';
import { HOUSEHOLD_CATEGORY, openRecords } from './listing.ts';
import type { Listed } from './listing.ts';
import { t } from './strings.ts';
import styles from './reminders.module.css';

const HOUSEHOLD = 'household';
const REPEATS = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;

function recordOptions(v: OpenVault, householdId: string | null) {
  const records = openRecords(v)
    .toSorted((a, b) => a.title.localeCompare(b.title))
    .map(({ id, title, type }) => ({
      value: id,
      label: title,
      ...(type && { hint: registryLabel(type.label) }),
    }));
  const hasOne = records.some(({ value }) => value === householdId);
  return hasOne || !canAddTo(v, HOUSEHOLD_CATEGORY)
    ? records
    : [{ value: HOUSEHOLD, label: t('household') }, ...records];
}

export default function ReminderDialog(p: {
  vault: OpenVault;
  /** Null when the person has to choose one. */
  page: Page | null;
  /** The record for reminders of the household, whether it is there or not. */
  householdId: string | null;
  /** The one to edit. */
  listed?: Listed;
  close: (result: true | null) => void;
}): VNode {
  const { listed, page, vault: v } = p;
  const known = listed?.reminder;
  const rule = page && known ? ruleOf(page, known) : null;
  const [record, setRecord] = useState<string | null>(page?.id ?? null);
  const [title, setTitle] = useState(listed?.title ?? '');
  const [date, setDate] = useState(listed ? shownDate(listed) : '');
  const [notify, setNotify] = useState<Reminder['notify']>(known?.notify ?? ['P0D', 'P7D']);
  const [repeat, setRepeat] = useState<Repeat>(known?.repeat ?? 'NONE');
  const [notes, setNotes] = useState(known?.notes ?? '');
  const [isTried, setTried] = useState(false);
  const notifyId = useId();

  const validate = () => {
    setTried(true);
    return title.trim() !== '' && date !== '' && record !== null;
  };
  const submit = async () => {
    const pageId = record === HOUSEHOLD ? await householdRecord(v) : (record ?? '');
    const entry = {
      // One that nobody has renamed stays in every language of the interface.
      title: known && title === listed.title ? known.title : title.trim(),
      date: rule ? null : date,
      notify,
      repeat,
      notes: notes.trim(),
    };
    await saveReminder(v, pageId, entry, listed);
    p.close(true);
    if (!listed) toast(t('added', { title: entry.title, date: formatDate(date) }));
  };
  const tickNotify = (which: 'P0D' | 'P7D') => (isTicked: boolean) =>
    setNotify(
      (['P0D', 'P7D'] as const).filter((one) => (one === which ? isTicked : notify.includes(one))),
    );

  return (
    <FormDialog
      title={listed ? t('editTitle') : t('addTitle')}
      submit={listed ? t('save') : t('addToRecord')}
      failed={t('failed')}
      validate={validate}
      onSubmit={submit}
      onClose={() => p.close(null)}
    >
      <TextInput
        label={t('name')}
        required
        autocomplete="off"
        maxLength={120}
        error={isTried && !title.trim() ? t('nameNeeded') : null}
        value={title}
        onChange={setTitle}
      />
      {!page && (
        <Combobox
          label={t('record')}
          help={t('recordHelp')}
          required
          error={isTried && record === null ? t('recordNeeded') : null}
          options={recordOptions(v, p.householdId)}
          value={record}
          onChange={setRecord}
        />
      )}
      {rule ? (
        <div class={styles.fixed}>
          <span class={styles.label}>{t('date')}</span>
          <span>{formatDate(date)}</span>
          <p class={styles.help}>
            {t('dateFollows', { field: fieldLabel(rule.field, page?.type ?? null) })}
          </p>
        </div>
      ) : (
        <DateInput
          label={t('date')}
          required
          error={isTried && !date ? t('dateNeeded') : null}
          value={date}
          onChange={setDate}
        />
      )}
      <Select
        label={t('repeat')}
        required
        options={REPEATS.map((value) => ({ value, label: t(`repeat${value}`) }))}
        value={repeat}
        onChange={(value) => setRepeat(value as Repeat)}
      />
      <fieldset class={styles.notify} aria-describedby={notifyId}>
        <legend class={styles.label}>{t('notify')}</legend>
        <Checkbox
          label={t('notifyDay')}
          checked={notify.includes('P0D')}
          onChange={tickNotify('P0D')}
        />
        <Checkbox
          label={t('notifyWeek')}
          checked={notify.includes('P7D')}
          onChange={tickNotify('P7D')}
        />
        <p id={notifyId} class={styles.help}>
          {t('notifyHelp')}
        </p>
      </fieldset>
      <TextArea label={t('notes')} optional value={notes} onChange={setNotes} />
    </FormDialog>
  );
}
