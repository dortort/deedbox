import { signal } from '@preact/signals';

export interface Progress {
  vaultId: string;
  email: string;
  done: number;
  /** Null until Gmail has said how many there are. */
  total: number | null;
}

/** What this tab is importing. */
export const progress = signal<Progress | null>(null);
