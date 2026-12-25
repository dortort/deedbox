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
/** What this person has chosen that does not work, because somebody else's change counts. */
export const overtaken = signal<'locks' | 'passphrase' | null>(null);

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

type Task = (stop: AbortSignal, onWritten: () => void) => Promise<void>;

/**
 * Resolves once the change is written. Google Drive then takes a minute to confirm it, which
 * nobody has to wait for.
 */
function follow(what: 'locks' | 'passphrase', task: Task): Promise<void> {
  const { signal: open } = household;
  overtaken.value = null;
  return new Promise((resolve, reject) => {
    let isWritten = false;
    const onWritten = () => {
      isWritten = true;
      resolve();
    };
    task(open, onWritten).catch((error: unknown) => {
      if (isWritten && !open.aborted) {
        if (error instanceof LocksError) overtaken.value = what;
        else console.warn(error);
      }
      reject(error);
    });
  });
}

/** For a change after which what is stored has to be locked, or not any more. */
export function begin(v: OpenVault, task: Task): Promise<void> {
  return follow('locks', async (open, onWritten) => {
    try {
      await task(open, () => {
        work.value = { step: 'confirm' };
        onWritten();
      });
    } finally {
      if (!open.aborted && work.peek()?.step === 'confirm') work.value = null;
    }
    await sealNow(v, open);
  });
}

export const beginPassphrase = (task: Task): Promise<void> => follow('passphrase', task);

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
  let wasOff = false;
  const stops = [
    effect(() => {
      // The key is for one household only.
      if (app.vault.value) lock();
      const current = new AbortController();
      household = current;
      work.value = null;
      overtaken.value = null;
      return () => current.abort();
    }),
    effect(() => {
      const v = app.vault.value;
      const config = v && v.role !== 'partial' ? locksOf(v.model.vault.value) : null;
      requestUnlock.value = v && config ? () => ask(v) : null;
      // Another device has made a new key, and this one cannot read what is sealed with it.
      const isOther = fieldLock.value !== null && fieldLock.value.kid !== config?.kid;
      // Somebody else has just turned them on again, and Google Drive has not confirmed it yet.
      if (isOther || (wasOff && config && !config.off)) lock();
      wasOff = config?.off === true;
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
