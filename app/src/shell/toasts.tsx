import { signal } from '@preact/signals';
import type { VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Toast } from '../ui/Toast.tsx';
import type { ToastAction } from '../ui/Toast.tsx';
import styles from './toasts.module.css';

interface Shown {
  key: number;
  message: string;
  action?: ToastAction;
}

const MOST = 3;
const shown = signal<readonly Shown[]>([]);
let lastKey = 0;

export function toast(message: string, o: { action?: ToastAction } = {}): void {
  lastKey += 1;
  shown.value = [...shown.value, { key: lastKey, message, ...o }].slice(-MOST);
}

function dismiss(key: number): void {
  shown.value = shown.value.filter((other) => other.key !== key);
}

export function ToastHost(): VNode {
  const toasts = shown.value;
  const [held, setHeld] = useState(false);
  const oldest = toasts[0];

  // Nothing disappears while somebody is reading it or reaching for its button.
  useEffect(() => {
    if (!oldest || held) return;
    const timer = setTimeout(() => dismiss(oldest.key), oldest.action ? 12_000 : 6000);
    return () => clearTimeout(timer);
  }, [oldest, held]);
  useEffect(() => {
    if (toasts.length === 0) setHeld(false);
  }, [toasts.length]);

  return (
    <div
      role="status"
      class={styles.host}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocusCapture={() => setHeld(true)}
      onBlurCapture={() => setHeld(false)}
    >
      {toasts.map(({ key, message, action }) => (
        <Toast
          key={key}
          message={message}
          {...(action && { action })}
          onClose={() => dismiss(key)}
        />
      ))}
    </div>
  );
}
