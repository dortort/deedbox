import type { VNode } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import { MIN_PASSPHRASE } from '../../vault/fieldLockKeys.ts';
import type { OpenVault } from '../../vault/open.ts';
import { adviceOn, missingSigns, namesIn } from './advice.ts';
import { t } from './strings.ts';
import styles from './locked-fields.module.css';

export interface NewPassphrase {
  passphrase: string;
  again: string;
}

const isSame = ({ again, passphrase }: NewPassphrase) =>
  again.normalize('NFC') === passphrase.normalize('NFC');

export const isUsable = (value: NewPassphrase): boolean =>
  missingSigns(value.passphrase) === 0 && isSame(value);

/** A new passphrase, typed twice, with advice on how good it is. */
export function PassphraseFields(p: {
  vault: OpenVault;
  value: NewPassphrase;
  onChange: (value: NewPassphrase) => void;
  /** Whether somebody has tried to go on, and wants to know what is wrong. */
  isTried: boolean;
}): VNode {
  const { isTried, value, vault } = p;
  const { again, passphrase } = value;
  const [isShown, setShown] = useState(false);
  const names = useMemo(() => namesIn(vault), [vault]);
  const type = isShown ? 'text' : 'password';
  const advice = passphrase === '' && !isTried ? null : adviceOn(passphrase, names);
  const isShort = missingSigns(passphrase) > 0;
  return (
    <>
      <TextInput
        type={type}
        label={t('newPassphrase')}
        help={t('passphraseHelp', { n: MIN_PASSPHRASE })}
        error={isTried && isShort ? advice : null}
        required
        autocomplete="new-password"
        autocapitalize="none"
        spellcheck={false}
        value={passphrase}
        onChange={(next) => p.onChange({ ...value, passphrase: next })}
      />
      <p role="status" class={styles.advice}>
        {!(isTried && isShort) && advice}
      </p>
      <TextInput
        type={type}
        label={t('passphraseAgain')}
        error={isTried && !isShort && !isSame(value) ? t('passphraseDiffers') : null}
        required
        autocomplete="new-password"
        autocapitalize="none"
        spellcheck={false}
        value={again}
        onChange={(next) => p.onChange({ ...value, again: next })}
      />
      <Checkbox label={t('show')} checked={isShown} onChange={setShown} />
    </>
  );
}
