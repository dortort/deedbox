import { DocumentError } from '../preview/problem.ts';

/** Opens a ZIP and gives the text of one of its files. */
export interface Zip {
  names: string[];
  /** Null if there is no such file. `isCut` when it is longer than what is left of the limit. */
  text(name: string): Promise<{ text: string; isCut: boolean } | null>;
}

interface Entry {
  method: number;
  packedSize: number;
  offset: number;
}

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const END_BYTES = 22;
const MAX_COMMENT_BYTES = 0xffff;
/** Even a long presentation full of pictures has some hundreds. */
const MAX_ENTRIES = 10_000;

const view = async (blob: Blob) => new DataView(await blob.arrayBuffer());

function findEnd(tail: DataView): number {
  for (let at = tail.byteLength - END_BYTES; at >= 0; at--) {
    if (tail.getUint32(at, true) === END) return at;
  }
  throw new DocumentError('broken');
}

async function entriesOf(file: Blob): Promise<Map<string, Entry>> {
  const tail = await view(file.slice(-(END_BYTES + MAX_COMMENT_BYTES)));
  const end = findEnd(tail);
  const size = tail.getUint32(end + 12, true);
  const start = tail.getUint32(end + 16, true);
  const list = await view(file.slice(start, start + size));
  const entries = new Map<string, Entry>();
  let at = 0;
  while (at + 46 <= list.byteLength && list.getUint32(at, true) === ENTRY) {
    const nameBytes = list.getUint16(at + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(list.buffer, at + 46, nameBytes));
    if (entries.size === MAX_ENTRIES) throw new DocumentError('broken');
    entries.set(name, {
      method: list.getUint16(at + 10, true),
      packedSize: list.getUint32(at + 20, true),
      offset: list.getUint32(at + 42, true),
    });
    at += 46 + nameBytes + list.getUint16(at + 30, true) + list.getUint16(at + 32, true);
  }
  return entries;
}

/** Some kilobytes can unpack to gigabytes, so this stops at `maxBytes`. */
async function decode(
  packed: ReadableStream<Uint8Array<ArrayBuffer>>,
  method: number,
  maxBytes: number,
): Promise<{ text: string; size: number; isCut: boolean }> {
  const bytes = method === 8 ? packed.pipeThrough(new DecompressionStream('deflate-raw')) : packed;
  const reader = bytes.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { text, size, isCut: false };
    text += decoder.decode(value, { stream: true });
    size += value.length;
    if (size >= maxBytes) {
      void reader.cancel();
      return { text, size, isCut: true };
    }
  }
}

/** Many files of a ZIP can share one packed text, so `maxBytes` counts for all of them together. */
export async function openZip(file: Blob, maxBytes: number): Promise<Zip> {
  const entries = await entriesOf(file);
  let left = maxBytes;
  return {
    names: [...entries.keys()],
    async text(name) {
      const entry = entries.get(name);
      if (!entry) return null;
      if (left <= 0) return { text: '', isCut: true };
      const header = await view(file.slice(entry.offset, entry.offset + 30));
      if (header.byteLength < 30) throw new DocumentError('broken');
      const start = entry.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
      const packed = file.slice(start, start + entry.packedSize).stream();
      const { size, ...found } = await decode(packed, entry.method, left);
      left -= size;
      return found;
    },
  };
}
