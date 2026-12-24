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
  return <img class={styles.mark} src={`${import.meta.env.BASE_URL}icon.svg`} alt="" />;
}
