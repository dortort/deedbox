import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { SlotProps } from '../../feature.ts';
import { accountsOf } from '../../gmail/rules.ts';
import { t } from '../../gmail/strings.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { Button } from '../../ui/Button.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { prefsOf } from '../../vault/privateStore.ts';
import { AccountSection } from './AccountSection.tsx';
import styles from './gmail.module.css';
import { rulesDialog, startImport, useConnect } from './importing.ts';
import { canImport } from './offered.ts';

function Panel({ vault }: { vault: OpenVault }): VNode {
  const { app, id } = vault;
  const [isLoaded, setLoaded] = useState(false);
  useEffect(() => {
    // Another device may have added an account or imported from one.
    prefsOf(app)
      .load()
      .catch((error: unknown) => console.warn(error))
      .finally(() => setLoaded(true));
  }, [app]);
  const connectButton = useRef<HTMLDivElement>(null);
  const { busy, connect, problem } = useConnect(app);
  const prefs = prefsOf(app).value.value;
  if (!prefs && !isLoaded) return <Spinner label={t('title')} />;

  const accounts = accountsOf(prefs, id);
  const add = async () => {
    const email = await connect();
    if (email === null) return;
    const settings = accountsOf(prefsOf(app).value.peek(), id).find(
      (known) => known.email === email,
    )?.settings;
    if (await openDialog(rulesDialog, { vault, email, settings })) void startImport(vault, email);
  };
  return (
    <div class={styles.panel}>
      {accounts.map((account) => (
        <AccountSection
          key={account.email}
          vault={vault}
          account={account}
          onRemoved={() => connectButton.current?.querySelector('button')?.focus()}
        />
      ))}
      <div class={styles.section}>
        {accounts.length === 0 && <p>{t('intro')}</p>}
        <ul class={styles.facts}>
          <li>{t('disclosureRead')}</li>
          <li>{t('disclosureData')}</li>
          <li>{t('disclosureAi')}</li>
          <li>{t('disclosureWhen')}</li>
        </ul>
        {problem && <p role="alert">{problem}</p>}
        <div ref={connectButton}>
          <Button
            variant={accounts.length === 0 ? 'primary' : 'secondary'}
            busy={busy}
            disabled={!canImport(vault)}
            onClick={() => void add()}
          >
            {accounts.length === 0 ? t('connect') : t('connectAnother')}
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function SettingsPanel(p: SlotProps['settings.section']): VNode | null {
  return p.vault && <Panel vault={p.vault} />;
}
