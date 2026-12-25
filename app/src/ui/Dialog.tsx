import type { ComponentChildren, VNode } from 'preact';
import { useId, useLayoutEffect, useRef } from 'preact/hooks';
import { isSetAside } from '../core/unsaved.ts';
import { IconButton } from './IconButton.tsx';
import { t } from './strings.ts';
import styles from './Dialog.module.css';

/** Open for as long as it is mounted. */
export function Dialog(p: {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
  /** Buttons, in reading order: the main one last. */
  actions?: ComponentChildren;
  size?: 'small' | 'medium' | 'large';
}): VNode {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const openerRef = useRef<Element | null>(null);
  const isAside = isSetAside.value;

  useLayoutEffect(() => {
    // An open dialog would keep people from using the lock screen.
    if (isAside) return;
    const element = dialogRef.current;
    openerRef.current ??= document.activeElement;
    (openerRef.current as HTMLElement | null)?.focus();
    element?.showModal();
    // Removing an open dialog would leave the focus on the body instead of giving it back.
    return () => element?.close();
  }, [isAside]);

  return (
    <dialog
      ref={dialogRef}
      class={`${styles.dialog} ${styles[p.size ?? 'medium']}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // A cancelled file input inside the dialog bubbles the same event.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        p.onClose();
      }}
    >
      <header class={styles.header}>
        <h2 id={titleId}>{p.title}</h2>
        <IconButton icon="close" label={t('close')} onClick={p.onClose} />
      </header>
      <div class={styles.body}>{p.children}</div>
      {p.actions && <footer class={styles.actions}>{p.actions}</footer>}
    </dialog>
  );
}
