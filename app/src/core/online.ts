import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';

const connected = signal(true);
/** False only when the browser is sure. A network that leads nowhere shows in the feed instead. */
export const online: ReadonlySignal<boolean> = connected;

export function followConnection(target: EventTarget, isOnline: () => boolean): () => void {
  const read = () => {
    connected.value = isOnline();
  };
  read();
  target.addEventListener('online', read);
  target.addEventListener('offline', read);
  return () => {
    target.removeEventListener('online', read);
    target.removeEventListener('offline', read);
  };
}
