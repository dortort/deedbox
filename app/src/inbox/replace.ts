import { whileWorking } from '../core/unsaved.ts';
import { replaceFile } from '../google/upload.ts';
import type { VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { renameFile } from '../vault/ops/files.ts';
import { readAgain } from './read.ts';

const endingOf = (name: string) => /\.\w{1,8}$/.exec(name)?.[0] ?? '';

/**
 * Puts another scan under the ID of a file. Its place, its name and what the record says about it
 * stay, and what the new scan says waits for a review.
 */
export function replaceScan(
  v: OpenVault,
  { id, item }: VaultFile,
  scan: File,
  onProgress: (sent: number) => void,
): Promise<void> {
  return whileWorking(async () => {
    await v.feed.ingest([await replaceFile(v.app.upload, id, scan, { onProgress })]);
    const [before, after] = [endingOf(item.name), endingOf(scan.name)];
    // Other programs go by the ending.
    if (after && after.toLowerCase() !== before.toLowerCase()) {
      await renameFile(v, id, item.name.slice(0, item.name.length - before.length) + after);
    }
    await readAgain(v, id);
  });
}
