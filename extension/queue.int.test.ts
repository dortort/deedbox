import { beforeEach, describe, expect, it } from 'vitest';
import { answer } from './answer.ts';
import { APP_ORIGIN } from './origins.ts';
import { CHUNK_BYTES, decodeChunk } from './protocol.ts';
import type { Reply } from './protocol.ts';
import { openQueue } from './queue.ts';
import type { Queue } from './queue.ts';

let made = 0;
let database = '';
let queue: Queue;
beforeEach(() => {
  database = `queue-${(made += 1)}`;
  queue = openQueue(database);
});

const pdf = (text: string) => new Blob([text], { type: 'application/pdf' });
const ask = (message: unknown, origin: string | undefined = APP_ORIGIN) =>
  answer(message, origin, queue);
const names = async () => (await queue.list()).map(({ name }) => name);

describe('the queue', () => {
  it('keeps what was captured in order, also for the next start', async () => {
    for (const name of ['c', 'a', 'b']) await queue.add({ name, blob: pdf(name) });
    queue = openQueue(database);
    expect(await names()).toEqual(['c', 'a', 'b']);
    expect((await queue.list())[0]).toEqual({
      id: expect.any(String) as string,
      name: 'c',
      type: 'application/pdf',
      size: 1,
    });
  });

  it('knows an attachment by its address until it is gone', async () => {
    await queue.add({ name: 'a', blob: pdf('a'), url: 'https://mail.google.com/1' });
    expect(await queue.has('https://mail.google.com/1')).toBe(true);
    expect(await queue.has('https://mail.google.com/2')).toBe(false);
    const [item] = await queue.list();
    await queue.remove(item?.id ?? '');
    expect(await queue.has('https://mail.google.com/1')).toBe(false);
  });
});

describe('the protocol', () => {
  it('hands a large item over in parts that make up the whole', async () => {
    const bytes = new Uint8Array(CHUNK_BYTES + 5).map((_, i) => (i * 31 + (i >> 8)) % 251);
    await queue.add({ name: 'scan.pdf', blob: new Blob([bytes]) });
    const reply = (await ask({ t: 'list' })) as Extract<Reply, { items: unknown }>;
    const id = reply.items[0]?.id;
    const parts: Uint8Array[] = [];
    for (const from of [0, CHUNK_BYTES]) {
      const { data } = (await ask({ t: 'chunk', id, from })) as Extract<Reply, { data: string }>;
      parts.push(decodeChunk(data));
    }
    expect(parts.map(({ length }) => length)).toEqual([CHUNK_BYTES, 5]);
    expect(Buffer.concat(parts).equals(Buffer.from(bytes))).toBe(true);
  });

  it('deletes only what is in Drive, and does not mind being told twice', async () => {
    await queue.add({ name: 'a', blob: pdf('a') });
    await queue.add({ name: 'b', blob: pdf('b') });
    const [a] = await queue.list();
    expect(await ask({ t: 'ack', id: a?.id })).toBeNull();
    expect(await ask({ t: 'ack', id: a?.id, fileId: '' })).toBeNull();
    expect(await names()).toEqual(['a', 'b']);
    for (let i = 0; i < 2; i += 1) {
      expect(await ask({ t: 'ack', id: a?.id, fileId: 'drive-1' })).toEqual({ ok: true });
      expect(await names()).toEqual(['b']);
    }
    expect(await ask({ t: 'chunk', id: a?.id, from: 0 })).toEqual({ gone: true });
  });

  it.each([
    'https://evil.example',
    'http://deedbox.dortort.dev',
    'https://deedbox.dortort.dev.evil.example',
    'https://deedbox.dortort.dev:8443',
    'null',
    '',
    undefined,
  ])('tells and deletes nothing for a page of %s', async (origin) => {
    await queue.add({ name: 'a', blob: pdf('a') });
    const [a] = await queue.list();
    // A missing origin must not become the default of a parameter.
    const asked = (message: unknown) => answer(message, origin, queue);
    expect(await asked({ t: 'list' })).toBeNull();
    expect(await asked({ t: 'chunk', id: a?.id, from: 0 })).toBeNull();
    expect(await asked({ t: 'ack', id: a?.id, fileId: 'drive-1' })).toBeNull();
    expect(await names()).toEqual(['a']);
  });

  it.each([
    null,
    'list',
    {},
    { t: 'other' },
    { t: 'chunk', id: 'x' },
    { t: 'chunk', id: 'x', from: -1 },
    { t: 'chunk', id: 'x', from: 0.5 },
    { t: 'chunk', id: 1, from: 0 },
  ])('does not answer %j', async (message) => {
    expect(await ask(message)).toBeNull();
  });
});
