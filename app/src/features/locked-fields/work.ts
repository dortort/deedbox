import { effect, signal } from '@preact/signals';
import type { App } from '../../app.ts';
import { onIdle } from '../../core/idle.ts';
import { fieldLock, isLocking, requestUnlock } from '../../vault/fieldLock.ts';
import { locksOf, LocksError } from '../../vault/fieldLockState.ts';
import type { OpenVault } from '../../vault/open.ts';
import { ask } from './ask.ts';

export const IDLE_MINUTES = 10;
/** Several values that change at once are one piece of work. */
const PAUSE_MS = 3000;

export type Work = { step: 'confirm' } | { step: 'seal'; done: number; total: number };

/** What this tab is doing now, for the screens. */
export const work = signal<Work | null>(null);
/** Somebody else's change counts, and what this person has chosen and printed does not work. */
export const isOvertaken = signal(false);

let household = new AbortController();

/** Ends when the household is closed. */
export const whileOpen = (): AbortSignal => household.signal;

export async function sealNow(v: OpenVault, stop: AbortSignal): Promise<void> {
  const { sealVault } = await import('../../vault/seal.ts');
  try {
    await sealVault(v, stop, (done, total) => {
      if (total > 0) work.value = { step: 'seal', done, total };
    });
  } finally {
    if (work.peek()?.step === 'seal') work.value = null;
  }
}

/**
 * Resolves once the new key is written. Google Drive then takes a minute to confirm it, which
 * nobody has to wait for.
 */
export function begin(
  v: OpenVault,
  task: (stop: AbortSignal, onWritten: () => void) => Promise<void>,
): Promise<void> {
  const { signal: open } = household;
  isOvertaken.value = false;
  return new Promise((resolve, reject) => {
    let isWritten = false;
    const finish = async () => {
      try {
        await task(open, () => {
          isWritten = true;
          work.value = { step: 'confirm' };
          resolve();
        });
        work.value = null;
        await sealNow(v, open);
      } catch (error) {
        if (!open.aborted) {
          if (work.peek()?.step === 'confirm') work.value = null;
          if (isWritten && error instanceof LocksError) isOvertaken.value = true;
          else if (isWritten) console.warn(error);
        }
        reject(error);
      }
    };
    void finish();
  });
}

/** Goes on whenever this tab has the key and something is not stored as it should be. */
function keepSealed(v: OpenVault): () => void {
  const stopped = new AbortController();
  const { signal: end } = stopped;
  const watch = async () => {
    const { outstanding, uncleaned } = await import('../../vault/seal.ts');
    if (end.aborted) return;
    const stopWatching = effect(() => {
      if (outstanding(v).length === 0 && Object.keys(uncleaned(v)).length === 0) return;
      const quiet = new AbortController();
      const run = async () => {
        await v.app.clock.sleep(PAUSE_MS, quiet.signal);
        await sealNow(v, end);
      };
      run().catch((error: unknown) => {
        // Without a connection it starts again with the next change, or in the job.
        if (!quiet.signal.aborted && !end.aborted) console.warn(error);
      });
      return () => quiet.abort();
    });
    end.addEventListener('abort', stopWatching);
  };
  watch().catch(console.warn);
  return () => stopped.abort();
}

export function lock(): void {
  fieldLock.value = null;
}

export function followLocks(app: App): () => void {
  const stops = [
    effect(() => {
      // The key is for one household only.
      if (app.vault.value) lock();
      const current = new AbortController();
      household = current;
      work.value = null;
      isOvertaken.value = false;
      return () => current.abort();
    }),
    effect(() => {
      const v = app.vault.value;
      const config = v && v.role !== 'partial' ? locksOf(v.model.vault.value) : null;
      requestUnlock.value = v && config ? () => ask(v) : null;
      // Another device has made a new key, and this one cannot read what is sealed with it.
      if (fieldLock.value && fieldLock.value.kid !== config?.kid) lock();
    }),
    effect(() => (fieldLock.value ? onIdle(IDLE_MINUTES * 60_000, lock) : undefined)),
    effect(() => {
      const v = app.vault.value;
      return v && fieldLock.value ? keepSealed(v) : undefined;
    }),
  ];
  return () => {
    for (const stop of stops) stop();
    household.abort();
    requestUnlock.value = null;
    lock();
  };
}

export const mayHaveKey = (v: OpenVault | null): v is OpenVault =>
  v !== null && v.role !== 'partial';

export const areOn = (v: OpenVault): boolean => isLocking(v.model.vault.value);
