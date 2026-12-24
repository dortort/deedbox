import type { ComponentChildren, VNode } from 'preact';
import { useState } from 'preact/hooks';
import { SignInError } from '../../core/errors.ts';
import { turnOnCalendar } from '../../reminders/calendar.ts';
import { offerOf } from '../../reminders/calendar/state.ts';
import { t } from '../../reminders/calendar/strings.ts';
import { explain } from '../../shell/attempt.ts';
import { explainSignIn } from '../../shell/google.ts';
import { toast } from '../../shell/toasts.tsx';
import { Button } from '../../ui/Button.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { prefsOf } from '../../vault/privateStore.ts';
import styles from './calendar.module.css';

/** What Google gets, and the button. The same words stand wherever it can be turned on. */
export function TurnOn(p: {
  vault: OpenVault;
  onTurnedOn?: () => void;
  children?: ComponentChildren;
}): VNode {
  const { vault, children } = p;
  const { app, editable, id } = vault;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const isGone = offerOf(prefsOf(app).value.value, id) === 'gone';

  const turnOn = async () => {
    setProblem(null);
    setBusy(true);
    try {
      if (!(await turnOnCalendar(vault))) {
        setProblem(t('notWanted'));
        return;
      }
      p.onTurnedOn?.();
      toast(t('turnedOn'));
      // How it goes is shown in Settings.
      app.jobs
        .peek()
        ?.request('calendar')
        .catch(() => {});
    } catch (error) {
      console.warn(error);
      const isSignIn = error instanceof SignInError;
      setProblem(isSignIn ? explainSignIn(error) : explain(error, t('turnOnFailed')));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class={styles.section}>
      <p>{isGone ? t('gone') : t('intro')}</p>
      <ul class={styles.facts}>
        <li>{t('disclosureMail')}</li>
        <li>{t('disclosurePermission')}</li>
        <li>{t('disclosureData')}</li>
      </ul>
      {problem && <p role="alert">{problem}</p>}
      <div class={styles.buttons}>
        <Button
          variant="primary"
          busy={busy}
          disabled={!editable.value}
          onClick={() => void turnOn()}
        >
          {t('turnOn')}
        </Button>
        {children}
      </div>
    </div>
  );
}
