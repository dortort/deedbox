import type { VNode } from 'preact';
import { useApp } from '../../app.ts';
import InboxList from './InboxList.tsx';
import { t } from './strings.ts';
import styles from './inbox.module.css';

export default function Inbox(): VNode | null {
  const vault = useApp().vault.value;
  if (!vault) return null;
  return (
    <div class={styles.screen}>
      <h1>{t('inbox')}</h1>
      <InboxList vault={vault} />
    </div>
  );
}
