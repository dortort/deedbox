import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { t } from '../../gmail/strings.ts';
import { Button } from '../../ui/Button.tsx';
import styles from './gmail.module.css';
import { startImport, useConnect } from './importing.ts';
import { begun, dueAccounts, importingInto, putAway } from './offered.ts';
import { Running } from './Running.tsx';
import { tellResult } from './status.ts';

/** What would run by itself when a household opens, if Google's window did not need a click. */
export default function HomeCard({ vault }: SlotProps['home.card']): VNode {
  const { connect, problem } = useConnect(vault.app);
  const running = importingInto(vault);
  const busyWith = begun.value?.email ?? running?.email ?? null;
  const go = async (email: string) => {
    begun.value = { vaultId: vault.id, email };
    try {
      if ((await connect(email)) === null) return;
      await startImport(vault, email);
    } finally {
      begun.value = null;
    }
    if (vault.app.vault.peek() === vault) tellResult(vault, email);
  };
  const due = dueAccounts(vault).map(({ email }) => email);
  // The one that was pressed keeps its place, and the focus with it.
  const shown = busyWith && !due.includes(busyWith) ? [busyWith, ...due] : due;
  return (
    <div class={styles.section}>
      {/* One element in both cases, or the buttons after it would move and lose the focus. */}
      <div class={styles.running}>
        {running && <Running of={running} />}
        <p class={running ? styles.muted : undefined}>
          {t(running ? 'cardRunning' : 'cardDocuments')}
        </p>
      </div>
      {problem && <p role="alert">{problem}</p>}
      <div class={styles.buttons}>
        {shown.map((email) => (
          <Button
            key={email}
            busy={email === busyWith}
            disabled={busyWith !== null && email !== busyWith}
            onClick={() => void go(email)}
          >
            {t('importNamed', { email })}
          </Button>
        ))}
        {busyWith === null && (
          <Button variant="quiet" onClick={() => (putAway.value = [...putAway.value, vault.id])}>
            {t('cardNotNow')}
          </Button>
        )}
      </div>
    </div>
  );
}
