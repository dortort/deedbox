import type { UploadOptions } from '../../google/upload.ts';
import type { VaultFile } from '../model.ts';
import type { OpenVault } from '../open.ts';

export type FileDest =
  { to: 'inbox' } | { to: 'page'; pageId: string; folderId?: string; slot?: string };

export function uploadTo(
  v: OpenVault,
  dest: FileDest,
  file: File,
  o: UploadOptions & { source: string; docType?: string; msg?: string },
): Promise<string> {
  throw new Error('not implemented');
}

export function moveFile(v: OpenVault, fileId: string, dest: FileDest): Promise<void> {
  throw new Error('not implemented');
}

export function linkFile(v: OpenVault, fileId: string, pageId: string): Promise<void> {
  throw new Error('not implemented');
}

export function renameFile(v: OpenVault, fileId: string, name: string): Promise<void> {
  throw new Error('not implemented');
}

export function trashFile(v: OpenVault, fileId: string): Promise<void> {
  throw new Error('not implemented');
}

export function createFolder(
  v: OpenVault,
  pageId: string,
  name: string,
  o?: { slot?: string; accountId?: string; id?: string },
): Promise<string> {
  throw new Error('not implemented');
}

export function renameFolder(v: OpenVault, folderId: string, name: string): Promise<void> {
  throw new Error('not implemented');
}

export function trashFolder(v: OpenVault, folderId: string): Promise<void> {
  throw new Error('not implemented');
}

/** `ids` are file and folder IDs of the page, in their new order. */
export function reorderFiles(v: OpenVault, pageId: string, ids: string[]): Promise<void> {
  throw new Error('not implemented');
}

export function findDuplicate(v: OpenVault, file: File): Promise<VaultFile | null> {
  throw new Error('not implemented');
}

export function findDuplicateOf(v: OpenVault, fileId: string): VaultFile | null {
  throw new Error('not implemented');
}
