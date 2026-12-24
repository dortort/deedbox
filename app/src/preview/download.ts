import { safeFileName } from '../core/fileName.ts';
import type { VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { openContent } from '../vault/content.ts';
import { t } from './strings.ts';

const REVOKE_MS = 60_000;

/** Larger files go through Google Drive, which can carry on where a download broke off. */
export const MAX_DOWNLOAD_BYTES = 500 * 1000 ** 2;

export function sizeOf(file: VaultFile): number {
  return Number(file.item.size ?? 0);
}

/** The name on show, with the ending of the original so that the right program opens it. */
export function downloadName({ item }: VaultFile): string {
  const ending = /\.[^.]+$/.exec(item.originalFilename ?? '')?.[0] ?? '';
  const isThere = item.name.toLowerCase().endsWith(ending.toLowerCase());
  return safeFileName(isThere ? item.name : `${item.name}${ending}`, t('unnamed'));
}

export function saveBlob(blob: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  // Safari reads the address some time after the click.
  setTimeout(() => URL.revokeObjectURL(link.href), REVOKE_MS);
}

/** Opens Google Drive's own page of the file. */
export function openInDrive({ item }: VaultFile): void {
  if (item.webViewLink) window.open(item.webViewLink, '_blank', 'noopener');
}

export async function downloadFile(v: OpenVault, file: VaultFile): Promise<void> {
  if (sizeOf(file) > MAX_DOWNLOAD_BYTES) openInDrive(file);
  else saveBlob(await openContent(v, file.id), downloadName(file));
}
