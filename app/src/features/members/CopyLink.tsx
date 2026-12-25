import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { Button } from '../../ui/Button.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import { t } from './strings.ts';
import styles from './members.module.css';

/** The link with which somebody joins, to be sent by other means than Google's email. */
export function CopyLink({ link }: { link: string }): VNode {
  const [note, setNote] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setNote(t('copied'));
    } catch {
      setNote(t('copyFailed'));
    }
  };
  return (
    <div class={styles.copy}>
      <TextInput
        label={t('link')}
        value={link}
        readOnly
        onChange={() => {}}
        onFocus={(event) => event.currentTarget.select()}
      />
      <Button icon="copy" onClick={() => void copy()}>
        {t('copy')}
      </Button>
      <span role="status">{note}</span>
    </div>
  );
}
