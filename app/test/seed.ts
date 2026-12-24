import type { FakeGoogle, FakeUser } from '@deedbox/fake-google';
import type { FieldValue } from '@deedbox/registry/fields.ts';
import type { VaultRef } from '../src/vault/open.ts';

export interface FileSpec {
  name: string;
  mimeType?: string;
  /** Default: a few bytes that differ per file. */
  content?: string | Uint8Array<ArrayBuffer>;
  docType?: string;
}

export interface PageSpec {
  type: string;
  title: string;
  id?: string;
  fields?: Record<string, FieldValue>;
  notes?: string;
  files?: FileSpec[];
}

export interface VaultSpec {
  name: string;
  pages?: PageSpec[];
  inbox?: FileSpec[];
}

export type SeedRole = 'full' | 'partial-view' | 'partial-edit';

/** With `as`, another person owns the vault and `user` is a member with that role. */
export function seedVault(
  google: FakeGoogle,
  user: FakeUser,
  spec: VaultSpec,
  o?: { as?: SeedRole },
): Promise<VaultRef> {
  throw new Error('not implemented');
}
