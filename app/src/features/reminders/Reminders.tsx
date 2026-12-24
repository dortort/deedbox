import type { VNode } from 'preact';
import { useRef } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { canAdd } from './listing.ts';
import { AddButton, AllReminders, useAct } from './ReminderList.tsx';
import { t } from './strings.ts';
import styles from './reminders.module.css';

export default function Reminders(): VNode {
  const vault = useApp().vault.value;
  const rootRef = useRef<HTMLDivElement>(null);
  const act = useAct(rootRef);
  return (
    <div ref={rootRef} class={styles.screen}>
      <header class={styles.header}>
        <h1>{t('title')}</h1>
        {vault && canAdd(vault) && <AddButton vault={vault} variant="primary" />}
      </header>
      {vault && <AllReminders vault={vault} act={act} />}
    </div>
  );
}
