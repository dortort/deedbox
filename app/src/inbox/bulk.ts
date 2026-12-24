import { createLimit } from '../core/limit.ts';
import { isMissing } from '../sync/converge.ts';
import type { VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { moveFile } from '../vault/ops/files.ts';
import { relocate } from '../vault/ops/place.ts';

/** How many files one action takes on at a time. */
export const MOST = 100;

export interface Ended<T> {
  done: T[];
  /** What the others rejected with. */
  failed: unknown[];
}

/** One that fails does not stop the others. */
export async function forEach<T>(
  items: readonly T[],
  run: (item: T) => Promise<unknown>,
  o: { atOnce?: number; onProgress?: (n: number) => void } = {},
): Promise<Ended<T>> {
  const { atOnce = 4, onProgress } = o;
  const places = createLimit(atOnce);
  let n = 0;
  const results = await Promise.allSettled(
    items.map((item) =>
      places(async () => {
        try {
          await run(item);
        } finally {
          onProgress?.((n += 1));
        }
      }),
    ),
  );
  const failed = results.flatMap((result): unknown[] =>
    result.status === 'rejected' ? [result.reason] : [],
  );
  if (failed.length > 0) console.warn(...failed);
  return { done: items.filter((_, i) => results[i]?.status === 'fulfilled'), failed };
}

/** Puts a file that `trashFile` took out of the Inbox back. It is not there any more for the model. */
export async function restoreFile(v: OpenVault, { id, can }: VaultFile): Promise<void> {
  if (can.canTrash) await v.feed.ingest([await v.app.drive.update(id, { trashed: false })]);
  else await relocate(v, id, { tags: { status: 'inbox' } });
}

/** Undoes a move out of the Inbox. A file that somebody has deleted since stays deleted. */
export async function backToInbox(v: OpenVault, fileId: string): Promise<void> {
  try {
    await moveFile(v, fileId, { to: 'inbox' });
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}
