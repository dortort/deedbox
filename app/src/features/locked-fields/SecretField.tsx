import type { VNode } from 'preact';
import { TextInput } from '../../ui/TextInput.tsx';
import { t } from './strings.ts';

/** A passphrase that was chosen before, or the code of the sheet that belongs to it. */
export function SecretField(p: {
  kind: 'passphrase' | 'code';
  label?: string;
  help?: string;
  value: string;
  error: string | null;
  onChange: (value: string) => void;
}): VNode {
  const { error, help, kind, onChange, value } = p;
  const common = { error, onChange, value, required: true, spellcheck: false };
  if (kind === 'code') {
    return (
      <TextInput
        {...common}
        label={p.label ?? t('code')}
        help={t('codeHelp')}
        autocomplete="off"
        autocapitalize="characters"
      />
    );
  }
  return (
    <TextInput
      {...common}
      type="password"
      label={p.label ?? t('passphrase')}
      {...(help !== undefined && { help })}
      autocomplete="current-password"
      autocapitalize="none"
    />
  );
}
