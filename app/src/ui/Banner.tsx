import type { ComponentChildren, VNode } from 'preact';
import type { Tone } from './Badge.tsx';
import { Icon } from './Icon.tsx';
import { IconButton } from './IconButton.tsx';
import { t } from './strings.ts';
import styles from './Banner.module.css';

export function Banner(p: {
  tone?: Exclude<Tone, 'neutral'>;
  children: ComponentChildren;
  action?: ComponentChildren;
  onDismiss?: () => void;
}): VNode {
  const tone = p.tone ?? 'accent';
  const alarming = tone === 'danger' || tone === 'warn';
  return (
    <div class={`${styles.banner} ${styles[tone]}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon name={alarming ? 'warning' : tone === 'ok' ? 'check' : 'info'} />
      <div class={styles.text}>{p.children}</div>
      {(p.action || p.onDismiss) && (
        <div class={styles.actions}>
          {p.action}
          {p.onDismiss && <IconButton icon="close" label={t('dismiss')} onClick={p.onDismiss} />}
        </div>
      )}
    </div>
  );
}
