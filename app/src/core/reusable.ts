import { createLimit } from './limit.ts';

export interface Reusable<T> {
  /** Runs `work` alone with what is running, or starts it first. */
  use<R>(work: (tool: T) => Promise<R>, signal?: AbortSignal): Promise<R>;
  /** Ends it now. The next use starts it again. */
  end(): void;
}

/** Settles as `promise` does, but rejects as soon as `signal` aborts. */
export async function untilAborted<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  signal.throwIfAborted();
  const settled = new AbortController();
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { signal: settled.signal });
  });
  try {
    return await Promise.race([promise, aborted]);
  } finally {
    settled.abort();
  }
}

/** Something that is slow to start and holds much memory: kept for the next use, but not for ever. */
export function createReusable<T>(o: {
  start: () => Promise<T>;
  end: (tool: T) => void;
  idleMs: number;
}): Reusable<T> {
  const alone = createLimit(1);
  let running: Promise<T> | null = null;
  let idle: ReturnType<typeof setTimeout> | undefined;

  function started(): Promise<T> {
    if (running) return running;
    const starting = o.start();
    running = starting;
    starting.catch(() => {
      if (running === starting) running = null;
    });
    return starting;
  }

  function end(): void {
    clearTimeout(idle);
    void running?.then(o.end, () => {});
    running = null;
  }

  return {
    end,
    use: (work, signal) =>
      alone(async () => {
        clearTimeout(idle);
        try {
          return await work(await untilAborted(started(), signal));
        } finally {
          clearTimeout(idle);
          idle = setTimeout(end, o.idleMs);
        }
      }, signal),
  };
}
