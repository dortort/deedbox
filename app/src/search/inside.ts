import type { VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { tagQuery } from '../vault/tags.ts';

const MOST = 50;

/**
 * Asks Drive which files contain these words, the best match first. Drive knows the text of
 * documents that this device never reads, and compares whole words only.
 */
export async function searchInside(
  v: OpenVault,
  query: string,
  signal: AbortSignal,
): Promise<VaultFile[]> {
  const text = query.trim().replaceAll(/['\\]/g, String.raw`\$&`);
  const wanted = `fullText contains '${text}' and ${tagQuery({ vault: v.id, kind: 'file' })}`;
  // Someone who was given a folder in a shared drive is no member of it and may not search it.
  const driveId = v.role === 'partial' ? null : v.driveId;
  const found: VaultFile[] = [];
  for await (const { id } of v.app.drive.list(wanted, driveId ? { driveId } : {})) {
    signal.throwIfAborted();
    const file = v.model.files.peek().get(id);
    if (file) found.push(file);
    if (found.length === MOST) break;
  }
  signal.throwIfAborted();
  return found;
}
