import type { VNode } from 'preact';
import { useApp } from '../../app.ts';
import { calendarName } from '../../reminders/calendar.ts';
import { t } from '../../reminders/calendar/strings.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { toast } from '../../shell/toasts.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { dropLeft, leftBehind } from './left.ts';
import type { LeftCalendar } from './left.ts';

/** Nobody but this person can delete it, and nothing else would tell them. */
export default function LeftBanner(): VNode {
  const app = useApp();
  const remove = async ({ vaultId, name }: LeftCalendar) => {
    const isDeleted = await openDialog(() => import('./DeleteDialog.tsx'), {
      app,
      vaultId,
      calendar: name === null ? null : calendarName(name),
    });
    if (!isDeleted) return;
    dropLeft(vaultId);
    toast(t('deleted'));
  };
  return (
    <>
      {leftBehind.value.map((left) => (
        <Banner
          key={left.vaultId}
          tone="warn"
          action={<Button onClick={() => void remove(left)}>{t('delete')}</Button>}
          onDismiss={() => dropLeft(left.vaultId)}
        >
          <p>{left.name === null ? t('leftUnnamed') : t('leftNamed', { name: left.name })}</p>
        </Banner>
      ))}
    </>
  );
}
