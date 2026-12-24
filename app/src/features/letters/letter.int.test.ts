import type { FakeFile } from '@deedbox/fake-google';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { App } from '../../app.ts';
import type { OpenVault } from '../../vault/open.ts';
import { createLetter } from './letter.ts';
import type { Letter } from './letter.ts';

const spec = {
  name: 'Rivers',
  pages: [{ type: 'resources.letter', title: 'To Lola', id: 'lola' }],
};

let w: ReturnType<typeof world>;
const opened: Letter[] = [];
beforeEach(() => {
  w = world();
});
afterEach(() => {
  for (const letter of opened.splice(0)) letter.close();
});

/** The household on two devices of one person. */
async function two(o: Parameters<typeof w.open>[2] = {}) {
  const ann = w.person('ann', { name: 'Ann Rivers' });
  const ref = await seedVault(w.google, ann, spec);
  return { mine: await w.open(ann, ref), theirs: await w.open(ann, ref, o) };
}

async function open(v: OpenVault, fileId?: string): Promise<Letter> {
  const letter = createLetter(v, 'lola', fileId);
  opened.push(letter);
  await letter.load();
  return letter;
}

/** Requests that are sent again wait on the clock in between. */
async function finished(work: Promise<void>): Promise<void> {
  const state = { isDone: false };
  void work.then(() => (state.isDone = true));
  while (!state.isDone) await w.clock.advance(5000);
}

async function write(letter: Letter, text: string): Promise<void> {
  letter.put(text);
  await finished(letter.flush());
  expect(letter.error.value).toBeNull();
}

const textOf = (file: FakeFile) => new TextDecoder().decode(file.content);
const written = () =>
  Object.fromEntries(
    [...w.google.files.values()]
      .filter(({ mimeType, trashed }) => mimeType.startsWith('text/markdown') && !trashed)
      .map((file) => [file.name, textOf(file)]),
  );
const only = () => {
  const [file] = [...w.google.files.values()].filter(({ name }) => name === 'Letter.md');
  if (!file) throw new Error('no letter');
  return file;
};

it('makes the file with the first words, in the folder of the record, and then keeps to it', async () => {
  const { mine } = await two();
  const letter = await open(mine);
  expect(letter.text.value).toBe('');
  await letter.flush();
  expect(written()).toEqual({});
  await write(letter, 'Dear');
  await write(letter, 'Dear Lola');
  expect(written()).toEqual({ 'Letter.md': 'Dear Lola' });
  const file = mine.model.files.value.get(letter.fileId.value ?? '');
  expect(file).toMatchObject({ pageId: 'lola', status: 'filed' });
  expect(file?.entry).toMatchObject({ docType: 'resources.letter-document', source: 'letter' });
  expect(letter.state.value).toBe('saved');
  expect((await open(mine)).text.value).toBe('Dear Lola');
});

it('saves after a pause, together what was typed meanwhile', async () => {
  const { mine } = await two();
  const letter = await open(mine);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  letter.put('D');
  vi.advanceTimersByTime(1500);
  letter.put('Dear');
  vi.advanceTimersByTime(1500);
  expect(letter.state.value).toBe('unsaved');
  vi.advanceTimersByTime(500);
  vi.useRealTimers();
  await vi.waitFor(() => expect(letter.state.value).toBe('saved'));
  expect(written()).toEqual({ 'Letter.md': 'Dear' });
});

it('keeps both versions when two devices wrote at once', async () => {
  const { mine, theirs } = await two();
  await write(await open(theirs), 'Dear Lola');
  await mine.feed.poll();
  const letter = await open(mine);
  const other = await open(theirs);
  await write(other, 'Dear Lola, from the phone');
  await write(letter, 'Dear Lola, from the desk');
  expect(written()).toEqual({
    'Letter.md': 'Dear Lola, from the phone',
    'Letter by Ann Rivers.md': 'Dear Lola, from the desk',
  });
  expect(letter.other.value).toBe(other.fileId.value);
  // Each goes on in its own.
  await write(letter, 'Dear Lola, still from the desk');
  await write(other, 'Dear Lola, still from the phone');
  expect(written()).toEqual({
    'Letter.md': 'Dear Lola, still from the phone',
    'Letter by Ann Rivers.md': 'Dear Lola, still from the desk',
  });
  await theirs.feed.poll();
  expect((await open(theirs, letter.fileId.value ?? '')).text.value).toBe(
    'Dear Lola, still from the desk',
  );
});

