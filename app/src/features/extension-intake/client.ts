import { MAX_FILE_BYTES } from '@deedbox/registry/validators.ts';
import { CHUNK_BYTES, decodeChunk } from '../../../../extension/protocol.ts';
import type { QueuedItem, Request } from '../../../../extension/protocol.ts';
import { safeFileName } from '../../core/fileName.ts';
import { withType } from '../../uploads/accept.ts';
import { t } from './strings.ts';

/** What Chrome gives a page that an installed extension wants to hear from. */
interface Runtime {
  sendMessage(id: string, message: Request, respond: (reply: unknown) => void): void;
  readonly lastError?: { message?: string } | undefined;
}

export interface Extension {
  /** Null when the extension is not installed in this browser. */
  list(): Promise<QueuedItem[] | null>;
  /** Null when the item is gone. `onProgress` gets the part that has arrived, from 0 to 1. */
  read(
    item: QueuedItem,
    o: { signal: AbortSignal; onProgress: (part: number) => void },
  ): Promise<File | null>;
  /** Lets the extension delete its copy, because this file in Drive has replaced it. */
  acknowledge(id: string, fileId: string): Promise<void>;
}

/** A page of names is far more than anybody captures before sending it. */
const MAX_ITEMS = 1000;
const MAX_NAME = 255;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** The answer comes from another origin, so nothing in it is taken as it is. */
function parseItem(value: unknown): QueuedItem | null {
  if (!isRecord(value)) return null;
  const { id, name, type, size } = value;
  if (typeof id !== 'string' || id === '' || typeof name !== 'string') return null;
  if (typeof type !== 'string' || !Number.isSafeInteger(size)) return null;
  if (Number(size) < 0 || Number(size) > MAX_FILE_BYTES) return null;
  const isMime = /^[\w.+-]+\/[\w.+-]+$/.test(type);
  return {
    id,
    // From the end, where the kind of file stands. The cut can leave half of an emoji.
    name: safeFileName(name.slice(-MAX_NAME).replace(/\p{Cs}/gu, ''), t('unnamed')).replaceAll(
      /\s+/g,
      ' ',
    ),
    type: isMime ? type : '',
    size: Number(size),
  };
}

function runtimeOf(): Runtime | undefined {
  return (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime;
}

export function connect(id: string, runtime: () => Runtime | undefined = runtimeOf): Extension {
  const ask = (message: Request): Promise<unknown> =>
    new Promise((resolve) => {
      const channel = runtime();
      if (!channel?.sendMessage) return resolve(null);
      channel.sendMessage(id, message, (reply) => {
        // Chrome prints an error for whoever does not look at this.
        resolve(channel.lastError ? null : reply);
      });
    });
  return {
    async list() {
      const reply = await ask({ t: 'list' });
      if (!isRecord(reply) || !Array.isArray(reply.items)) return null;
      return reply.items.slice(0, MAX_ITEMS).flatMap((item) => parseItem(item) ?? []);
    },
    async read({ id: item, name, type, size }, { signal, onProgress }) {
      const parts: Blob[] = [];
      for (let from = 0; from < size; from += CHUNK_BYTES) {
        const reply = await ask({ t: 'chunk', id: item, from });
        signal.throwIfAborted();
        if (isRecord(reply) && reply.gone === true) return null;
        if (!isRecord(reply) || typeof reply.data !== 'string') throw new Error('no answer');
        const bytes = decodeChunk(reply.data);
        if (bytes.length !== Math.min(CHUNK_BYTES, size - from)) throw new Error('a part is short');
        parts.push(new Blob([bytes]));
        onProgress((from + bytes.length) / size);
      }
      return withType(new File(parts, name, { type }));
    },
    async acknowledge(item, fileId) {
      await ask({ t: 'ack', id: item, fileId });
    },
  };
}
