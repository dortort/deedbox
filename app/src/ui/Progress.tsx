import type { VNode } from 'preact';
import { useId } from 'preact/hooks';
import styles from './Progress.module.css';

/** Without a value the length of the work is unknown. */
export function Progress(p: { label: string; value?: number; max?: number }): VNode {
  const id = useId();
  return (
    <div class={styles.wrap}>
      <label for={id}>{p.label}</label>
      <progress id={id} class={styles.bar} value={p.value} max={p.max ?? 1} />
    </div>
  );
}
