import type { ComponentChildren, VNode } from 'preact';
import styles from './Plain.module.css';

/** The page around everything that comes before a household is open. */
export function Plain(p: { children: ComponentChildren }): VNode {
  return (
    <div class={styles.page}>
      <header class={styles.brand}>
        <Mark />
        Deedbox
      </header>
      <main class={styles.main}>{p.children}</main>
    </div>
  );
}

export function Mark(): VNode {
  return (
    <svg class={styles.mark} viewBox="0 0 32 32" aria-hidden="true">
      <rect x="2" y="9" width="28" height="19" rx="4" />
      <path d="M11 9V7a3 3 0 0 1 3-3h4a3 3 0 0 1 3 3v2M2 16h11M19 16h11" />
      <circle cx="16" cy="16.5" r="3" />
    </svg>
  );
}
