import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { today } from '../../core/dates.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { signOut } from '../../shell/Frame.tsx';
import { useHouseholds } from '../../shell/households.ts';
import { Avatar } from '../../ui/Avatar.tsx';
import { Button } from '../../ui/Button.tsx';
import { exportPrivate } from './exportPrivate.ts';
import { t } from './strings.ts';
import styles from './Settings.module.css';

function save(name: string, value: unknown): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  link.click();
  // Some browsers start reading only after the click has returned.
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

export default function AccountSection(): VNode | null {
  const app = useApp();
  const households = useHouseholds();
  const state = app.auth.state.value;
  const [exporting, setExporting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (state.status === 'signed-out') return null;
  const { name, email } = state.account;

  const download = async () => {
    setProblem(null);
    setExporting(true);
    try {
      save(`Deedbox ${today(app.clock.now())}.json`, await exportPrivate(app));
    } catch (error) {
      console.warn(error);
      setProblem(t('exportFailed'));
    } finally {
      setExporting(false);
    }
  };

  const disconnect = async () => {
    const { householdsWithCalendar } = await import('../../reminders/calendar.ts');
    const [unsaved, calendars] = await Promise.all([
      households.unsaved(),
      householdsWithCalendar(app),
    ]);
    await openDialog(() => import('./Disconnect.tsx'), { app, unsaved, calendars });
  };

  return (
    <div class={styles.section}>
      <div class={styles.person}>
        <Avatar name={name} />
        <div class={styles.lines}>
          <p>{name}</p>
          <p class={styles.muted}>{email}</p>
        </div>
      </div>
      <div class={styles.lines}>
        <Button icon="download" busy={exporting} onClick={() => void download()}>
          {t('export')}
        </Button>
        <p class={styles.muted}>{t('exportWhy')}</p>
        {problem && <p role="alert">{problem}</p>}
      </div>
      <div class={styles.lines}>
        <Button icon="sign-out" onClick={() => void signOut(households)}>
          {t('signOut')}
        </Button>
        <p class={styles.muted}>{t('signOutWhy')}</p>
      </div>
      <div class={styles.lines}>
        <Button variant="danger" onClick={() => void disconnect()}>
          {t('disconnect')}
        </Button>
        <p class={styles.muted}>{t('disconnectIntro')}</p>
      </div>
    </div>
  );
}
