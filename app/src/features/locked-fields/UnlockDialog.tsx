import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from '../../ui/Button.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import type { Secret } from '../../vault/fieldLockKeys.ts';
import { unlock } from '../../vault/fieldLockSetup.ts';
import type { OpenVault } from '../../vault/open.ts';
import PassphraseDialog from './PassphraseDialog.tsx';
import { problemOf } from './problems.ts';
import { SecretField } from './SecretField.tsx';
import { t } from './strings.ts';
import { whileOpen } from './work.ts';
import styles from './locked-fields.module.css';

/** Gives true when the sensitive details can be read. */
export default function UnlockDialog(p: {
  vault: OpenVault;
  close: (result: true | null) => void;
}): VNode {
  const { vault } = p;
  const [kind, setKind] = useState<'passphrase' | 'code'>('passphrase');
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [recovered, setRecovered] = useState<Secret | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const cancelledRef = useRef(new AbortController());
  useEffect(() => formRef.current?.querySelector('input')?.focus(), [kind]);
  // Drive may take a minute to confirm a key that was just made.
  useEffect(() => () => cancelledRef.current.abort(), []);

  if (recovered) {
    return <PassphraseDialog vault={vault} recovered={recovered} close={() => p.close(true)} />;
  }

  const submit = async () => {
    const secret = kind === 'code' ? { code: typed } : { passphrase: typed };
    const { signal } = cancelledRef.current;
    try {
      await unlock(vault, secret, AbortSignal.any([signal, whileOpen()]));
    } catch (error) {
      setProblem(problemOf(error, secret, t('failed')));
      throw error;
    }
    if (kind === 'code') setRecovered(secret);
    else p.close(true);
  };

  return (
    <FormDialog
      secret
      title={t('unlockTitle')}
      size="small"
      submit={t('unlock')}
      failed={problem}
      validate={() => {
        if (typed !== '') return true;
        setProblem(t(kind === 'code' ? 'codeLength' : 'passphraseWrong'));
        return false;
      }}
      onSubmit={submit}
      onClose={() => p.close(null)}
    >
      <div class={styles.stack} ref={formRef}>
        <SecretField
          key={kind}
          kind={kind}
          value={typed}
          error={typed === '' ? problem : null}
          onChange={(next) => {
            setTyped(next);
            setProblem(null);
          }}
        />
        <div>
          <Button
            variant="quiet"
            onClick={() => {
              setKind(kind === 'code' ? 'passphrase' : 'code');
              setTyped('');
              setProblem(null);
            }}
          >
            {t(kind === 'code' ? 'usePassphrase' : 'useSheet')}
          </Button>
        </div>
      </div>
    </FormDialog>
  );
}
