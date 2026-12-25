import type { Bytes } from '../app/src/core/crypto.ts';

/** As text a chunk is a third larger. Chrome refuses messages of more than 64 MiB. */
export const CHUNK_BYTES: number = 8 * 1024 * 1024;

export interface QueuedItem {
  id: string;
  name: string;
  type: string;
  size: number;
}

/** What the page asks. The extension cannot start, so it only ever answers. */
export type Request =
  | { t: 'list' }
  | { t: 'chunk'; id: string; from: number }
  /** The file is in Drive, under this ID. The extension then deletes its copy. */
  | { t: 'ack'; id: string; fileId: string };

export type Reply =
  | { items: QueuedItem[] }
  | { data: string }
  | { ok: true }
  /** There is no such item, or no longer. */
  | { gone: true };

const PIECE = 0x8000;

// In pieces, because byte by byte a chunk would block the page for seconds.
export function encodeChunk(bytes: Bytes): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += PIECE) {
    binary += String.fromCharCode(...bytes.subarray(i, i + PIECE));
  }
  return btoa(binary);
}

/** Throws when it is no base64. */
export function decodeChunk(data: string): Bytes {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
