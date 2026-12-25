import { APP_ORIGIN } from './origins.ts';
import { CHUNK_BYTES, encodeChunk } from './protocol.ts';
import type { Reply, Request } from './protocol.ts';
import type { Queue } from './queue.ts';

function parse(message: unknown): Request | null {
  if (typeof message !== 'object' || message === null) return null;
  const { t, id, from, fileId } = message as Record<string, unknown>;
  if (t === 'list') return { t };
  if (typeof id !== 'string') return null;
  if (t === 'chunk' && Number.isSafeInteger(from) && Number(from) >= 0) {
    return { t, id, from: Number(from) };
  }
  if (t === 'ack' && typeof fileId === 'string' && fileId !== '') return { t, id, fileId };
  return null;
}

/** Null is for a sender that must not learn anything, not even that it was refused. */
export async function answer(
  message: unknown,
  origin: string | undefined,
  queue: Queue,
): Promise<Reply | null> {
  if (origin !== APP_ORIGIN) return null;
  const request = parse(message);
  switch (request?.t) {
    case undefined:
      return null;
    case 'list':
      return { items: await queue.list() };
    case 'chunk': {
      const bytes = await queue.read(request.id, request.from, CHUNK_BYTES);
      return bytes ? { data: encodeChunk(bytes) } : { gone: true };
    }
    case 'ack':
      await queue.remove(request.id);
      return { ok: true };
  }
}
