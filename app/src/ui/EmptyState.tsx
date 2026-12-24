import type { ComponentChildren, VNode } from 'preact';
import { Icon } from './Icon.tsx';
import type { IconName } from './Icon.tsx';
import styles from './EmptyState.module.css';

export function EmptyState(p: {
  icon: IconName;
  /** Left out where the heading of the screen already says it. */
  title?: string;
  children?: ComponentChildren;
  action?: ComponentChildren;
}): VNode {
  return (
    <div class={styles.empty}>
      <span class={styles.icon}>
        <Icon name={p.icon} />
      </span>
      {p.title && <h2>{p.title}</h2>}
      {p.children && <div class={styles.text}>{p.children}</div>}
      {p.action}
    </div>
  );
}
