export interface Locks {
  run<T>(name: string, fn: () => Promise<T>, o?: { ifAvailable?: boolean }): Promise<T | undefined>;
}

export function createLocks(manager: Pick<LockManager, 'request'>): Locks {
  throw new Error('not implemented');
}
