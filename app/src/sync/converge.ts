import type { Drive, DriveItem } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import type { DocRef } from './docs.ts';

const ROUNDS = 5;

/** An upload aborts after 30 s, so by then one that raced ours has landed or never will. */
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

/**
 * Drive cannot write conditionally. So this reads, merges, uploads and reads again until the file
 * holds what `next` wants. Null after too many rounds. The caller must hold the file's lock, and
 * check once more after RECHECK_MS, because a slow upload of another client can still land.
 */
export async function converge<T>(
  drive: Drive,
  { fileId, create }: DocRef,
  { parse, next }: Merger<T>,
): Promise<Saved<T> | null> {
  let wrote = false;
  for (let round = 0; round < ROUNDS; round++) {
    let item: DriveItem;
    try {
      // The head before the content: the other way round, a write in between would go unnoticed.
      item = await drive.get(fileId);
    } catch (error) {
      if (!create || !isMissing(error)) throw error;
      // The next round reads it back. If the ID was taken, the content may be somebody else's.
      await drive.createText({ ...create, id: fileId }, next(undefined) ?? '');
      wrote = true;
      continue;
    }
    const value = parse(await (await drive.content(fileId)).text());
    const text = next(value);
    if (text === null) return { item, value, wrote };
    const uploaded = await drive.replaceText(fileId, text, item.mimeType);
    wrote = true;
    const head = await drive.get(fileId);
    if (revision(head) === revision(uploaded)) return { item: head, value: parse(text), wrote };
  }
  return null;
}
