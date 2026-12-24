import { docType } from '@deedbox/registry';
import type { DriveItem } from '../google/drive.ts';
import { isPassing } from '../sync/converge.ts';
import type { OpenVault } from './open.ts';
import { noAccess } from './ops/record.ts';
import { readTags } from './tags.ts';

/** Larger files would push too much else out of the cache. */
const MAX_KEPT_BYTES = 20 * 1024 ** 2;

const DAY = 86_400_000;

export async function openContent(
  v: OpenVault,
  fileId: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const { app, model } = v;
  const item = model.item(fileId);
  if (!item) throw noAccess('file not found');
  const known = (await app.cache.blobs()).find((blob) => blob.fileId === fileId);
  const cached = known && (await app.cache.blob(fileId));
  const isSignedIn = app.auth.state.peek().status === 'active';
  if (cached && (known.md5 === item.md5Checksum || !isSignedIn)) {
    // The files used last are the last to go when there are too many.
    if (app.clock.now() - Date.parse(known.usedAt) > DAY && isSignedIn) {
      void keep(v, item, cached).catch(() => {});
    }
    return cached;
  }
  try {
    const blob = await app.drive.content(fileId, signal && { signal });
    // Not awaited: a full disk is no reason to keep the document from the reader.
    if (blob.size <= MAX_KEPT_BYTES) void keep(v, item, blob).catch(() => {});
    return blob;
  } catch (error) {
    // An older version is better than none, as long as Drive has not refused the file.
    if (cached && isPassing(error)) return cached;
    throw error;
  }
}

function keep({ app, id, model }: OpenVault, item: DriveItem, blob: Blob): Promise<void> {
  const type = model.files.peek().get(item.id)?.entry?.docType;
  const docTypeId = type ?? readTags(item.appProperties)?.type ?? '';
  return app.cache.sealBlob(item.id, blob, {
    vaultId: id,
    md5: item.md5Checksum ?? '',
    size: blob.size,
    usedAt: new Date(app.clock.now()).toISOString(),
    critical: docType(docTypeId)?.offline === true,
  });
}
