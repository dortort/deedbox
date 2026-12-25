import { afterEach, expect, it, vi } from 'vitest';
import { readPdf } from '../../../test/pdf.ts';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import { signal } from '@preact/signals';
import type { App } from '../../app.ts';
import { actionsFor, panelsFor } from '../../features.ts';
import type { OpenVault } from '../../vault/open.ts';
import feature from './feature.ts';
import { savePdf } from './savePdf.ts';
import { closeLetters, hasUnsaved, letterFor } from './sessions.ts';
import { lettersOf } from './which.ts';

vi.mock('../../pdf/fonts.ts', () => import('../../../test/pdf.ts'));
vi.mock('../../pdf/draw.ts', () => import('../../../test/pdf.ts'));

afterEach(closeLetters);

const spec = {
  name: 'Rivers',
  pages: [
    { type: 'resources.letter', title: 'To Lola', id: 'lola' },
    { type: 'insurance.home', title: 'Home', id: 'home' },
  ],
};

const target = (v: OpenVault, id: string) => {
  const page = v.model.pages.value.get(id);
  if (!page) throw new Error('no page');
  return { vault: v, page };
};
const panels = (v: OpenVault, id: string) =>
  panelsFor('page.section', target(v, id), [feature]).map((panel) => panel.id);
const actions = (v: OpenVault) =>
  lettersOf(v, 'lola').map((file) =>
    actionsFor('file', { ...target(v, 'lola'), file }, [feature]).map(({ id }) => id),
  );

it.each<SeedRole>(['full', 'partial-edit'])('%s: writes a letter and its PDF', async (as) => {
  const w = world();
  const ann = w.person('ann');
  const v = await w.open(ann, await seedVault(w.google, ann, spec, { as }));
  expect(panels(v, 'lola')).toEqual(['letters']);
  expect(panels(v, 'home')).toEqual([]);

  const letter = await letterFor(v, 'lola', null);
  letter.put('Dear Lola,\n\nwith **love**');
  expect(hasUnsaved()).toBe(true);
  await letter.flush();
  expect(letter.error.value).toBeNull();
  expect(hasUnsaved()).toBe(false);
  expect(await letterFor(v, 'lola', null)).toBe(letter);
  expect(actions(v)).toEqual([['edit-letter']]);

  const { page } = target(v, 'lola');
  const first = await savePdf(v, page, letter.text.value ?? '');
  expect(first.name).toBe('To Lola.pdf');
  expect(v.model.files.value.get(first.id)).toMatchObject({ pageId: 'lola' });
  // Another one takes its place instead of standing beside it.
  const second = await savePdf(v, page, 'Dear Lola, again');
  expect(second.id).toBe(first.id);
  const { title, pages } = await readPdf(await v.app.drive.content(second.id));
  expect(title).toBe('To Lola');
  expect(pages[0]?.text).toContain('Dear Lola, again');
  expect(lettersOf(v, 'lola')).toHaveLength(1);
});

it('partial-view: reads a letter, once there is one', async () => {
  const w = world();
  const ben = w.person('ben');
  const file = { name: 'Letter.md', content: 'Dear Lola' };
  const [first, home] = spec.pages;
  const pages = [{ ...first, type: 'resources.letter', title: 'To Lola', files: [file] }, home];
  const filled = { name: 'Rivers', pages: pages.filter((page) => page !== undefined) };
  const ref = await seedVault(w.google, ben, filled, { as: 'partial-view' });
  const v = await w.open(ben, ref);
  // It was uploaded, not written here.
  expect(lettersOf(v, 'lola')).toEqual([]);
  expect(panels(v, 'lola')).toEqual([]);

  const item = [...w.google.files.values()].find(({ name }) => name === 'Letter.md');
  const owner = await w.app(w.person('owner'));
  await owner.drive.update(item?.id ?? '', { appProperties: { 'vf.src': 'letter' } });
  await v.feed.ingest([item?.id ?? '']);
  expect(panels(v, 'lola')).toEqual(['letters']);
  expect(actions(v)).toEqual([[]]);
  const letter = await letterFor(v, 'lola', null);
  expect(letter.text.value).toBe('Dear Lola');

  letter.put('Dear Max');
  await letter.flush();
  expect(letter.error.value).toMatchObject({ kind: 'no-access' });
  expect(new TextDecoder().decode(w.google.files.get(item?.id ?? '')?.content)).toBe('Dear Lola');
});

it('describes what was done, and forgets the letters of a household that is closed', async () => {
  const w = world();
  const ann = w.person('ann');
  const v = await w.open(ann, await seedVault(w.google, ann, spec));
  vi.stubGlobal('addEventListener', vi.fn());
  vi.stubGlobal('removeEventListener', vi.fn());
  const vault = signal<OpenVault | null>(v);
  const stop = feature.start?.({ vault } as unknown as App);
  const letter = await letterFor(v, 'lola', null);
  letter.put('Mine');
  expect(hasUnsaved()).toBe(true);
  vault.value = null;
  expect(hasUnsaved()).toBe(false);
  stop?.();
  vi.unstubAllGlobals();
  const describe = feature.activity?.['letter.save'];
  const event = { type: 'letter.save', at: '', by: '' } as unknown as Parameters<
    NonNullable<typeof describe>
  >[0];
  expect(describe?.({ ...event, page: 'lola' }, v)).toBe('wrote in the letter of “To Lola”');
  expect(describe?.(event, v)).toBe('wrote in the letter of a record');
});
