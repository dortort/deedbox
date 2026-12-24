import { docType } from '@deedbox/registry';
import type { DriveItem } from '../google/drive.ts';
import { keepCopy, readCopies } from '../offline/copies.ts';
import { isPassing } from '../sync/converge.ts';
import type { OpenVault } from './open.ts';
import { noAccess } from './ops/record.ts';
import { readTags } from './tags.ts';

const DAY = 86_400_000;

function itemOf(v: OpenVault, fileId: string): DriveItem {
  const item = v.model.item(fileId);
  if (!item) throw noAccess('file not found');
  return item;
}

export async function openContent(
  v: OpenVault,
  fileId: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const { app } = v;
  const item = itemOf(v, fileId);
  const known = (await app.cache.blobs()).find((blob) => blob.fileId === fileId);
  const cached = known && (await app.cache.blob(fileId));
  const isSignedIn = app.auth.state.peek().status === 'active';
  if (cached && (known.md5 === item.md5Checksum || !isSignedIn)) {
    // The files used last are the last to go when there are too many.
    if (app.clock.now() - Date.parse(known.usedAt) > DAY && isSignedIn) {
      void keep(v, item, cached, true).catch(() => {});
    }
    return cached;
  }
  try {
    const blob = await app.drive.content(fileId, signal && { signal });
    // Not awaited: a full disk is no reason to keep the document from the reader.
    void keep(v, item, blob, true).catch(() => {});
    return blob;
  } catch (error) {
    // An older version is better than none, as long as Drive has not refused the file.
    if (cached && isPassing(error)) return cached;
    throw error;
  }
}

/** Whether every device keeps this document, opened or not. */
export function isCritical({ model }: OpenVault, fileId: string): boolean {
  const type = model.files.peek().get(fileId)?.entry?.docType;
  const docTypeId = type ?? readTags(model.item(fileId)?.appProperties)?.type ?? '';
  return docType(docTypeId)?.offline === true;
}

/** Keeps the present version without anybody having opened it. False when there is no room. */
export async function keepContent(
  v: OpenVault,
  fileId: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const { cache, drive } = v.app;
  const item = itemOf(v, fileId);
  const known = (await readCopies(cache)).find((copy) => copy.fileId === fileId);
  const cached = known?.md5 === item.md5Checksum ? await cache.blob(fileId) : null;
  if (cached && known?.critical === isCritical(v, fileId)) return true;
  return keep(v, item, cached ?? (await drive.content(fileId, signal && { signal })), false);
}

function keep(v: OpenVault, item: DriveItem, blob: Blob, opened: boolean): Promise<boolean> {
  const { cache, clock } = v.app;
  const copy = {
    fileId: item.id,
    vaultId: v.id,
    md5: item.md5Checksum ?? '',
    size: blob.size,
    usedAt: new Date(clock.now()).toISOString(),
    critical: isCritical(v, item.id),
  };
  return keepCopy(cache, blob, copy, opened);
}
