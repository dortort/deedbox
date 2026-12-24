export interface Locks {
  /** Resolves with undefined, without running `fn`, when `ifAvailable` is set and the lock is taken. */
  run<T>(name: string, fn: () => Promise<T>, o?: { ifAvailable?: boolean }): Promise<T | undefined>;
}

export function createLocks(manager: Pick<LockManager, 'request'>): Locks {
  return {
    run: (name, fn, o = {}) =>
      manager.request(name, { ifAvailable: o.ifAvailable ?? false }, async (lock) =>
        lock ? fn() : undefined,
      ),
  };
}
