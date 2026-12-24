import type { VNode } from 'preact';
import { useRef } from 'preact/hooks';
import type { SlotProps } from '../../feature.ts';
import { Button } from '../../ui/Button.tsx';
import { addReminder } from './changes.ts';
import { currentDay } from './day.ts';
import { canChange, grouped, remindersOn } from './listing.ts';
import { Folded, Rows, useAct } from './ReminderList.tsx';
import { t } from './strings.ts';
import styles from './reminders.module.css';

export default function RemindersPanel({ page, vault }: SlotProps['page.section']): VNode {
  const rootRef = useRef<HTMLDivElement>(null);
  const act = useAct(rootRef);
  const { done, muted, open } = grouped(remindersOn(page, currentDay(vault.app)));
  const items = open.flatMap((group) => group.items);
  const rows = { vault, act, onRecord: true };
  return (
    <div ref={rootRef} class={styles.panel}>
      {items.length > 0 ? (
        <Rows {...rows} items={items} />
      ) : (
        <p class={styles.muted}>
          {done.length + muted.length > 0 ? t('noneOpen') : t('emptyRecord')}
        </p>
      )}
      {done.length > 0 && (
        <Folded label={t('done', { n: done.length })}>
          <Rows {...rows} items={done} />
        </Folded>
      )}
      {muted.length > 0 && (
        <Folded label={t('muted', { n: muted.length })}>
          <Rows {...rows} items={muted} />
        </Folded>
      )}
      {canChange(vault, page) && (
        <div>
          <Button data-add icon="add" onClick={() => void addReminder(vault, page)}>
            {t('addToRecord')}
          </Button>
        </div>
      )}
    </div>
  );
}
