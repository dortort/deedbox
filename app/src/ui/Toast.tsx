import type { VNode } from 'preact';
import { IconButton } from './IconButton.tsx';
import { t } from './strings.ts';
import styles from './Toast.module.css';

export interface ToastAction {
  label: string;
  run: () => void | Promise<void>;
}

/** The parent holds the live region and the timing. */
export function Toast(p: { message: string; action?: ToastAction; onClose: () => void }): VNode {
  const { action } = p;
  return (
    <div class={styles.toast}>
      <span class={styles.message}>{p.message}</span>
      {action && (
        <button
          type="button"
          class={styles.action}
          onClick={() => {
            p.onClose();
            void action.run();
          }}
        >
          {action.label}
        </button>
      )}
      <IconButton icon="close" label={t('dismiss')} onClick={p.onClose} />
    </div>
  );
}
