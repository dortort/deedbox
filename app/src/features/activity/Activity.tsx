import type { VNode } from 'preact';
import { useApp } from '../../app.ts';
import ActivityList from './ActivityList.tsx';
import { t } from './strings.ts';
import styles from './activity.module.css';

export default function Activity(): VNode {
  const vault = useApp().vault.value;
  return (
    <div class={styles.screen}>
      <h1>{t('title')}</h1>
      {vault && <ActivityList vault={vault} />}
    </div>
  );
}
