import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { allowCalendar } from '../../reminders/calendar.ts';
import { householdName } from '../../shell/households.ts';
import type { Households } from '../../shell/households.ts';
import { navigate } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { Button } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { leaveHousehold } from './leave.ts';
import { t } from './strings.ts';
import styles from './household.module.css';

export default function LeaveDialog(p: {
  vault: OpenVault;
  households: Households;
  /** Changes that Drive does not have yet. */
  unsaved: number;
  hasCalendar: boolean;
  close: (result: null) => void;
}): VNode {
  const { vault, households, unsaved, hasCalendar, close } = p;
  const [name] = useState(() => householdName(vault));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const leave = async (): Promise<boolean> => {
    try {
      // First, straight from the click, because it may open Google's window.
      if (hasCalendar && !(await allowCalendar(vault.app))) return false;
    } catch (error) {
      console.warn(error);
      return false;
    }
    return leaveHousehold(vault);
  };
  const run = async () => {
    setBusy(true);
    setProblem(null);
    try {
      if (!(await leave())) {
        setProblem(t('leaveCalendarFailed'));
        setBusy(false);
        return;
      }
    } catch (error) {
      console.warn(error);
      setProblem(t('leaveFailed'));
      setBusy(false);
      // This dialog has gone with its household by then.
      if (vault.app.vault.peek() !== vault) toast(t('leaveFailed'));
      return;
    }
    navigate('/', { replace: true });
    toast(t('left'));
    await households.choose();
  };

  return (
    <Dialog
      title={t('leaveTitle', { name })}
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
          <Button variant="danger" busy={busy} onClick={() => void run()}>
            {t('leave')}
          </Button>
        </>
      }
    >
      <ul class={styles.facts}>
        {hasCalendar && <li>{t('leaveCalendar')}</li>}
        <li>{t('leaveDevice')}</li>
        <li>{t('leaveOthers')}</li>
        <li>{t('leaveAccess')}</li>
        <li>{t('leaveReturn')}</li>
      </ul>
      {unsaved > 0 && (
        <p>
          <strong>{t('leaveLoses', { n: unsaved })}</strong>
        </p>
      )}
      <p role="status">{busy && t('leaving')}</p>
      {problem && <p role="alert">{problem}</p>}
    </Dialog>
  );
}
