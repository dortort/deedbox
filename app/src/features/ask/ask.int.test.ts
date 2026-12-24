import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole, VaultSpec } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import { fakeProvider } from '../../ai/testing/fakeProvider.ts';
import { activeProvider, AiError } from '../../ai/types.ts';
import { allChats, chatsOf, deleteChat } from '../../ask/chat.ts';
import { answer as says } from '../../ask/testing.ts';
import { deferred } from '../../core/testing.ts';
import type { OpenVault } from '../../vault/open.ts';
import { archivePage } from '../../vault/ops/pages.ts';
import { maySaveChecklist, saveChecklist } from './proposals.ts';
import { looksLikeQuestion } from './question.ts';
import { answer, askIn, removeChat, runs, stop, stopAll } from './sessions.ts';
import { suggestions } from './suggest.ts';

let w: World;
let ann: FakeUser;
beforeEach(() => {
  w = world();
  ann = w.person('ann');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  stopAll();
  activeProvider.value = null;
});

const open = async (spec: Partial<VaultSpec> = {}, as?: SeedRole): Promise<OpenVault> =>
  w.open(ann, await seedVault(w.google, ann, { name: 'Home', ...spec }, as ? { as } : {}));
const when = { text: 'When?', files: [] };
const textsOf = (v: OpenVault) =>
  chatsOf(v.app, v.id).map(({ turns }) => turns.map(({ text }) => text));

/** A model that answers only when the test lets it. */
function slowModel() {
  const [asked, reply] = [deferred(), deferred<object>()];
  activeProvider.value = fakeProvider([
    () => {
      asked.resolve();
      return reply.promise;
    },
  ]);
  return { asked: asked.promise, reply: (text: string) => reply.resolve(says(text)) };
}

it('keeps the question first and the answer once it is there', async () => {
  const v = await open();
  const model = slowModel();
  const id = await askIn(v, null, when);
  await model.asked;
  expect(textsOf(v)).toEqual([['When?']]);
  expect(runs.value.get(id)?.status).toBe('working');
  model.reply('Now.');
  await answer(v, id);
  expect(textsOf(v)).toEqual([['When?', 'Now.']]);
  expect(runs.value.has(id)).toBe(false);
});

it('keeps a question without an answer after a failure, and can try again', async () => {
  const v = await open();
  activeProvider.value = fakeProvider([new AiError('rate'), says('Now.')]);
  const id = await askIn(v, null, when);
  await answer(v, id);
  expect(runs.value.get(id)).toEqual({ status: 'failed', why: 'rate' });
  await answer(v, id);
  expect(textsOf(v)).toEqual([['When?', 'Now.']]);
});

it('drops an answer that comes after somebody has stopped it', async () => {
  const v = await open();
  const model = slowModel();
  const id = await askIn(v, null, when);
  await model.asked;
  const stopped = stop(id);
  model.reply('Too late.');
  await stopped;
  expect(textsOf(v)).toEqual([['When?']]);
  expect(runs.value.has(id)).toBe(false);
});

it('does not bring back a chat that was deleted while an answer was on its way', async () => {
  const v = await open();
  const model = slowModel();
  const id = await askIn(v, null, when);
  await model.asked;
  const removed = removeChat(v, id);
  model.reply('Too late.');
  await removed;
  await w.clock.advance(0);
  await allChats(v.app).load();
  expect(textsOf(v)).toEqual([]);
  expect(await v.app.private.names('chat-')).toEqual([]);
});

it('does not bring back a chat that another device has deleted', async () => {
  const ref = await seedVault(w.google, ann, { name: 'Home' });
  const [v, other] = [await w.open(ann, ref), await w.open(ann, ref)];
  const model = slowModel();
  const id = await askIn(v, null, when);
  await model.asked;
  await w.clock.advance(60_000);
  await allChats(other.app).load();
  await deleteChat(other.app, id);
  await allChats(v.app).load();
  model.reply('Too late.');
  await answer(v, id);
  await w.clock.advance(60_000);
  expect(await other.app.private.names('chat-')).toEqual([]);
});

it.each(['full', 'partial-view', 'partial-edit'] as const)(
  'saves a checklist as a record once, where the person may: %s',
  async (as) => {
    const v = await open({ pages: [{ type: 'family.person', title: 'Anna' }] }, as);
    expect(maySaveChecklist(v)).toBe(as === 'full');
    if (as !== 'full') return;
    const list = { title: 'Leaving home', items: ['Turn off the water', 'Lock up'] };
    const id = crypto.randomUUID();
    expect(await saveChecklist(v, id, list)).toBe(id);
    await saveChecklist(v, id, list);
    const made = [...v.model.pages.value.values()].filter(({ title }) => title === 'Leaving home');
    expect(made).toHaveLength(1);
    expect(made[0]?.category).toBe('resources');
    expect(made[0]?.doc.notes.v).toBe('- Turn off the water\n- Lock up');
  },
);

it('suggests questions about what is in the household', async () => {
  const v = await open({
    pages: [
      { id: 'late', type: 'insurance.home', title: 'House', fields: { renewalDate: '2029-01-01' } },
      { type: 'family.person', title: 'Anna', fields: { passportExpires: '2027-05-14' } },
      {
        type: 'passwords.code',
        title: 'Alarm',
        files: [{ name: 'Alarm.pdf' }],
      },
    ],
  });
  expect(suggestions(v)).toEqual([
    'What is coming up for Anna?',
    'Which documents are missing for Anna?',
    'What is covered by House?',
    'Make a checklist of the documents I still have to find.',
  ]);
  await archivePage(v, 'late', true);
  expect(suggestions(v).join(' ')).not.toContain('House');
  expect(suggestions(await open())).toEqual([]);
});

it.each([
  ['When does it end', true],
  ['how much?', true],
  ['Passport?', true],
  ['which documents are missing', true],
  ['when', false],
  ['Anna passport', false],
  ['whenever wherever', false],
  ['?', false],
  ['', false],
])('takes “%s” for a question: %s', (text, isQuestion) => {
  expect(looksLikeQuestion(text)).toBe(isQuestion);
});
