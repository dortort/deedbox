import { computed, effect, signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import { onIdle, TOUCHES } from '../core/idle.ts';
import { SIGNED_OUT } from '../google/auth.ts';
import type { Bytes } from '../core/crypto.ts';
import type { Cache } from '../store/cache.ts';
import type { LockChoices, LockRecord } from '../store/cacheKey.ts';
import type { Passkey, Passkeys } from './passkeys.ts';

export type LockState =
  /** Nothing has been read since the page was loaded. */
  | 'locked'
  | 'open'
  /** Everything is out of sight, and the last edits are on their way into the cache. */
  | 'closing'
  /** Out of sight, but something that closing the page would lose is still running. */
  | 'held';

export interface AppLock {
  /** Null while App lock is off. */
  record: ReadonlySignal<LockRecord | null>;
  state: ReadonlySignal<LockState>;
  passkeys: Passkeys;
  turnOn(passkey: Passkey, secret: Bytes | null): Promise<void>;
  change(choices: LockChoices): Promise<void>;
  /** Asks for the passkey, so that nobody else turns it off on a device that lies open. */
  turnOff(): Promise<void>;
  /** Locks every tab. */
  lock(): void;
  /** Asks for the passkey, for this tab. */
  unlock(): Promise<void>;
  /** For somebody who has lost the passkey. */
  forget(): Promise<void>;
  /** Locks when the time has come. Returns the way to stop. */
  watch(): () => void;
  /** After a sign-out, which has removed the lock. */
  reset(): void;
}

export interface AppLockDeps {
  cache: Cache;
  passkeys: Passkeys;
  /** Nothing of what was read stays behind when the page is loaded again. */
  reload: () => void;
  /** Whether something is running that a reload would lose. */
  isBusy: () => boolean;
  page?: Window;
}

/** Set by `boot.ts` before anything else runs. */
export const appLock = signal<AppLock | null>(null);

export const DEFAULT_MINUTES = 5;
/** Long enough to answer Google's window or to take a picture, which hide the app on a phone. */
export const AWAY = 60_000;
/** More than a form needs to put what it was left with into the outbox. */
const SAVE = 500;
/** Other tabs need no more than this to know that somebody is there. */
const TELL_EVERY = 5000;
const SHOW_EVERY = 20_000;
/** Stands for a touch, where something else shows that somebody is there. */
const TOUCH: (typeof TOUCHES)[number] = 'pointermove';

type Told = 'locked' | 'lock-changed' | 'touched' | 'in-sight' | typeof SIGNED_OUT;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function openAppLock(d: AppLockDeps): Promise<AppLock> {
  const { cache, passkeys, page = window } = d;
  const record = signal(await cache.lock.get());
  const state = signal<LockState>(record.peek() ? 'locked' : 'open');
  const tabs = new BroadcastChannel(cache.name);
  let closing: AbortController | null = null;
  let isAsking = false;
  let onTold: ((what: Told) => void) | null = null;

  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a BroadcastChannel has none
  const tell = (type: Told) => tabs.postMessage({ type });

  async function close(): Promise<void> {
    if (state.peek() !== 'open' || !record.peek()) return;
    const { signal: undone } = (closing = new AbortController());
    // Forms save when they lose the focus or go away.
    const active = page.document.activeElement;
    if (active && 'blur' in active) (active as HTMLElement).blur();
    state.value = 'closing';
    await pause(SAVE);
    while (!undone.aborted) {
      if (!isAsking && !d.isBusy()) return d.reload();
      state.value = 'held';
      await pause(SAVE);
    }
  }

  async function follow(): Promise<void> {
    record.value = await cache.lock.get();
    const isStranded =
      state.peek() === 'locked' ? !record.peek() : record.peek() && !(await cache.lock.isOpen());
    if (isStranded) d.reload();
  }

  tabs.addEventListener('message', ({ data }: MessageEvent<{ type: Told }>) => {
    if (data.type === 'locked') void close();
    else if (data.type === 'lock-changed') void follow();
    // An open tab signs out by itself.
    else if (data.type === SIGNED_OUT && state.peek() === 'locked') void follow();
    else onTold?.(data.type);
  });

  const lock = () => {
    if (state.peek() !== 'open' || !record.peek()) return;
    tell('locked');
    void close();
  };

  /** Locks after `ms` without a touch in any tab. */
  function whenIdle(ms: number, stopped: AbortSignal): (what: Told) => void {
    let stop = onIdle(ms, lock, page);
    let toldAt = 0;
    const touched = () => {
      if (Date.now() - toldAt < TELL_EVERY || state.peek() !== 'open') return;
      toldAt = Date.now();
      tell('touched');
    };
    for (const type of TOUCHES) {
      page.addEventListener(type, touched, { capture: true, passive: true, signal: stopped });
    }
    stopped.addEventListener('abort', () => stop());
    return (what) => {
      if (what !== 'touched') return;
      stop();
      stop = onIdle(ms, lock, page);
    };
  }

  /** Locks a while after the last tab has gone out of sight. */
  function whenAway(stopped: AbortSignal): (what: Told) => void {
    const nobody = new EventTarget();
    let stop: (() => void) | null = null;
    const timer = setInterval(() => {
      if (!page.document.hidden) tell('in-sight');
    }, SHOW_EVERY);
    const look = () => {
      // A phone holds timers back meanwhile. This makes it look at the time.
      if (!page.document.hidden) nobody.dispatchEvent(new Event(TOUCH));
      stop?.();
      stop = page.document.hidden ? onIdle(AWAY, lock, nobody) : null;
      if (!stop) tell('in-sight');
    };
    page.document.addEventListener('visibilitychange', look, { signal: stopped });
    if (page.document.hidden) look();
    stopped.addEventListener('abort', () => {
      clearInterval(timer);
      stop?.();
    });
    return (what) => {
      if (stop && (what === 'in-sight' || what === 'touched')) look();
    };
  }

  return {
    record,
    state,
    passkeys,

    async turnOn({ credential, salt }, secret) {
      const choices = { minutes: DEFAULT_MINUTES, away: false };
      record.value = await cache.lock.turnOn({ credential, salt, ...choices }, secret);
      tell('lock-changed');
    },

    async change(choices) {
      record.value = await cache.lock.change(choices);
      tell('lock-changed');
    },

    async turnOff() {
      const now = record.peek();
      if (!now) return;
      await cache.lock.turnOff(await passkeys.ask(now));
      record.value = null;
      tell('lock-changed');
    },

    lock,

    async unlock() {
      isAsking = true;
      try {
        const now = await cache.lock.get();
        // Another tab has ended the lock or the whole sign-in meanwhile.
        if (!now && state.peek() === 'locked') return d.reload();
        const secret = now && (await passkeys.ask(now));
        if (now?.kind === 'key') {
          if (!secret) throw new Error('the passkey gave no secret');
          await cache.lock.open(secret);
        }
        record.value = now;
        closing?.abort();
        state.value = 'open';
      } finally {
        isAsking = false;
      }
    },

    async forget() {
      tell(SIGNED_OUT);
      await cache.wipe();
      tell('lock-changed');
      d.reload();
    },

    watch() {
      const minutes = computed(() => record.value?.minutes);
      const away = computed(() => record.value?.away ?? false);
      return effect(() => {
        if (minutes.value === undefined) return;
        const rules = new AbortController();
        const ms = minutes.value * 60_000;
        const listeners = [whenIdle(ms, rules.signal)];
        if (away.value) listeners.push(whenAway(rules.signal));
        const seen = () => {
          // Somebody who comes back after the time is up finds it locked, before they touch it.
          if (!page.document.hidden) page.dispatchEvent(new Event(TOUCH));
        };
        page.document.addEventListener('visibilitychange', seen, { signal: rules.signal });
        onTold = (what) => listeners.forEach((listener) => listener(what));
        return () => {
          onTold = null;
          rules.abort();
        };
      });
    },

    reset() {
      record.value = null;
    },
  };
}
