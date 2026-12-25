import { describe, expect, it } from 'vitest';
import { findPage } from './detect.ts';
import { distance, WHOLE } from './geometry.ts';
import type { Quad } from './geometry.ts';
import { drawn, grain, letterOf, photoOf } from './testing.ts';
import type { Paint } from './testing.ts';

const SIZE = { width: 300, height: 400 };
const quad = (...at: [number, number][]) => at.map(([x, y]) => ({ x, y })) as unknown as Quad;

const straight = quad([0.15, 0.12], [0.85, 0.12], [0.85, 0.88], [0.15, 0.88]);
const askew = quad([0.2, 0.16], [0.82, 0.1], [0.88, 0.82], [0.1, 0.9]);
const lying = quad([0.08, 0.35], [0.9, 0.22], [0.95, 0.62], [0.12, 0.78]);
const farAway = quad([0.3, 0.2], [0.7, 0.2], [0.9, 0.85], [0.1, 0.85]);

const tables = {
  dark: () => 60,
  light: () => 200,
  grainy: (x, y) => 110 + grain(x, y) * 40,
  'with light from one side': (x) => 40 + x / 3,
  checked: (x, y) => ((Math.floor(x / 25) + Math.floor(y / 25)) % 2 ? 90 : 150),
  striped: (x, y) => ((x + y * 0.2) % 40 < 20 ? 80 : 130),
  'made of planks': (x, y) =>
    (y % 57 < 2 ? 45 : 105 + Math.floor(y / 57) * 7) + 9 * Math.sin(x / 23 + y / 3),
} satisfies Record<string, Paint>;
const letter = letterOf(238, 50);

/** The farthest that a corner lies from its place, in points of the picture. */
function missedBy(found: Quad | null, real: Quad): number {
  if (!found) return Infinity;
  const scaled = ({ x, y }: { x: number; y: number }) => ({ x: x * 300, y: y * 400 });
  return Math.max(...real.map((p, i) => distance(scaled(p), scaled(found[i as 0]))));
}

describe.each(Object.entries(tables))('on a table that is %s', (_, table) => {
  it.each(Object.entries({ straight, askew, lying, farAway }))(
    'finds a sheet: %s',
    (_name, real) => {
      const photo = photoOf({ ...SIZE, table, quad: real, sheet: letter });
      expect(missedBy(findPage(photo), real)).toBeLessThan(2.5);
    },
  );
});

it('finds a dark sheet on a light table', () => {
  const photo = photoOf({ ...SIZE, table: () => 225, quad: askew, sheet: letterOf(70, 200) });
  expect(missedBy(findPage(photo), askew)).toBeLessThan(2.5);
});

it('finds a sheet with a finger on one side', () => {
  const photo = photoOf({ ...SIZE, table: () => 70, quad: straight, sheet: letter });
  for (let y = 180; y < 230; y += 1) photo.data.fill(120, (y * 300 + 30) * 4, (y * 300 + 75) * 4);
  expect(missedBy(findPage(photo), straight)).toBeLessThan(2.5);
});

it.each<[string, Paint]>([
  ['nothing at all', () => 128],
  ['only grain', (x, y) => 128 + grain(x, y) * 60],
  ['an empty table', tables['made of planks']],
  ['a checked cloth', tables['checked']],
  ['one straight edge', (x) => (x < 140 ? 60 : 220)],
])('finds no sheet in %s', (_, paint) => {
  expect(findPage(drawn(300, 400, paint))).toBeNull();
});

it('leaves a photo that shows nothing but the page to the person', () => {
  const photo = photoOf({ ...SIZE, table: () => 0, quad: WHOLE, sheet: letterOf(238, 50) });
  // The frame around the table on the page is not taken for the page.
  expect(findPage(photo)).toBeNull();
});

it.each([
  [1, 1],
  [8, 300],
])('has no trouble with a picture of %i by %i', (width, height) => {
  expect(findPage(drawn(width, height, () => 200))).toBeNull();
});
