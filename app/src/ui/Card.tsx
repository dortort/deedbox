import type { ComponentChildren, VNode } from 'preact';
import { useId } from 'preact/hooks';
import styles from './Card.module.css';

/** With a title it is a named region of the screen. */
export function Card(p: {
  title?: string;
  actions?: ComponentChildren;
  children: ComponentChildren;
}): VNode {
  const id = useId();
  if (!p.title) return <div class={styles.card}>{p.children}</div>;
  return (
    <section class={styles.card} aria-labelledby={id}>
      <header class={styles.header}>
        <h2 id={id}>{p.title}</h2>
        {p.actions}
      </header>
      {p.children}
    </section>
  );
}
