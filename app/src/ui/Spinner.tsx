import type { VNode } from 'preact';
import styles from './Spinner.module.css';

/** Without a label it is decorative, for use inside something that says what is happening. */
export function Spinner(p: { label?: string }): VNode {
  return (
    <span class={styles.wrap} role={p.label ? 'status' : undefined}>
      <span class={styles.ring} aria-hidden="true" />
      {p.label}
    </span>
  );
}
