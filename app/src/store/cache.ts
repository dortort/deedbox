import type { Json } from '../core/json.ts';
import type { Account } from '../google/auth.ts';
import type { DriveItem, NewItem } from '../google/drive.ts';
import type { ActivityEvent } from '../vault/formats.ts';

export interface Session {
  account: Account;
  vaultId: string | null;
}

export interface CachedItem {
  item: DriveItem;
  doc?: Json;
}

export interface OutboxEntry {
  fileId: string;
  patch: Json;
  create?: NewItem;
  uploadedAt?: string;
  head?: string;
  createdAt: string;
}

export interface BlobMeta {
  vaultId: string;
  md5: string;
  size: number;
  usedAt: string;
  critical: boolean;
}

export interface Draft {
  id: string;
  kind: 'scan' | 'shared';
  createdAt: string;
  meta: Json;
  parts: Blob[];
}

export interface Cache {
  session: { get(): Promise<Session | null>; set(s: Session): Promise<void> };
  loadVault(vaultId: string): Promise<CachedItem[]>;
  cursor(vaultId: string): Promise<{ token: string; rebuiltAt: string } | null>;
  /** One transaction. */
  apply(
    vaultId: string,
    c: {
      put: CachedItem[];
      remove: string[];
      cursor?: string;
      outbox?: OutboxEntry;
      events?: ActivityEvent[];
    },
  ): Promise<void>;
  outbox(vaultId: string): Promise<(OutboxEntry & { key: number })[]>;
  dropOutbox(key: number): Promise<void>;
  events(vaultId: string): Promise<(ActivityEvent & { key: number })[]>;
  dropEvents(keys: number[]): Promise<void>;
  blob(fileId: string): Promise<Blob | null>;
  sealBlob(fileId: string, b: Blob, m: BlobMeta): Promise<void>;
  blobs(): Promise<(BlobMeta & { fileId: string })[]>;
  dropBlob(fileId: string): Promise<void>;
  putDraft(d: Draft): Promise<void>;
  drafts(kind: Draft['kind']): Promise<Draft[]>;
  dropDraft(id: string): Promise<void>;
  incomingCount(): Promise<number>;
  adoptIncoming(): Promise<void>;
  wipe(vaultId?: string): Promise<void>;
}

/** Shared files wait in a second database, `<name>-incoming`. */
export function openCache(name = 'deedbox'): Promise<Cache> {
  throw new Error('not implemented');
}
