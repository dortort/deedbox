import type { ReadonlySignal } from '@preact/signals';
import type { Editor, SyncDeps } from '../sync/docs.ts';
import type { Log } from '../sync/log.ts';

export interface PrivateStore {
  doc<T>(
    name: string,
    o?: { cache?: false },
  ): {
    value: ReadonlySignal<T | undefined>;
    load(): Promise<T | undefined>;
    edit(change: (e: Editor, current: T | undefined) => void): Promise<void>;
  };
  log(name: string): Log;
  names(prefix: string): Promise<string[]>;
  remove(name: string): Promise<void>;
  removeAll(): Promise<void>;
}

export function createPrivateStore(d: SyncDeps): PrivateStore {
  throw new Error('not implemented');
}
