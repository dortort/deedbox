import type { ReadonlySignal, Signal } from '@preact/signals';
import type { App } from '../app.ts';
import type { Json } from '../core/json.ts';
import type { NewItem } from '../google/drive.ts';
import type { CachedItem } from '../store/cache.ts';
import type { Register } from '../vault/formats.ts';

export interface DocRef {
  fileId: string;
  create?: NewItem;
}

export interface Docs {
  get<T>(fileId: string): T | undefined;
  edit<T>(ref: DocRef, change: (e: Editor, current: T | undefined) => void): Promise<void>;
  flush(): Promise<void>;
  state(fileId: string): ReadonlySignal<'saved' | 'saving' | 'waiting'>;
  settled(fileId: string): Promise<void>;
  overruled: ReadonlySignal<Overruled[]>;
}

export interface Editor {
  set(path: string[], v: Json, extra?: { src?: string; by?: string; sensitive?: true }): void;
  del(path: string[]): void;
}

export interface Overruled {
  fileId: string;
  path: string[];
  mine: Register;
  theirs: Register;
}

/** What this tab knows of one vault, by Drive ID. The feed and the documents write it, the model reads it. */
export type Items = Signal<ReadonlyMap<string, CachedItem>>;

export type SyncDeps = Pick<App, 'auth' | 'cache' | 'clock' | 'drive' | 'http' | 'locks'>;

/** `vaultId` is the cache partition: the vault's ID, or 'private' for the private store. */
export function createDocs(d: SyncDeps, vaultId: string, items: Items): Docs {
  throw new Error('not implemented');
}
