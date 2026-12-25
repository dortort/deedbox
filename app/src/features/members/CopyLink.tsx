import type { VNode } from 'preact';
import { copy } from '../../shell/clipboard.ts';
import { Button } from '../../ui/Button.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import { t } from './strings.ts';
import styles from './members.module.css';

/** The link with which somebody joins, to be sent by other means than Google's email. */
export function CopyLink({ link }: { link: string }): VNode {
  return (
    <div class={styles.copy}>
      <TextInput
        label={t('link')}
        value={link}
        readOnly
        onChange={() => {}}
        onFocus={(event) => event.currentTarget.select()}
      />
      <Button icon="copy" onClick={() => void copy(link)}>
        {t('copy')}
      </Button>
    </div>
  );
}
