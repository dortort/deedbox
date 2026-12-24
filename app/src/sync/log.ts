import type { ActivityEvent } from '../vault/formats.ts';
import type { DocRef, SyncDeps } from './docs.ts';

export interface Log {
  append(e: ActivityEvent): Promise<void>;
  read(): Promise<ActivityEvent[]>;
  flush(): Promise<void>;
}

export interface LogOptions extends DocRef {
  /** Cache partition, as in createDocs. */
  vaultId: string;
  space: 'drive' | 'appDataFolder';
}

export function createLog(d: SyncDeps, o: LogOptions): Log {
  throw new Error('not implemented');
}
