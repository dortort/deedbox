import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import type { App } from '../../app.ts';
import { allowCalendar, removeCalendar } from '../../reminders/calendar.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { explainSignIn } from '../../shell/google.ts';
import { navigate } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { Button } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { t } from './strings.ts';
import styles from './Settings.module.css';

export default function Disconnect(p: {
  app: App;
  /** Changes that Drive does not have yet. */
  unsaved: number;
  /** The households that this person has a calendar with reminders for. */
  calendars: readonly string[];
  close: (result: null) => void;
}): VNode {
  const { app, unsaved, calendars, close } = p;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [leavesCalendars, setLeavesCalendars] = useState(false);

  const showResult = (result: 'revoked' | 'unconfirmed') => {
    close(null);
    navigate('/', { replace: true });
    if (result === 'revoked') toast(t('disconnected'));
    else void openDialog(() => import('./Unconfirmed.tsx'), {});
  };
  /** Before the access and the preferences go, because nothing could find them after that. */
  const removeCalendars = async (): Promise<boolean> => {
    try {
      if (!(await allowCalendar(app))) return false;
    } catch (error) {
      console.warn(error);
      return false;
    }
    let areGone = true;
    for (const id of calendars) areGone = (await removeCalendar(app, id)) && areGone;
    return areGone;
  };
  const disconnect = async () => {
    setProblem(null);
    setBusy(true);
    if (calendars.length > 0 && !leavesCalendars && !(await removeCalendars())) {
      setBusy(false);
      setLeavesCalendars(true);
      setProblem(t('disconnectCalendarsLeft'));
      return;
    }
    const state = app.auth.state.peek();
    const email = state.status === 'signed-out' ? undefined : state.account.email;
    // Straight from the click: with an ended session Google asks in a window first.
    app.auth.disconnect().then(showResult, (error: unknown) => {
      setBusy(false);
      setProblem(t('disconnectFailed', { reason: explainSignIn(error, email) }));
    });
  };

  return (
    <Dialog
      title={t('disconnectTitle')}
      onClose={() => {
        if (!busy) close(null);
      }}
      actions={
        <>
          {!busy && (
            <Button autofocus onClick={() => close(null)}>
              {t('cancel')}
            </Button>
          )}
          <Button variant="danger" busy={busy} onClick={() => void disconnect()}>
            {t(leavesCalendars ? 'disconnectAnyway' : 'disconnect')}
          </Button>
        </>
      }
    >
      <ul class={styles.facts}>
        <li>{t('disconnectEnds')}</li>
        <li>{t('disconnectDeletes')}</li>
        {calendars.length > 0 && <li>{t('disconnectCalendars')}</li>}
        <li>{t('disconnectKeeps')}</li>
        <li>{t('disconnectReturn')}</li>
      </ul>
      {unsaved > 0 && (
        <p>
          <strong>{t('disconnectLoses', { n: unsaved })}</strong>
        </p>
      )}
      <p role="status">{busy && t('disconnecting')}</p>
      {problem && <p role="alert">{problem}</p>}
    </Dialog>
  );
}
