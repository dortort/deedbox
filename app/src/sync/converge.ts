import type { DriveItem } from '../google/drive.ts';
import { backoff, GoogleError, isRetryable, MAX_TRIES } from '../google/http.ts';
import type { DocRef, SyncDeps } from './docs.ts';

const ROUNDS = 5;

/** What a round has read is out of date after this, so it uploads nothing any more. */
const ROUND_MS = 30_000;
/** Longer than a round, so by then an upload that raced ours has landed or never will. */
export const RECHECK_MS = 60_000;
export const RETRY_MS = 30_000;

export interface Merger<T> {
  parse: (text: string) => T;
  /** The content to upload, or null when `remote` already holds everything. */
  next: (remote: T | undefined) => string | null;
}

export interface Saved<T> {
  item: DriveItem;
  value: T;
  wrote: boolean;
}

export function revision(item: DriveItem): string | undefined {
  return item.headRevisionId ?? item.md5Checksum;
}

export function isMissing(error: unknown): boolean {
  return error instanceof GoogleError && error.kind === 'no-access';
}

/** Whether trying again later can help without anybody doing something about it. */
export function isPassing(error: unknown): boolean {
  return error instanceof GoogleError && ['offline', 'server', 'rate'].includes(error.kind);
}

/** When to repeat a save that failed. Null when that cannot help. */
export function retryAt(now: number, error: unknown): number | null {
  const isRefused = error instanceof GoogleError && error.kind === 'unauthorized';
  // At once after a refused token, because the repeated save waits for the sign-in without a lock.
  if (isRefused && error.reason !== 'signed-out') return now;
  return isPassing(error) ? now + RETRY_MS : null;
}

/**
 * Drive cannot write conditionally. So this reads, merges, uploads and reads again until the file
 * holds what `next` wants. Null after too many rounds. The caller must hold the file's lock, and
 * check once more after RECHECK_MS, because a slow upload of another client can still land.
 */
export async function converge<T>(
  { clock, drive }: Pick<SyncDeps, 'clock' | 'drive'>,
  { fileId, create }: DocRef,
  { parse, next }: Merger<T>,
): Promise<Saved<T> | null> {
  let wrote = false;
  let refused = 0;
  /** Null when the upload was refused for now. The content to repeat it with must be read again. */
  const upload = async (send: () => Promise<DriveItem>): Promise<DriveItem | null> => {
    try {
      const uploaded = await send();
      wrote = true;
      return uploaded;
    } catch (error) {
      if (!(error instanceof GoogleError) || !isRetryable(error)) throw error;
      if (++refused >= MAX_TRIES) throw error;
      await backoff(clock, refused);
      return null;
    }
  };

  for (let round = 0; round < ROUNDS + refused; round++) {
    const inTime = { deadline: clock.now() + ROUND_MS };
    let item: DriveItem;
    try {
      // The head before the content: the other way round, a write in between would go unnoticed.
      item = await drive.get(fileId, inTime);
    } catch (error) {
      if (!create || !isMissing(error)) throw error;
      const text = next(undefined) ?? '';
      // The next round reads it back. If the ID was taken, the content may be somebody else's.
      await upload(() => drive.createText({ ...create, id: fileId }, text, inTime));
      continue;
    }
    const value = parse(await (await drive.content(fileId, inTime)).text());
    const text = next(value);
    if (text === null) return { item, value, wrote };
    const uploaded = await upload(() => drive.replaceText(fileId, text, item.mimeType, inTime));
    if (!uploaded) continue;
    const head = await drive.get(fileId, inTime);
    if (revision(head) === revision(uploaded)) return { item: head, value: parse(text), wrote };
  }
  return null;
}
