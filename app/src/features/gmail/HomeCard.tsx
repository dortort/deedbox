import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { t } from '../../gmail/strings.ts';
import { Button } from '../../ui/Button.tsx';
import styles from './gmail.module.css';
import { startImport, useConnect } from './importing.ts';
import { dueAccounts, putAway } from './offered.ts';

/** What would run by itself when a household opens, if Google's window did not need a click. */
export default function HomeCard({ vault }: SlotProps['home.card']): VNode {
  const { busy, connect, problem } = useConnect(vault.app);
  const go = async (email: string) => {
    if ((await connect(email)) !== null) startImport(vault, email);
  };
  return (
    <div class={styles.section}>
      <p>{t('cardDocuments')}</p>
      {problem && <p role="alert">{problem}</p>}
      <div class={styles.buttons}>
        {dueAccounts(vault).map(({ email }) => (
          <Button
            key={email}
            busy={busy}
            disabled={!vault.editable.value}
            onClick={() => void go(email)}
          >
            {t('importNamed', { email })}
          </Button>
        ))}
        <Button variant="quiet" onClick={() => (putAway.value = [...putAway.value, vault.id])}>
          {t('cardNotNow')}
        </Button>
      </div>
    </div>
  );
}
