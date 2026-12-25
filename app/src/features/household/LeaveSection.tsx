import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { attempt } from '../../shell/attempt.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { useHouseholds } from '../../shell/households.ts';
import { Button } from '../../ui/Button.tsx';
import { t } from './strings.ts';
import styles from './household.module.css';

export default function LeaveSection(p: SlotProps['settings.section']): VNode | null {
  const { vault } = p;
  const households = useHouseholds();
  if (!vault) return null;
  const { app, id } = vault;
  const ask = async () => {
    const { householdsWithCalendar } = await import('../../reminders/calendar.ts');
    const [unsaved, calendars] = await Promise.all([
      app.cache.unsent(id),
      householdsWithCalendar(app),
    ]);
    const hasCalendar = calendars.includes(id);
    const props = { vault, households, unsaved, hasCalendar };
    await openDialog(() => import('./LeaveDialog.tsx'), props);
  };
  return (
    <div class={styles.section}>
      <p>{t('leaveWhy')}</p>
      <Button variant="danger" icon="sign-out" onClick={() => void attempt(ask)}>
        {t('leave')}
      </Button>
    </div>
  );
}
