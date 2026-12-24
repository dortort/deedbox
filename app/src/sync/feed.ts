import type { ReadonlySignal } from '@preact/signals';
import type { VaultRef } from '../vault/open.ts';
import type { Items, SyncDeps } from './docs.ts';

export interface Feed {
  status: ReadonlySignal<'idle' | 'syncing' | 'waiting' | 'offline'>;
  rebuild(): Promise<void>;
  poll(): Promise<void>;
  ingest(ids: string[]): Promise<{ found: string[]; missing: string[] }>;
  stop(): void;
}

export function createFeed(d: SyncDeps, ref: VaultRef, items: Items): Feed {
  throw new Error('not implemented');
}
