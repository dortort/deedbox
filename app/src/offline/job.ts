import { GoogleError } from '../google/http.ts';
import { isPassing } from '../sync/converge.ts';
import { isCritical, keepContent } from '../vault/content.ts';
import type { OpenVault } from '../vault/open.ts';
import { dropCopy, readCopies, roomFor } from './copies.ts';

/** Versions the disk had no room for. Without this every edit would download them again. */
const refused = new WeakMap<OpenVault, Set<string>>();

/** Keeps the documents a household must be able to read anywhere, and none it can no longer see. */
export async function keepCritical(v: OpenVault, signal: AbortSignal): Promise<void> {
  const { app, model } = v;
  const wanted = new Set([...model.files.peek().keys()].filter((id) => isCritical(v, id)));
  for (const { fileId, vaultId, critical } of await readCopies(app.cache)) {
    if (vaultId !== v.id) continue;
    if (!model.item(fileId)) await dropCopy(app.cache, fileId);
    // Its type has changed since, and with it who has to make room for whom.
    else if (critical) wanted.add(fileId);
  }

  const tooMuch = refused.get(v) ?? new Set();
  refused.set(v, tooMuch);
  for (const fileId of wanted) {
    signal.throwIfAborted();
    const { md5Checksum: md5, size } = model.item(fileId) ?? {};
    const version = `${fileId}/${md5}`;
    // Google's own documents have no content to download, and no checksum.
    if (!md5 || tooMuch.has(version)) continue;
    const incoming = { fileId, size: Number(size), critical: isCritical(v, fileId) };
    if (!roomFor(await readCopies(app.cache), incoming, false)) continue;
    try {
      if (!(await keepContent(v, fileId, signal))) tooMuch.add(version);
    } catch (error) {
      if (!(error instanceof GoogleError) || error.kind === 'unauthorized') throw error;
      // It runs again once the connection is back.
      if (error.kind === 'offline') return;
      // A document that Drive refuses to one person must not keep the others from them.
      if (isPassing(error)) throw error;
    }
  }
}
