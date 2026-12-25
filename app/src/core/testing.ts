import type { Clock } from '../app.ts';
import { createLocks } from './locks.ts';
import type { Locks } from './locks.ts';

export interface TestClock extends Clock {
  /** Lets work already started finish, then wakes sleepers in order until `ms` have passed. */
  advance(ms: number): Promise<void>;
}

export function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** Looked up once, because a test may replace the timers. Browsers have none. */
const { setImmediate } = globalThis as { setImmediate?: (done: () => void) => void };

/** What Web Crypto has not answered yet, for its threads may wait for long on a busy machine. */
const unanswered = new Set<Promise<unknown>>();
if (setImmediate) {
  const subtle = crypto.subtle as unknown as Record<
    string,
    (...args: unknown[]) => Promise<unknown>
  >;
  for (const name in subtle) {
    const run = subtle[name]?.bind(subtle);
    if (!run) continue;
    subtle[name] = (...args) => {
      const answer = run(...args);
      const end = () => unanswered.delete(answer);
      unanswered.add(answer);
      answer.then(end, end);
      return answer;
    };
  }
}

/** IndexedDB takes many macrotasks for one answer. In Node a timer would add waiting to each. */
async function turn(): Promise<void> {
  if (!setImmediate) return new Promise((resolve) => setTimeout(resolve, 0));
  for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}

/** Real macrotasks, because Web Crypto and IndexedDB do not settle within microtasks. */
export async function settle(turns = 40): Promise<void> {
  for (let quiet = 0; quiet < turns; quiet++) {
    if (unanswered.size > 0) quiet = 0;
    await Promise.allSettled(unanswered);
    await turn();
  }
}

export function testClock(start = Date.UTC(2027, 0, 1), idle = settle): TestClock {
  let now = start;
  const sleepers = new Set<{ at: number; wake: () => void }>();
  return {
    now: () => now,
    random: () => 0.5,
    sleep(ms, signal) {
      return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason);
        const sleeper = { at: now + ms, wake: resolve };
        sleepers.add(sleeper);
        signal?.addEventListener('abort', () => {
          sleepers.delete(sleeper);
          reject(signal.reason);
        });
      });
    },
    async advance(ms) {
      const end = now + ms;
      await idle();
      for (;;) {
        const next = [...sleepers].filter(({ at }) => at <= end).toSorted((a, b) => a.at - b.at)[0];
        if (!next) break;
        now = Math.max(now, next.at);
        sleepers.delete(next);
        next.wake();
        await idle();
      }
      now = end;
    },
  };
}

/** One object per simulated browser: tabs of the same person share it. */
export function testLocks(): Locks {
  const tails = new Map<string, Promise<unknown>>();
  const request = async (
    name: string,
    o: LockOptions,
    fn: (lock: Lock | null) => Promise<unknown>,
  ) => {
    const before = tails.get(name);
    if (before && o.ifAvailable) return fn(null);
    const { promise, resolve } = deferred();
    tails.set(name, promise);
    await before;
    try {
      return await fn({ name, mode: 'exclusive' });
    } finally {
      if (tails.get(name) === promise) tails.delete(name);
      resolve();
    }
  };
  return createLocks({ request } as unknown as LockManager);
}
