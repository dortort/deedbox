import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { IconButton } from './IconButton.tsx';
import { t } from './strings.ts';
import styles from './Masked.module.css';

/** A sensitive value. What stands in for it has a fixed length, so it does not give the length away. */
export function Masked(p: { label: string; value: string }): VNode {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(p.value);
      setCopied(t('copied'));
    } catch {
      setCopied(t('copyFailed'));
    }
  };

  return (
    <span class={styles.masked}>
      {shown ? (
        <span class={styles.value}>{p.value}</span>
      ) : (
        <span>
          <span aria-hidden="true">••••••••</span>
          <span class="visually-hidden">{t('hidden')}</span>
        </span>
      )}
      <IconButton
        icon={shown ? 'hide' : 'show'}
        label={shown ? t('hide', { label: p.label }) : t('reveal', { label: p.label })}
        onClick={() => setShown(!shown)}
      />
      <IconButton
        icon="copy"
        label={t('copy', { label: p.label })}
        onClick={() => void copy()}
        onBlur={() => setCopied(null)}
      />
      <span role="status" class={styles.note}>
        {copied}
      </span>
    </span>
  );
}
