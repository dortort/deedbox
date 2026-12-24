import type { ReadonlySignal } from '@preact/signals';
import type { App } from '../app.ts';
import type { Json } from '../core/json.ts';
import type { Docs } from '../sync/docs.ts';
import type { Feed } from '../sync/feed.ts';
import type { Member } from './formats.ts';
import type { Model } from './model.ts';

export interface VaultRef {
  id: string;
  name: string;
  driveId: string | null;
  role: 'owner' | 'full' | 'partial';
}

export interface OpenVault {
  app: App;
  id: string;
  driveId: string | null;
  me: string;
  role: 'owner' | 'full' | 'partial';
  model: Model;
  docs: Docs;
  feed: Feed;
  log(e: {
    type: string;
    page?: string;
    file?: string;
    created?: string[];
    data?: Record<string, Json>;
  }): void;
  editable: ReadonlySignal<boolean>;
}

export function findVaults(app: App): Promise<VaultRef[]> {
  throw new Error('not implemented');
}

export function createVault(
  app: App,
  o: { name: string; parentId?: string; members?: Record<string, Member> },
): Promise<VaultRef> {
  throw new Error('not implemented');
}

export function openVault(app: App, ref: VaultRef): Promise<OpenVault> {
  throw new Error('not implemented');
}
