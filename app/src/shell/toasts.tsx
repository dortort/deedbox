import { signal } from '@preact/signals';
import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Toast } from '../ui/Toast.tsx';
import type { ToastAction } from '../ui/Toast.tsx';
import styles from './toasts.module.css';

interface Shown {
  key: number;
  message: string;
  action?: ToastAction;
}

interface TimedProps {
  toast: Shown;
  isHeld: boolean;
  onClose: () => void;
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

function Timed({ toast: { key, message, action }, isHeld, onClose }: TimedProps): VNode {
  useEffect(() => {
    if (isHeld) return;
    const timer = setTimeout(() => dismiss(key), action ? 12_000 : 6000);
    return () => clearTimeout(timer);
  }, [key, action, isHeld]);
  return <Toast message={message} {...(action && { action })} onClose={onClose} />;
}

export function ToastHost(): VNode {
  const hostRef = useRef<HTMLDivElement>(null);
  // Nothing disappears while somebody is reading it or reaching for its button.
  const [isHeld, setHeld] = useState(false);
  const close = (key: number) => {
    dismiss(key);
    // The browser does not tell about the focus that went with the button.
    setHeld(hostRef.current?.matches(':hover') ?? false);
  };
  return (
    <div
      ref={hostRef}
      role="status"
      class={styles.host}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocusCapture={() => setHeld(true)}
      onBlurCapture={() => setHeld(false)}
    >
      {shown.value.map((one) => (
        <Timed key={one.key} toast={one} isHeld={isHeld} onClose={() => close(one.key)} />
      ))}
    </div>
  );
}
