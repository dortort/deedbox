import type { ComponentChildren, VNode } from 'preact';
import styles from './Badge.module.css';

export type Tone = 'neutral' | 'accent' | 'ok' | 'warn' | 'danger';

export function Badge(p: { tone?: Tone; children: ComponentChildren }): VNode {
  return <span class={`${styles.badge} ${styles[p.tone ?? 'neutral']}`}>{p.children}</span>;
}
