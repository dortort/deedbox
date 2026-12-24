import { randomBytes } from 'node:crypto';
import type { Answer, Call, Media } from './call.ts';
import type { Drive } from './drive.ts';
import { ApiError, invalid } from './errors.ts';
import type { JsonObject } from './schema.ts';

const WEEK = 7 * 86_400_000;
export const CHUNK = 256 * 1024;
/** The documented limit of an upload without a session. */
export const MAX_IN_ONE = 5_000_000;

type Bytes = Uint8Array<ArrayBuffer>;

interface Session {
  method: string;
  call: Call;
  type: string;
  declared: number | null;
  received: Bytes;
  expires: number;
  finished: JsonObject | null;
}

const concat = (a: Bytes, b: Bytes): Bytes => {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
};

/** Splits a multipart/related body into its metadata and its content. */
export function parseMultipart(contentType: string, body: Bytes): { json: string; media: Media } {
  const boundary = /boundary=(?:"([^"]+)"|([^;\s]+))/.exec(contentType)?.slice(1).find(Boolean);
  if (!boundary) throw new ApiError(400, 'badContent', 'Missing multipart boundary.');
  const raw = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  const parts: { headers: Headers; bytes: Bytes }[] = [];
  let at = raw.indexOf(`--${boundary}`);
  while (at >= 0) {
    const start = raw.indexOf('\r\n', at) + 2;
    const end = raw.indexOf(`\r\n--${boundary}`, start - 2);
    if (end < 0 || start < 2) break;
    const gap = raw.subarray(start - 2, end).indexOf('\r\n\r\n');
    if (gap < 0) break;
    const head = raw.subarray(start, start - 2 + gap).toString();
    parts.push({
      headers: new Headers(
        head
          .split('\r\n')
          .filter(Boolean)
          .map((line): [string, string] => {
            const colon = line.indexOf(':');
            return [line.slice(0, colon), line.slice(colon + 1).trim()];
          }),
      ),
      bytes: new Uint8Array(raw.subarray(start + 2 + gap, end)),
    });
    at = end + 2;
  }
  const [meta, content] = parts;
  if (parts.length !== 2 || !meta || !content) {
    throw new ApiError(400, 'badContent', 'Multipart body must have two parts.');
  }
  return {
    json: new TextDecoder().decode(meta.bytes),
    media: {
      type: content.headers.get('content-type') ?? 'application/octet-stream',
      bytes: content.bytes,
    },
  };
}

export class Uploads {
  drive: Drive;
  now: () => number;
  #sessions = new Map<string, Session>();

  constructor(drive: Drive, now: () => number) {
    this.drive = drive;
    this.now = now;
  }

  start(method: string, call: Call, url: URL): Response {
    this.drive.prepare(method, call);
    const id = randomBytes(24).toString('base64url');
    const declared = call.headers.get('x-upload-content-length');
    this.#sessions.set(id, {
      method,
      call,
      type: call.headers.get('x-upload-content-type') ?? 'application/octet-stream',
      declared: declared === null ? null : Number(declared),
      received: new Uint8Array(),
      expires: this.now() + WEEK,
      finished: null,
    });
    const location = new URL(url);
    location.searchParams.set('upload_id', id);
    return new Response(null, { headers: { location: location.href, 'x-guploader-uploadid': id } });
  }

  #session(id: string): Session {
    const session = this.#sessions.get(id);
    if (session && session.expires > this.now()) return session;
    throw new ApiError(404, 'notFound', 'The upload session was not found or has expired.');
  }

  /** What Google keeps of a request that broke off: whole chunks of its first half. */
  interrupt(id: string, headers: Headers, body: Bytes): void {
    const session = this.#sessions.get(id);
    const range = headers.get('content-range') ?? '';
    if (!session || session.finished || /\*\//.test(range)) return;
    const half = Math.floor(body.length / 2 / CHUNK) * CHUNK;
    // A browser may repeat a whole request by itself, which then takes the place of the first one.
    const from = Number(/^bytes (\d+)-/.exec(range)?.[1] ?? 0);
    session.received = concat(session.received.slice(0, from), body.slice(0, half));
  }

  /** Answers a PUT to a session: the finished file, or 308 with what has arrived. */
  put(id: string, headers: Headers, body: Bytes): { method: string; call: Call; answer: Answer } {
    const session = this.#session(id);
    const { method, call } = session;
    const reply = (answer: Answer) => ({ method, call, answer });
    if (session.finished) return reply(session.finished);

    const range = headers.get('content-range');
    const query = /^(?:bytes )?\*\/(\d+|\*)$/.exec(range ?? '');
    let total: number | null = body.length;
    if (query) {
      if (body.length > 0) throw invalid('A status query has no body.');
      total = query[1] === '*' ? session.declared : Number(query[1]);
    } else {
      let from = 0;
      if (range !== null) {
        const match = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(range);
        if (!match) throw invalid('Failed to parse Content-Range header.');
        from = Number(match[1]);
        total = match[3] === '*' ? null : Number(match[3]);
        if (Number(match[2]) - from + 1 !== body.length) {
          throw invalid('Content-Range does not match the length of the body.');
        }
        const last = total !== null && Number(match[2]) + 1 === total;
        if (!last && body.length % CHUNK !== 0) {
          throw invalid('Chunks must be multiples of 256 KiB.');
        }
      } else {
        session.received = new Uint8Array();
      }
      if (from > session.received.length) throw invalid('Content-Range leaves a gap.');
      session.received = concat(session.received.slice(0, from), body);
    }
    if (total === null || session.received.length < total) {
      const { length } = session.received;
      return reply(
        new Response(null, {
          status: 308,
          ...(length > 0 && { headers: { range: `bytes=0-${length - 1}` } }),
        }),
      );
    }
    if (session.declared !== null && session.declared !== session.received.length) {
      throw invalid('The upload is not as long as X-Upload-Content-Length said.');
    }
    const commit = this.drive.prepare(method, call);
    session.finished = commit({ type: session.type, bytes: session.received });
    return reply(session.finished);
  }
}
