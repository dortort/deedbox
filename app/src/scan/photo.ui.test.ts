import { expect, it } from 'vitest';
import certificateUrl from '../../../e2e/fixtures/photos/certificate.jpg?url';
import firstUrl from '../../../e2e/fixtures/photos/agreement-1.jpg?url';
import secondUrl from '../../../e2e/fixtures/photos/agreement-2.jpg?url';
import { readDocument } from '../pipeline/read.ts';
import { assemble } from './assemble.ts';
import { distance, WHOLE } from './geometry.ts';
import type { Quad } from './geometry.ts';
import { findInPhoto } from './photo.ts';
import type { PagePicture } from './photo.ts';
import { NotAPhoto } from './problem.ts';
import { findCorners, pictureOf } from './scanner.ts';

const SIZE = { width: 1500, height: 2000 };
const load = async (url: string) => (await fetch(url)).blob();
const at = (...corners: [number, number][]) =>
  corners.map(([x, y]) => ({ x: x / SIZE.width, y: y / SIZE.height })) as unknown as Quad;

const PHOTOS = [
  [firstUrl, at([235, 265], [1210, 205], [1335, 1690], [120, 1745])],
  [secondUrl, at([190, 150], [1265, 250], [1290, 1800], [90, 1650])],
  [certificateUrl, at([330, 330], [1190, 390], [1370, 1610], [150, 1500])],
] as const;
const ROOM = { pixels: 400_000, bytes: 1e9 };
// Pages are made in the worker, as in the app. On the thread of the page, Chromium packs a JPEG only
// when it has nothing else to do, or after a second.
const usual = { quad: PHOTOS[0][1], turns: 0, look: 'clean', ...ROOM } as const;

it.each(PHOTOS)('finds the corners of the sheet in %s', async (url, real) => {
  const photo = await load(url);
  for (const quad of [await findInPhoto(photo), await findCorners(photo)]) {
    const missed = real.map((p, i) => distance(p, quad?.[i as 0] ?? { x: 9, y: 9 }));
    expect(Math.max(...missed)).toBeLessThan(0.005);
  }
});

it('says when it cannot open a file, and goes on with the next one', async () => {
  const broken = new Blob(['no picture'], { type: 'image/heic' });
  await expect(findCorners(broken)).rejects.toBeInstanceOf(NotAPhoto);
  await expect(findInPhoto(broken)).rejects.toBeInstanceOf(NotAPhoto);
  await expect(pictureOf(broken, usual)).rejects.toBeInstanceOf(NotAPhoto);
  expect(await findCorners(await load(firstUrl))).not.toBeNull();
});

it('starts again after a request that was given up', async () => {
  const photo = await load(firstUrl);
  const stopping = new AbortController();
  const given = findCorners(photo, stopping.signal);
  stopping.abort();
  await expect(given).rejects.toThrow(/abort/i);
  const { width } = await pictureOf(photo, usual);
  expect(width).toBeGreaterThan(500);
});

/** The brightness at a place of the page, given as shares. */
async function brightness({ jpeg }: PagePicture, x: number, y: number): Promise<number> {
  const bitmap = await createImageBitmap(jpeg);
  const context = new OffscreenCanvas(1, 1).getContext('2d');
  context?.drawImage(bitmap, -x * bitmap.width, -y * bitmap.height);
  return Math.max(...(context?.getImageData(0, 0, 1, 1).data.slice(0, 3) ?? []));
}

it('straightens the page and takes the shadow off it', async () => {
  const photo = await load(firstUrl);
  const page = await pictureOf(photo, usual);
  expect(page.width / page.height).toBeCloseTo(1220 / 1492, 1);
  for (const [x, y] of [
    [0.02, 0.02],
    [0.98, 0.98],
  ] as const) {
    expect(await brightness(page, x, y)).toBeGreaterThan(235);
    expect(
      await brightness(await pictureOf(photo, { ...usual, look: 'photo' }), x, y),
    ).toBeLessThan(235);
  }
});

it('turns the page', async () => {
  const photo = await load(firstUrl);
  const upright = await pictureOf(photo, usual);
  const lying = await pictureOf(photo, { ...usual, turns: 1 });
  expect([lying.width, lying.height]).toEqual([upright.height, upright.width]);
});

it('keeps to the room it is given', async () => {
  const photo = await load(firstUrl);
  const small = await pictureOf(photo, { ...usual, pixels: 90_000 });
  expect(small.width * small.height).toBeLessThan(91_000);
  const large = await pictureOf(photo, usual);
  const packed = await pictureOf(photo, { ...usual, bytes: 15_000 });
  expect(large.jpeg.size).toBeGreaterThan(30_000);
  expect(packed.jpeg.size).toBeLessThanOrEqual(15_000);
  expect(packed.width).toBeLessThan(large.width);
  // Nothing fits into this, and a page that is still a page is better than none.
  expect((await pictureOf(photo, { ...usual, pixels: 90_000, bytes: 1 })).width).toBeGreaterThan(
    50,
  );
});

it('makes one PDF of three photos that Deedbox can read', { timeout: 120_000 }, async () => {
  const pages = await Promise.all(
    PHOTOS.map(async ([url]) => {
      const photo = await load(url);
      return { photo, quad: (await findCorners(photo)) ?? WHOLE, turns: 0 };
    }),
  );
  const seen: number[] = [];
  const onPage = (n: number) => seen.push(n);
  const pdf = await assemble({ title: 'Tenancy', look: 'clean', pages, onPage });
  expect(seen).toEqual([1, 2, 3]);
  expect(pdf.type).toBe('application/pdf');
  const { signal } = new AbortController();
  const { pages: read } = await readDocument(pdf, pdf.type, { signal });
  expect(read.map(({ from }) => from)).toEqual(['ocr', 'ocr', 'ocr']);
  expect(read[0]?.text).toMatch(/Tenancy agreement[\s\S]*Harbour Lettings[\s\S]*1,240\.00/);
  expect(read[1]?.text).toMatch(/Electricity meter[\s|]+48213\.6/);
  expect(read[2]?.text).toMatch(/Certificate of residence[\s\S]*RO-771904/);
});
