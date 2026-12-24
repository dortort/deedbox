import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import type { App } from '../../app.ts';
import { SignInError } from '../../core/errors.ts';
import { allowCalendar, removeCalendar } from '../../reminders/calendar.ts';
import { t } from '../../reminders/calendar/strings.ts';
import { explainSignIn } from '../../shell/google.ts';
import { Button } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import styles from './calendar.module.css';

/** Closes with true once the calendar is gone. */
export default function DeleteDialog(p: {
  app: App;
  vaultId: string;
  /** Its name, when that is known. */
  calendar: string | null;
  close: (isDeleted: true | null) => void;
}): VNode {
  const { app, vaultId, calendar, close } = p;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const remove = async () => {
    setProblem(null);
    setBusy(true);
    try {
      // First, because Google's window only opens from the click.
      if (!(await allowCalendar(app))) setProblem(t('deleteNotAllowed'));
      else if (await removeCalendar(app, vaultId)) close(true);
      else setProblem(t('deleteFailed'));
    } catch (error) {
      console.warn(error);
      setProblem(error instanceof SignInError ? explainSignIn(error) : t('deleteFailed'));
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => {
    if (!busy) close(null);
  };
  return (
    <Dialog
      title={calendar === null ? t('deleteOther') : t('deleteOne', { calendar })}
      size="small"
      onClose={cancel}
      actions={
        <>
          <Button autofocus onClick={cancel}>
            {t('cancel')}
          </Button>
          <Button variant="danger" busy={busy} onClick={() => void remove()}>
            {t('delete')}
          </Button>
        </>
      }
    >
      <div class={styles.section}>
        <p>{t('deleteHelp')}</p>
        <p>{t('deleteOwn')}</p>
        {problem && <p role="alert">{problem}</p>}
      </div>
    </Dialog>
  );
}
