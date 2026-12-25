import { expect, it } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import { openVault } from '../vault/open.ts';
import { scanDraft } from './draft.ts';
import type { ScanDraft } from './draft.ts';
import { WHOLE } from './geometry.ts';
import type { Quad } from './geometry.ts';

const CORNERS: Quad = [
  { x: 0.1, y: 0.1 },
  { x: 0.9, y: 0.1 },
  { x: 0.9, y: 0.9 },
  { x: 0.1, y: 0.9 },
];
const photo = (text: string) => new Blob([text], { type: 'image/jpeg' });
const texts = ({ pages }: ScanDraft) => Promise.all(pages.value.map((page) => page.photo.text()));
const ids = ({ pages }: ScanDraft) => pages.value.map(({ id }) => id);

async function household() {
  const w = world();
  const ann = w.person('ann');
  const ref = await seedVault(w.google, ann, { name: 'Rivers' });
  const app = await w.app(ann);
  const v = await openVault(app, ref);
  /** As after a reload, which starts with nothing but what is stored. */
  const again = () => scanDraft({ ...v });
  return { w, app, v, again };
}

it('is the same for everybody who asks, and survives a reload', async () => {
  const { v, again } = await household();
  const scan = await scanDraft(v);
  expect(await scanDraft(v)).toBe(scan);
  await scan.add(photo('one'), CORNERS);
  await scan.add(photo('two'), null);
  await scan.change(ids(scan)[1] ?? '', { turns: 1 });
  await scan.choose({ name: 'Lease', target: 'page=home' });

  const later = await again();
  expect(later).not.toBe(scan);
  expect(await texts(later)).toEqual(['one', 'two']);
  expect(later.pages.value).toMatchObject([
    { quad: CORNERS, turns: 0, found: true },
    { quad: WHOLE, turns: 1, found: false },
  ]);
  expect(later.pages.value[0]?.photo.type).toBe('image/jpeg');
  expect(later.choices.value).toEqual({ name: 'Lease', look: 'clean', target: 'page=home' });
});

it('keeps the order through moving, deleting, adding and bringing back', async () => {
  const { v, again } = await household();
  const scan = await scanDraft(v);
  for (const text of ['one', 'two', 'three']) await scan.add(photo(text), null);
  const expectOrder = async (...order: string[]) => {
    expect(await texts(scan)).toEqual(order);
    expect(await texts(await again())).toEqual(order);
  };
  const [one = '', two = '', three = ''] = ids(scan);

  await scan.reorder([three, one, two]);
  await expectOrder('three', 'one', 'two');
  const bringBack = await scan.remove(three);
  await expectOrder('one', 'two');
  await scan.add(photo('four'), null);
  await expectOrder('one', 'two', 'four');
  await bringBack();
  await expectOrder('three', 'one', 'two', 'four');
  await scan.reorder([two, three, one, ids(scan)[3] ?? '']);
  await expectOrder('two', 'three', 'one', 'four');
  await (
    await scan.remove('unknown')
  )();
  await expectOrder('two', 'three', 'one', 'four');
});

it('puts another photo in the place of a page', async () => {
  const { v, again } = await household();
  const scan = await scanDraft(v);
  await scan.add(photo('blurred'), null);
  await scan.add(photo('two'), null);
  const [id = ''] = ids(scan);
  await scan.change(id, { turns: 2 });
  await scan.retake(id, photo('sharp'), CORNERS);
  const later = await again();
  expect(await texts(later)).toEqual(['sharp', 'two']);
  expect(later.pages.value[0]).toMatchObject({ id, quad: CORNERS, turns: 0, found: true });
});

it('leaves nothing on the device once it is sent', async () => {
  const { app, v, again } = await household();
  const scan = await scanDraft(v);
  await scan.add(photo('one'), null);
  await scan.choose({ name: 'Lease', look: 'mono' });
  await scan.clear();
  expect(scan.pages.value).toEqual([]);
  expect(scan.choices.value).toEqual({ name: '', look: 'mono', target: '' });
  expect(await app.cache.drafts('scan')).toEqual([]);
  expect((await again()).pages.value).toEqual([]);
});

it('belongs to one household', async () => {
  const { v } = await household();
  const scan = await scanDraft(v);
  await scan.add(photo('one'), null);
  await scan.choose({ name: 'Lease' });
  const other = await scanDraft({ ...v, id: 'other' });
  expect(other.pages.value).toEqual([]);
  expect(other.choices.value.name).toBe('');
});

it('does not keep a page of somebody who has signed out', async () => {
  const { app, v } = await household();
  const scan = await scanDraft(v);
  await app.cache.wipe();
  await expect(scan.add(photo('one'), null)).rejects.toMatchObject({ reason: 'signed-out' });
  expect(await app.cache.drafts('scan')).toEqual([]);
});
