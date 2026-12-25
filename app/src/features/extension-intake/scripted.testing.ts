import { CHUNK_BYTES, encodeChunk } from '../../../../extension/protocol.ts';
import type { Request } from '../../../../extension/protocol.ts';
import { connect } from './client.ts';
import type { Extension } from './client.ts';

export interface Scripted {
  extension: Extension;
  /** What the extension still holds, by ID. */
  held: Map<string, File>;
  asked: Request[];
  /** Runs before an answer, which it can replace. */
  before: (message: Request) => unknown;
}

/** The other side of the protocol, holding these files. The ID of each is its name. */
export function scripted(...files: File[]): Scripted {
  const held = new Map(files.map((file) => [file.name, file]));
  const answer = async (message: Request): Promise<unknown> => {
    if (message.t === 'list') {
      const items = [...held].map(([id, { name, type, size }]) => ({ id, name, type, size }));
      return { items };
    }
    const file = held.get(message.id);
    if (message.t === 'ack') {
      held.delete(message.id);
      return { ok: true };
    }
    if (!file) return { gone: true };
    const part = file.slice(message.from, message.from + CHUNK_BYTES);
    return { data: encodeChunk(new Uint8Array(await part.arrayBuffer())) };
  };
  const o: Scripted = {
    held,
    asked: [],
    before: () => undefined,
    extension: connect('extension', () => ({
      sendMessage(_id, message, respond) {
        // Chrome sends messages as JSON.
        const sent = JSON.parse(JSON.stringify(message)) as Request;
        o.asked.push(sent);
        void (async () => {
          const replaced = await o.before(sent);
          respond(replaced === undefined ? await answer(sent) : replaced);
        })();
      },
    })),
  };
  return o;
}
