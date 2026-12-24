import type { ReadonlySignal } from '@preact/signals';
import type { PageType } from '@deedbox/registry';
import type { Capabilities, DriveItem } from '../google/drive.ts';
import type { Items } from '../sync/docs.ts';
import type { FileEntry, PageDoc, VaultDoc } from './formats.ts';

export interface Model {
  vault: ReadonlySignal<VaultDoc | null>;
  pages: ReadonlySignal<ReadonlyMap<string, Page>>;
  files: ReadonlySignal<ReadonlyMap<string, VaultFile>>;
  folders: ReadonlySignal<ReadonlyMap<string, VaultFolder>>;
  item(id: string): DriveItem | undefined;
  system<T>(kind: 'access' | 'links' | 'score' | 'manifest'): ReadonlySignal<T | null>;
  locked: ReadonlySignal<boolean>;
}

export interface Page {
  id: string;
  doc: PageDoc;
  type: PageType | null;
  category: string;
  title: string;
  recordId: string;
  folderId: string | null;
  can: Capabilities;
  modifiedAt: string;
}

export interface VaultFile {
  id: string;
  item: DriveItem;
  pageId: string | null;
  folderId: string | null;
  entry: FileEntry | null;
  status: 'inbox' | 'filed';
  can: Capabilities;
}

export interface VaultFolder {
  id: string;
  name: string;
  pageId: string;
  order: number;
  slot: string | null;
  accountId: string | null;
  can: Capabilities;
}

export function createModel(items: Items, vaultId: string, me: string): Model {
  throw new Error('not implemented');
}
