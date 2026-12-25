import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { attempt } from '../../shell/attempt.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { useHouseholds } from '../../shell/households.ts';
import { Button } from '../../ui/Button.tsx';
import { t } from './strings.ts';
import styles from './household.module.css';

export default function DeleteSection(p: SlotProps['settings.section']): VNode | null {
  const { vault } = p;
  const households = useHouseholds();
  if (!vault) return null;
  const ask = async () => {
    const { householdsWithCalendar } = await import('../../reminders/calendar.ts');
    const hasCalendar = (await householdsWithCalendar(vault.app)).includes(vault.id);
    await openDialog(() => import('./DeleteDialog.tsx'), { vault, households, hasCalendar });
  };
  return (
    <div class={styles.section}>
      <p>{t('deleteWhy')}</p>
      <Button variant="danger" icon="trash" onClick={() => void attempt(ask)}>
        {t('delete')}
      </Button>
    </div>
  );
}