it('keeps both when another person slips in between the look and the upload', async () => {
  let isDue = false;
  let his: App | null = null;
  const { mine, theirs } = await two({
    async before(r) {
      if (r.method !== 'PATCH' || !r.url.includes('/upload/') || !isDue) return;
      isDue = false;
      await his?.drive.replaceText(only().id, 'Dear Lola, slipped in', 'text/markdown');
    },
  });
  await write(await open(mine), 'Dear Lola');
  const file = only();
  const ben = w.person('ben', { name: 'Ben Rivers' });
  await mine.app.drive.permissions.create(file.id, {
    type: 'user',
    role: 'writer',
    emailAddress: ben.email,
    notify: false,
  });
  w.google.grant(ben, [file.id]);
  his = await w.app(ben);
  await theirs.feed.poll();
  const letter = await open(theirs);
  isDue = true;
  await write(letter, 'Dear Lola, from Ann');
  expect(written()).toEqual({
    'Letter.md': 'Dear Lola, from Ann',
    'Letter by Ben Rivers.md': 'Dear Lola, slipped in',
  });
  expect(letter.other.value).not.toBeNull();
});

it('keeps both when each began the letter', async () => {
  const { mine, theirs } = await two();
  const [letter, other] = [await open(mine), await open(theirs)];
  await write(other, 'One');
  await write(letter, 'Two');
  expect(written()).toEqual({ 'Letter.md': 'One', 'Letter by Ann Rivers.md': 'Two' });
  expect(letter.other.value).toBe(other.fileId.value);
});

it('sees no conflict in the same words, nor in a new name', async () => {
  const { mine, theirs } = await two();
  const letter = await open(mine);
  await write(letter, 'One');
  await theirs.feed.poll();
  const other = await open(theirs);
  await write(other, 'Two');
  await write(letter, 'Two');
  await theirs.app.drive.update(only().id, { name: 'Renamed.md' });
  await write(letter, 'Three');
  expect(written()).toEqual({ 'Renamed.md': 'Three' });
  expect(letter.other.value).toBeNull();
});

it('shows what another device wrote, unless something here waits to be saved', async () => {
  const { mine, theirs } = await two();
  const letter = await open(mine);
  await write(letter, 'One');
  await theirs.feed.poll();
  await write(await open(theirs), 'Two');
  await mine.feed.poll();
  letter.put('Mine');
  letter.follow();
  expect(letter.text.value).toBe('Mine');
  letter.put('One');
  letter.follow();
  await vi.waitFor(() => expect(letter.text.value).toBe('Two'));
});

it('writes a new file when the letter went to the trash', async () => {
  const { mine } = await two();
  const letter = await open(mine);
  await write(letter, 'One');
  const first = only();
  await mine.app.drive.update(first.id, { trashed: true });
  await write(letter, 'Two');
  expect(letter.fileId.value).not.toBe(first.id);
  expect(written()).toEqual({ 'Letter.md': 'Two' });
});

it('goes on in a new file when the letter is deleted right after a save', async () => {
  const isAsked = (r: Request) => r.method === 'GET' && r.url.includes('/revisions');
  let isDue = false;
  const { mine, theirs } = await two({
    async before(r) {
      if (!isDue || !isAsked(r)) return;
      isDue = false;
      await mine.app.drive.delete(only().id);
    },
  });
  const letter = await open(theirs);
  await write(letter, 'One');
  const first = only();
  isDue = true;
  await write(letter, 'Two');
  expect(isDue).toBe(false);
  expect(letter.isUnsaved()).toBe(false);
  await write(letter, 'Three');
  expect(letter.fileId.value).not.toBe(first.id);
  expect(written()).toEqual({ 'Letter.md': 'Three' });
});

/** Cuts the connection at each request in turn, and saves again on a new one. Counts the failures. */
async function cutOff(answered: boolean, first: string): Promise<number> {
  let failed = 0;
  for (let n = 1; ; n++) {
    w = world();
    const line = w.dying(n, answered);
    line.state.armed = false;
    const { theirs } = await two(line);
    const letter = await open(theirs);
    if (first) await write(letter, first);
    line.state.armed = true;
    letter.put('Two');
    await finished(letter.flush());
    if (!line.state.dead) return failed;
    // The request that got lost may have been one for the record, which is saved by itself.
    if (letter.state.value === 'failed') failed += 1;
    expect(letter.isUnsaved()).toBe(letter.state.value === 'failed');
    line.state.dead = false;
    line.state.armed = false;
    await write(letter, 'Three');
    expect(written()).toEqual({ 'Letter.md': 'Three' });
    expect(letter.other.value).toBeNull();
  }
}

it.each([true, false])(
  'stays one file after any lost request, answered: %s',
  async (answered) => {
    expect(await cutOff(answered, 'One')).toBeGreaterThan(2);
    expect(await cutOff(answered, '')).toBeGreaterThan(3);
  },
  60_000,
);

it('says that it cannot save where one may only look', async () => {
  const ben = w.person('ben');
  const ref = await seedVault(w.google, ben, spec, { as: 'partial-view' });
  const letter = await open(await w.open(ben, ref));
  letter.put('Mine');
  await finished(letter.flush());
  expect(letter.state.value).toBe('failed');
  expect(letter.error.value).not.toBeNull();
  expect(written()).toEqual({});
});
