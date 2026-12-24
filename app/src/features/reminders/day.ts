import { signal } from '@preact/signals';
import type { App } from '../../app.ts';
import { today } from '../../core/dates.ts';

const MINUTE = 60_000;
/** Null while nobody follows it. */
const shown = signal<string | null>(null);

/** Today, for lists that must not go stale when the app stays open overnight. */
export function currentDay({ clock }: Pick<App, 'clock'>): string {
  return shown.value ?? today(clock.now());
}

export function followDay({ clock }: Pick<App, 'clock'>): () => void {
  const update = () => {
    shown.value = today(clock.now());
  };
  update();
  const timer = setInterval(update, MINUTE);
  // Timers rest while a device sleeps.
  document.addEventListener('visibilitychange', update);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', update);
    shown.value = null;
  };
}
