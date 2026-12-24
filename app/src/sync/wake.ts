import type { Clock } from '../app.ts';

/** One timer that fires at the earliest time asked for, or with `replace` at the last one. */
export function createWake(clock: Clock, run: () => void): (at: number, replace?: boolean) => void {
  let next: { at: number; stop: AbortController } | null = null;

  async function sleep(at: number, signal: AbortSignal): Promise<void> {
    try {
      await clock.sleep(Math.max(0, at - clock.now()), signal);
    } catch {
      return;
    }
    next = null;
    run();
  }

  return (at, replace = false) => {
    if (next && next.at <= at && !replace) return;
    next?.stop.abort();
    const stop = new AbortController();
    next = { at, stop };
    void sleep(at, stop.signal);
  };
}
