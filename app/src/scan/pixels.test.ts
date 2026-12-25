import { describe, expect, it } from 'vitest';
import { mapQuad, turned, WHOLE } from './geometry.ts';
import type { Quad } from './geometry.ts';
import { applyLook, straighten } from './pixels.ts';
import type { Pixels } from './pixels.ts';
import { drawn, letterOf, photoOf } from './testing.ts';

const level = ({ data, width }: Pixels, x: number, y: number) => data[(y * width + x) * 4] ?? NaN;
const quad = (...at: [number, number][]) => at.map(([x, y]) => ({ x, y })) as unknown as Quad;

describe('straightening a page', () => {
  const size = { width: 210, height: 280 };
  const real = quad([0.2, 0.16], [0.82, 0.1], [0.88, 0.82], [0.1, 0.9]);
  const points = mapQuad(real, ({ x, y }) => ({ x: x * size.width, y: y * size.height }));

  it('puts each mark within one point of its place', () => {
    const [width, height] = [147, 208];
    const marks = [0.15, 0.4, 0.62, 0.9].flatMap((y) => [0.12, 0.5, 0.86].map((x) => ({ x, y })));
    const sheet = (x: number, y: number) =>
      marks.some((mark) => ((x - mark.x) * width) ** 2 + ((y - mark.y) * height) ** 2 < 25)
        ? 0
        : 255;
    const page = straighten(
      photoOf({ ...size, table: () => 0, quad: real, sheet }),
      points,
      width,
      height,
    );
    for (const mark of marks) {
      let [sum, mx, my] = [0, 0, 0];
      const [cx, cy] = [Math.round(mark.x * width), Math.round(mark.y * height)];
      for (let y = cy - 9; y <= cy + 9; y += 1) {
        for (let x = cx - 9; x <= cx + 9; x += 1) {
          const ink = 255 - level(page, x, y);
          sum += ink;
          mx += ink * (x + 0.5);
          my += ink * (y + 0.5);
        }
      }
      expect(Math.hypot(mx / sum - mark.x * width, my / sum - mark.y * height)).toBeLessThan(1);
    }
  });

  it('blends the points between which a place lies', () => {
    const ramp = drawn(4, 4, (x) => x * 60);
    const wide = straighten(
      ramp,
      mapQuad(WHOLE, ({ x, y }) => ({ x: x * 4, y: y * 4 })),
      8,
      8,
    );
    expect([...Array(8).keys()].map((x) => level(wide, x, 3))).toEqual([
      0, 15, 45, 75, 105, 135, 165, 180,
    ]);
  });

  it('turns the page with its corners', () => {
    const photo = drawn(10, 10, (x, y) => (x < 5 && y < 5 ? 200 : 20));
    const whole = mapQuad(WHOLE, ({ x, y }) => ({ x: x * 10, y: y * 10 }));
    const page = straighten(photo, turned(whole, 1), 10, 10);
    expect(level(page, 8, 1)).toBe(200);
    expect(level(page, 1, 1)).toBe(20);
  });

  it('fills the page from corners on the border of the photo', () => {
    const page = straighten(
      drawn(20, 20, () => 90),
      mapQuad(WHOLE, ({ x, y }) => ({ x: x * 20, y: y * 20 })),
      31,
      17,
    );
    expect(new Set(page.data)).toEqual(new Set([90, 255]));
  });
});

describe('the look of a page', () => {
  const letter = letterOf(1, 0.2);
  /** Paper under yellow light that falls off to one side, with print on it. */
  const shaded = () => {
    const page = drawn(300, 424, (x, y) => (120 + x / 3) * letter(x / 300, y / 424));
    for (let i = 2; i < page.data.length; i += 4) page.data[i] = (page.data[i] ?? 0) * 0.75;
    return page;
  };
  const colour = ({ data, width }: Pixels, x: number, y: number) =>
    data.slice((y * width + x) * 4, (y * width + x) * 4 + 3);
  const corners = [
    [6, 6],
    [293, 6],
    [6, 417],
    [293, 417],
  ] as const;

  it('stays as photographed', () => {
    expect(applyLook(shaded(), 'photo')).toEqual(shaded());
  });

  it.each(['clean', 'mono'] as const)('makes the paper white everywhere: %s', (look) => {
    const page = applyLook(shaded(), look);
    for (const [x, y] of corners) {
      for (const c of colour(page, x, y)) expect(c).toBeGreaterThan(245);
    }
    // The heading.
    expect(Math.max(...colour(page, 80, 36))).toBeLessThan(50);
  });

  it('leaves only grey in black and white', () => {
    const { data } = applyLook(shaded(), 'mono');
    const isGrey = data.every((n, i) => i % 4 > 1 || i % 4 === 3 || n === data[i + 1]);
    expect(isGrey).toBe(true);
  });

  it('keeps a dark picture on the page dark', () => {
    const page = drawn(300, 400, (x, y) => (x > 60 && x < 240 && y > 60 && y < 260 ? 60 : 220));
    expect(level(applyLook(page, 'clean'), 150, 160)).toBeLessThan(150);
  });
});
