import { describe, expect, it } from 'vitest';
import {
  areaOf,
  distance,
  homography,
  isUsable,
  mapQuad,
  moveCorner,
  sizeOf,
  turned,
  WHOLE,
} from './geometry.ts';
import type { Point, Quad } from './geometry.ts';

const quad = (...at: [number, number][]) => at.map(([x, y]) => ({ x, y })) as unknown as Quad;

const SHAPES = {
  'a rectangle': quad([100, 200], [1300, 200], [1300, 1800], [100, 1800]),
  'a parallelogram': quad([300, 100], [1400, 300], [1200, 1900], [100, 1700]),
  'a sheet seen from below': quad([500, 300], [1000, 300], [1400, 1800], [100, 1800]),
  'a sheet seen from a corner': quad([235, 265], [1210, 205], [1335, 1690], [120, 1745]),
} satisfies Record<string, Quad>;

describe.each(Object.entries(SHAPES))('%s', (_, shape) => {
  const placeOf = homography(shape);

  it('has its corners at the corners of the page', () => {
    for (const [i, { x, y }] of WHOLE.entries()) {
      expect(distance(placeOf(x, y), shape[i as 0])).toBeLessThan(1e-6);
    }
  });

  it('has its middle where the diagonals cross, and keeps lines straight', () => {
    const [a, b, c, d] = shape;
    const cross = (p: Point, q: Point, r: Point) =>
      ((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)) / distance(p, q);
    const middle = placeOf(0.5, 0.5);
    expect(Math.abs(cross(a, c, middle))).toBeLessThan(1);
    expect(Math.abs(cross(b, d, middle))).toBeLessThan(1);
    const [from, to] = [placeOf(0.1, 0.7), placeOf(0.9, 0.2)];
    expect(Math.abs(cross(from, to, placeOf(0.5, 0.45)))).toBeLessThan(1);
  });
});

it('gives the size that the nearer sides have', () => {
  expect(sizeOf(SHAPES['a sheet seen from below'])).toEqual({
    width: 1300,
    height: Math.hypot(400, 1500),
  });
});

it('turns to the right, and comes back after four turns', () => {
  const [a, b, c, d] = SHAPES['a parallelogram'];
  expect(turned([a, b, c, d], 1)).toEqual([d, a, b, c]);
  expect(turned([a, b, c, d], 2)).toEqual([c, d, a, b]);
  expect(turned(turned([a, b, c, d], 3), 1)).toEqual([a, b, c, d]);
  expect(turned([a, b, c, d], 7)).toEqual(turned([a, b, c, d], 3));
});

describe('moving a corner', () => {
  it('stays inside the photo', () => {
    expect(moveCorner(WHOLE, 0, { x: -0.2, y: 0.1 })[0]).toEqual({ x: 0, y: 0.1 });
    expect(moveCorner(WHOLE, 2, { x: 0.9, y: 4 })[2]).toEqual({ x: 0.9, y: 1 });
  });

  it('never folds the page', () => {
    expect(moveCorner(WHOLE, 0, { x: 0.8, y: 0.8 })).toBe(WHOLE);
    expect(moveCorner(WHOLE, 0, { x: 1, y: 0 })).toBe(WHOLE);
  });
});

it('knows a page from what cannot be one', () => {
  expect(isUsable(WHOLE)).toBe(true);
  expect(areaOf(WHOLE)).toBe(1);
  // The same corners the other way round would show the page from behind.
  const [a, b, c, d] = WHOLE;
  expect(isUsable([a, d, c, b])).toBe(false);
  expect(isUsable(mapQuad(WHOLE, ({ x }) => ({ x, y: 0.5 })))).toBe(false);
});
