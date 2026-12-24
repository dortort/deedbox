import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addFile, memoryVault } from '../../test/memoryVault.ts';
import { fakeProvider } from '../ai/testing/fakeProvider.ts';
import { deferred } from '../core/testing.ts';
import type { DocText } from '../pipeline/types.ts';
import type { OpenVault } from '../vault/open.ts';
import { createPage } from '../vault/ops/pages.ts';
import { ask, MAX_CALLS, MAX_STEPS } from './loop.ts';
import { answer, call, lastAnswer, question, step } from './testing.ts';
import type { Turn } from './types.ts';

vi.mock('../vault/content.ts', () => ({ openContent: async () => new Blob() }));

let v: OpenVault;
let passport: string;
beforeEach(async () => {
  v = await memoryVault();
  passport = await createPage(v, { type: 'family.person', title: 'Ann’s passport' });
});

const signal = new AbortController().signal;
const run = (
  replies: Parameters<typeof fakeProvider>[0],
  o: Partial<Parameters<typeof ask>[3]> & { room?: number; turns?: Turn[] } = {},
) => {
  const { room, turns = [question('When does the passport expire?')], ...rest } = o;
  const ai = fakeProvider(replies, room === undefined ? {} : { maxInputChars: room });
  return { ai, done: ask(ai, v, turns, { signal, ...rest }) };
};
const lastOf = (ai: ReturnType<typeof fakeProvider>, request = -1) =>
  ai.requests.at(request)?.messages.at(-1)?.content ?? '';

describe('steps', () => {
  it('end with the first answer', async () => {
    const { ai, done } = run([step(call('search', 'passport')), answer('In May.')]);
    expect(await done).toEqual({
      role: 'assistant',
      text: 'In May.',
      citations: [],
      files: [],
      checklist: null,
    });
    expect(ai.requests).toHaveLength(2);
    expect(lastOf(ai)).toContain(`record ${passport} | Ann’s passport`);
  });

  it('are at most eight, and the last one can only answer', async () => {
    const { ai, done } = run([
      ({ schema }) =>
        schema.properties?.calls ? step(call('search', 'visa')) : lastAnswer('I do not know.'),
    ]);
    expect((await done).text).toBe('I do not know.');
    expect(ai.requests).toHaveLength(MAX_STEPS);
    expect(ai.requests.filter(({ schema }) => schema.properties?.calls)).toHaveLength(7);
    expect(lastOf(ai)).toMatch(/Nothing found.*last step/s);
  });

  it('end early when there is no room for another result', async () => {
    for (let i = 0; i < 40; i += 1) {
      await createPage(v, { type: 'family.pet', title: `Rabbit with a long name ${i}` });
    }
    const room = 4300;
    const { ai, done } = run(
      [
        ({ messages, schema, system }) => {
          const size = system.length + messages.reduce((n, { content }) => n + content.length, 0);
          expect(size).toBeLessThanOrEqual(room);
          return schema.properties?.calls ? step(call('search', 'rabbit')) : lastAnswer('Many.');
        },
      ],
      { room },
    );
    expect((await done).text).toBe('Many.');
    expect(ai.requests.length).toBeLessThan(MAX_STEPS);
    expect(lastOf(ai, 1)).toContain('The best 12 of 40');
    expect(lastOf(ai)).toContain('There is more than fits here');
  });

  it('without a call or an answer count, and the model is told', async () => {
    const { ai, done } = run([step(), answer('  '), answer('Now.')]);
    expect((await done).text).toBe('Now.');
    expect(lastOf(ai)).toContain('neither called a tool nor answered');
  });

  it('fail when even the last one has no answer', async () => {
    const empty = { ...lastAnswer(''), answer: null };
    const { done } = run([({ schema }) => (schema.properties?.calls ? step() : empty)]);
    await expect(done).rejects.toMatchObject({ kind: 'bad-output' });
  });

  it('refuse a question that does not fit', async () => {
    const { ai, done } = run([answer('No')], { turns: [question('x'.repeat(9000))], room: 8000 });
    await expect(done).rejects.toMatchObject({ kind: 'too-long' });
    expect(ai.requests).toEqual([]);
  });
});

