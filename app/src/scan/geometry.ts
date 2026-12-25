export interface Point {
  x: number;
  y: number;
}

/** The corners of a page: top left, top right, bottom right, bottom left. */
export type Quad = readonly [Point, Point, Point, Point];

/** Corners as shares of the width and the height, so that they fit the photo at any size. */
export const WHOLE: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

/** Corners closer than this to a straight line leave nothing to read. */
const LEAST_TURN = 0.0025;

const at = (quad: Quad, i: number) => quad[(i % 4) as 0 | 1 | 2 | 3];

export const mapQuad = (quad: Quad, change: (p: Point) => Point): Quad => [
  change(quad[0]),
  change(quad[1]),
  change(quad[2]),
  change(quad[3]),
];

export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/** How far the way over three points turns, which is positive to the right. */
const turnOf = (a: Point, b: Point, c: Point) =>
  (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);

export function areaOf(quad: Quad): number {
  let twice = 0;
  for (let i = 0; i < 4; i += 1) {
    const [a, b] = [at(quad, i), at(quad, i + 1)];
    twice += a.x * b.y - b.x * a.y;
  }
  return twice / 2;
}

/** Whether corners given as shares can be made into a page. */
export function isUsable(quad: Quad): boolean {
  return [0, 1, 2, 3].every(
    (i) => turnOf(at(quad, i), at(quad, i + 1), at(quad, i + 2)) > LEAST_TURN,
  );
}

const inside = (n: number) => Math.min(1, Math.max(0, n));

/** Moves one corner within the photo. A place that would fold the page leaves it where it was. */
export function moveCorner(quad: Quad, corner: 0 | 1 | 2 | 3, to: Point): Quad {
  const moved: [Point, Point, Point, Point] = [...quad];
  moved[corner] = { x: inside(to.x), y: inside(to.y) };
  return isUsable(moved) ? moved : quad;
}

/** The corners in the order they have after `turns` quarter turns to the right. */
export const turned = ([a, b, c, d]: Quad, turns: number): Quad => {
  const orders: Quad[] = [
    [a, b, c, d],
    [d, a, b, c],
    [c, d, a, b],
    [b, c, d, a],
  ];
  return orders[((turns % 4) + 4) % 4] ?? orders[0]!;
};

/** The longer one of two opposite sides counts, because the other one is only farther away. */
export function sizeOf([a, b, c, d]: Quad): { width: number; height: number } {
  return {
    width: Math.max(distance(a, b), distance(d, c)),
    height: Math.max(distance(a, d), distance(b, c)),
  };
}

/**
 * Gives for each place in the unit square the place in the quadrilateral that a camera would have
 * seen it at.
 */
export function homography([p0, p1, p2, p3]: Quad): (x: number, y: number) => Point {
  const [dx1, dy1] = [p1.x - p2.x, p1.y - p2.y];
  const [dx2, dy2] = [p3.x - p2.x, p3.y - p2.y];
  const [sx, sy] = [p0.x - p1.x + p2.x - p3.x, p0.y - p1.y + p2.y - p3.y];
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  const [a, b] = [p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x];
  const [d, e] = [p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y];
  return (x, y) => {
    const w = g * x + h * y + 1;
    return { x: (a * x + b * y + p0.x) / w, y: (d * x + e * y + p0.y) / w };
  };
}
