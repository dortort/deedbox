import { computed, effect, signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { App } from '../../app.ts';

export interface LeftCalendar {
  vaultId: string;
  /** Null when the household was forgotten here. */
  name: string | null;
}

const found = signal<readonly LeftCalendar[]>([]);
/** Calendars that go on although this person no longer has full access to their household. */
export const leftBehind: ReadonlySignal<readonly LeftCalendar[]> = found;

/** Until the next start, whether the calendar was deleted or stays. */
export function dropLeft(vaultId: string): void {
  found.value = found.peek().filter((left) => left.vaultId !== vaultId);
}

/** Looks at every start, and again when a household was opened or closed. */
export function followLeftCalendars(app: App): () => void {
  const isActive = computed(() => app.auth.state.value.status === 'active');
  const openId = computed(() => app.vault.value?.id ?? null);
  let latest = {};
  const look = async (openVault: string | null) => {
    const own = (latest = { openVault });
    try {
      const { leftCalendars } = await import('../../reminders/calendar.ts');
      const left = await leftCalendars(app);
      if (own === latest) found.value = left;
    } catch (error) {
      // The next start tries again.
      console.warn(error);
    }
  };
  const stop = effect(() => {
    const id = openId.value;
    if (isActive.value) void look(id);
  });
  return () => {
    stop();
    latest = {};
    found.value = [];
  };
}