describe('calls', () => {
  const texts = (text: string): DocText => ({
    pages: [{ n: 1, text, from: 'text' }],
    truncated: false,
  });

  it('of one step run at the same time, and their results keep the order', async () => {
    const files = [await addFile(v, passport, 'a.txt'), await addFile(v, passport, 'b.txt')];
    const waiting = [deferred<DocText>(), deferred<DocText>()];
    let started = 0;
    const read = vi.fn(async () => {
      const mine = waiting[started];
      started += 1;
      // Both must have begun before either can end.
      if (started === 2) for (const [i, one] of waiting.entries()) one.resolve(texts(`text ${i}`));
      return mine?.promise ?? texts('');
    });
    const onCall = vi.fn();
    const calls = files.map((id) => call('read_file', id));
    const { ai, done } = run([step(...calls), answer('Read.')], { read, onCall });
    await done;
    expect(lastOf(ai)).toMatch(/a\.txt.*text 0.*b\.txt.*text 1/s);
    expect(onCall.mock.calls.map(([one]) => one)).toEqual(calls);
  });

  it('beyond the most of a step are left out', async () => {
    const { ai, done } = run([
      step(...Array.from({ length: 9 }, () => call('search', 'passport'))),
      answer('Found.'),
    ]);
    await done;
    expect(lastOf(ai).match(/<result /g)).toHaveLength(MAX_CALLS);
  });

  it.each([
    ['an unknown tool', { ...step(), calls: [{ tool: 'delete_file', argument: '1', page: 0 }] }],
    [
      'a name every object has',
      { ...step(), calls: [{ tool: 'toString', argument: '', page: 0 }] },
    ],
    ['no argument', { ...step(), calls: [{ tool: 'search' }] }],
    ['something besides', { ...step(), thoughts: 'hm' }],
    ['no object', []],
  ])('are not run when the step is malformed: %s', async (_, reply) => {
    const onCall = vi.fn();
    // The loop checks by itself: a provider of somebody else's server may not.
    const loose = {
      id: 'custom' as const,
      maxInputChars: 100_000,
      generateStructured: async () => reply,
    };
    const asked = ask(loose, v, [question('?')], { signal, onCall });
    await expect(asked).rejects.toMatchObject({ kind: 'bad-output' });
    expect(onCall).not.toHaveBeenCalled();
  });

  it('stop when the person stops', async () => {
    const stopping = new AbortController();
    const { ai, done } = run(
      [
        () => {
          stopping.abort();
          return step(call('search', 'passport'));
        },
      ],
      { signal: stopping.signal },
    );
    await expect(done).rejects.toMatchObject({ name: 'AbortError' });
    expect(ai.requests).toHaveLength(1);
  });
});

describe('citations', () => {
  it('are kept only for what a tool has returned', async () => {
    const other = await createPage(v, { type: 'family.pet', title: 'Rex' });
    const cited = [passport, other, 'made-up', passport].map((id) => ({ id, page: 3 }));
    const { done } = run([step(call('search', 'passport')), answer('Yes.', { citations: cited })]);
    expect((await done).citations).toEqual([{ kind: 'page', id: passport, page: null }]);
  });

  it('of an earlier answer still count', async () => {
    const citations = [{ kind: 'page' as const, id: passport, page: null }];
    const before: Turn = { ...question('In May.'), role: 'assistant', citations };
    const turns = [question('When?'), before, question('Sure?')];
    const said = answer('Yes.', { citations: [{ id: passport, page: 0 }] });
    const { ai, done } = run([said], { turns });
    expect((await done).citations).toEqual(citations);
    expect(ai.requests[0]?.messages.map(({ role }) => role)).toEqual(['user', 'assistant', 'user']);
  });
});

it('leaves out old turns that do not fit, and questions without an answer', async () => {
  const pair = (text: string): Turn[] => [
    question(text),
    { ...question('x'.repeat(800)), role: 'assistant' },
  ];
  const turns = [...pair('first'), ...pair('second'), question('no answer'), question('now')];
  const { ai, done } = run([answer('Yes.')], { turns, room: 5000 });
  await done;
  expect(ai.requests[0]?.messages.map(({ content }) => content.slice(0, 6))).toEqual([
    'second',
    expect.any(String),
    'now',
  ]);
});

it('takes one checklist and drops what is empty in it', async () => {
  const checklists = [
    { title: ' Leaving  home ', items: ['Keys', ' '] },
    { title: 'B', items: ['b'] },
  ];
  const { done } = run([answer('', { checklists })]);
  expect(await done).toMatchObject({
    text: '',
    checklist: { title: 'Leaving home', items: ['Keys'] },
  });
});
