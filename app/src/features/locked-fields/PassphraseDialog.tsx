import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { toast } from '../../shell/toasts.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import type { Secret } from '../../vault/fieldLockKeys.ts';
import { changePassphrase } from '../../vault/fieldLockSetup.ts';
import type { OpenVault } from '../../vault/open.ts';
import { isUsable, PassphraseFields } from './PassphraseFields.tsx';
import { problemOf } from './problems.ts';
import { SecretField } from './SecretField.tsx';
import { t } from './strings.ts';
import { beginPassphrase } from './work.ts';

export default function PassphraseDialog(p: {
  vault: OpenVault;
  /** The code that somebody has just unlocked with. They may have forgotten the passphrase. */
  recovered?: Secret;
  close: (result: true | null) => void;
}): VNode {
  const { recovered, vault } = p;
  const [current, setCurrent] = useState('');
  const [value, setValue] = useState({ passphrase: '', again: '' });
  const [isTried, setTried] = useState(false);
  const [problem, setProblem] = useState('');
  const secret = recovered ?? { passphrase: current };

  const submit = async () => {
    try {
      await beginPassphrase((signal, onWritten) =>
        changePassphrase(vault, secret, value.passphrase, signal, onWritten),
      );
    } catch (error) {
      setProblem(problemOf(error, secret, t('failed')));
      throw error;
    }
    toast(t('passphraseChanged'));
    p.close(true);
  };

  return (
    <FormDialog
      secret
      title={t(recovered ? 'recoveredTitle' : 'changePassphrase')}
      submit={t('save')}
      failed={problem}
      validate={() => {
        setTried(true);
        return (recovered !== undefined || current !== '') && isUsable(value);
      }}
      onSubmit={submit}
      onClose={() => p.close(null)}
      {...(recovered && { back: { label: t('notNow'), run: () => p.close(null) } })}
    >
      {recovered ? (
        <p>{t('recoveredBody')}</p>
      ) : (
        <SecretField
          kind="passphrase"
          label={t('current')}
          help={t('currentHelp')}
          value={current}
          error={isTried && current === '' ? t('passphraseWrong') : null}
          onChange={(next) => {
            setCurrent(next);
          }}
        />
      )}
      <PassphraseFields vault={vault} value={value} isTried={isTried} onChange={setValue} />
    </FormDialog>
  );
}
