import { areaOf, isUsable, mapQuad, turned } from './geometry.ts';
import type { Point, Quad } from './geometry.ts';
import type { Pixels } from './pixels.ts';

/** The longer side of the picture to look for a page in. Finer detail only adds text and grain. */
export const DETECT_SIDE = 400;

/** Steps of brightness, per point, that make an edge. Paper on a light table has few. */
const LEAST_STEP = 5;
/** So far to both sides of an edge the brightness must differ, or it is only a line of print. */
const BESIDE = 6;
/** By how much. */
const LEAST_CHANGE = 10;
/** Directions of a full circle, one for each degree. */
const DIRECTIONS = 360;
/** An edge votes for lines that differ this many degrees from its own direction. */
const SPREAD = 10;
/** So many lines are tried as sides. */
const MOST_LINES = 40;
/** How far, in degrees, a photo from the side can bend a right angle or parallel sides. */
const BEND = 35;
/** A smaller share of the photo is a card or a window in a page, not a page. */
const LEAST_AREA = 0.1;
/** How far outside the photo a corner may lie, as a share of it. */
const OUTSIDE = 0.03;
/** The share of a side, and of all four, that must lie on an edge. */
const LEAST_SIDE = 0.45;
const LEAST_ALL = 0.7;

/** Its edges are brighter towards (cos, sin), and lie at `offset` in that direction. */
interface Line {
  /** Of that direction, in degrees. */
  angle: number;
  cos: number;
  sin: number;
  offset: number;
}

interface Edges {
  width: number;
  height: number;
  /** For each point the direction in which it gets brighter, in degrees, or -1 where it does not. */
  angles: Int16Array;
  /** Where it does. */
  places: number[];
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const COS = Float64Array.from({ length: DIRECTIONS }, (_, n) => Math.cos(radians(n)));
const SIN = Float64Array.from({ length: DIRECTIONS }, (_, n) => Math.sin(radians(n)));

/** From 0 to 180. */
function between(a: number, b: number): number {
  const apart = Math.abs(a - b) % DIRECTIONS;
  return apart > 180 ? DIRECTIONS - apart : apart;
}

function greyOf({ data, width, height }: Pixels): Float32Array {
  return Float32Array.from({ length: width * height }, (_, i) => {
    const p = i * 4;
    return 0.299 * data[p]! + 0.587 * data[p + 1]! + 0.114 * data[p + 2]!;
  });
}

/** Evens out grain and small print. The two points at each border stay as they are. */
function blur(from: Float32Array, width: number, height: number): Float32Array {
  const pass = (source: Float32Array, step: number) => {
    const out = source.slice();
    for (let y = 2; y < height - 2; y += 1) {
      for (let i = y * width + 2; i < (y + 1) * width - 2; i += 1) {
        out[i] =
          (source[i - 2 * step]! +
            4 * source[i - step]! +
            6 * source[i]! +
            4 * source[i + step]! +
            source[i + 2 * step]!) /
          16;
      }
    }
    return out;
  };
  return pass(pass(from, 1), width);
}

function edgesOf(picture: Pixels): Edges {
  const { width, height } = picture;
  const grey = blur(greyOf(picture), width, height);
  const steps = new Float32Array(width * height);
  const angles = new Int16Array(width * height).fill(-1);
  const places: number[] = [];
  const across = new Float32Array(width * height);
  const down = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y += 1) {
    for (let i = y * width + 1; i < (y + 1) * width - 1; i += 1) {
      const [a, b, c] = [grey[i - width - 1]!, grey[i - width]!, grey[i - width + 1]!];
      const [d, f] = [grey[i - 1]!, grey[i + 1]!];
      const [g, h, j] = [grey[i + width - 1]!, grey[i + width]!, grey[i + width + 1]!];
      across[i] = (c + 2 * f + j - a - 2 * d - g) / 8;
      down[i] = (g + 2 * h + j - a - 2 * b - c) / 8;
      steps[i] = Math.hypot(across[i]!, down[i]!);
    }
  }
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const step = steps[i]!;
      if (step < LEAST_STEP) continue;
      // Only the top of a slope is an edge, or a soft one would count as many.
      const [dx, dy] = [across[i]! / step, down[i]! / step];
      const next = Math.round(dy) * width + Math.round(dx);
      if (steps[i + next]! > step || steps[i - next]! >= step) continue;
      const [ax, ay] = [Math.round(BESIDE * dx), Math.round(BESIDE * dy)];
      const level = (sign: 1 | -1) => {
        const u = Math.min(width - 1, Math.max(0, x + sign * ax));
        const v = Math.min(height - 1, Math.max(0, y + sign * ay));
        return grey[v * width + u]!;
      };
      if (level(1) - level(-1) < LEAST_CHANGE) continue;
      const degrees = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
      angles[i] = (degrees + DIRECTIONS) % DIRECTIONS;
      places.push(i);
    }
  }
  return { width, height, angles, places };
}

/** The straight line through the middle of some edges, finer than the points of the picture. */
function fitted(places: readonly number[], width: number, about: Line): Line {
  let [mx, my] = [0, 0];
  for (const i of places) {
    mx += (i % width) / places.length;
    my += Math.floor(i / width) / places.length;
  }
  let [xx, xy, yy] = [0, 0, 0];
  for (const i of places) {
    const [x, y] = [(i % width) - mx, Math.floor(i / width) - my];
    xx += x * x;
    xy += x * y;
    yy += y * y;
  }
  const runs = Math.atan2(2 * xy, xx - yy) / 2;
  let [cos, sin] = [-Math.sin(runs), Math.cos(runs)];
  if (cos * about.cos + sin * about.sin < 0) [cos, sin] = [-cos, -sin];
  const angle = (Math.atan2(sin, cos) * 180) / Math.PI;
  return { angle, cos, sin, offset: mx * cos + my * sin };
}

/** The straight lines that most edges lie on. */
function linesOf({ width, height, angles, places }: Edges): Line[] {
  const reach = Math.ceil(Math.hypot(width, height)) + 1;
  const offsets = 2 * reach + 1;
  const votes = new Uint16Array(DIRECTIONS * offsets);
  for (const i of places) {
    const [x, y, angle] = [i % width, Math.floor(i / width), angles[i]!];
    for (let n = angle - SPREAD; n <= angle + SPREAD; n += 1) {
      const direction = (n + DIRECTIONS) % DIRECTIONS;
      const offset = Math.round(x * COS[direction]! + y * SIN[direction]!) + reach;
      // Between two of the directions a long line runs over three offsets.
      for (let o = offset - 1; o <= offset + 1; o += 1) votes[direction * offsets + o]! += 1;
    }
  }

  const least = Math.min(width, height) / 5;
  const peaks = [...votes.keys()].filter((i) => votes[i]! >= least);
  peaks.sort((a, b) => votes[b]! - votes[a]!);

  const lines: Line[] = [];
  const tried: Line[] = [];
  const isNew = (line: Line, among: readonly Line[]) =>
    among.every(
      (other) => between(other.angle, line.angle) > 5 || Math.abs(other.offset - line.offset) > 4,
    );
  for (const i of peaks) {
    if (lines.length === MOST_LINES) break;
    const angle = Math.floor(i / offsets);
    const rough = { angle, cos: COS[angle]!, sin: SIN[angle]!, offset: (i % offsets) - reach };
    if (!isNew(rough, tried)) continue;
    tried.push(rough);
    const own = places.filter((place) => {
      const away = (place % width) * rough.cos + Math.floor(place / width) * rough.sin;
      return Math.abs(away - rough.offset) <= 3 && between(angles[place]!, angle) <= 2 * SPREAD;
    });
    const line = fitted(own, width, rough);
    if (isNew(line, lines)) lines.push(line);
  }
  return lines;
}

function crossing(a: Line, b: Line): Point {
  const det = a.cos * b.sin - b.cos * a.sin;
  return {
    x: (a.offset * b.sin - b.offset * a.sin) / det,
    y: (a.cos * b.offset - b.cos * a.offset) / det,
  };
}

/** The edge beside a place on a side that runs in the same direction, or -1. */
function edgeNear({ width, height, angles }: Edges, p: Point, line: Line): number {
  for (const away of [0, 1, -1, 2, -2]) {
    const x = Math.round(p.x + away * line.cos);
    const y = Math.round(p.y + away * line.sin);
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const i = y * width + x;
    if (angles[i]! >= 0 && between(angles[i]!, line.angle) <= 2 * SPREAD) return i;
  }
  return -1;
}

const along = (a: Point, b: Point, share: number): Point => ({
  x: a.x + (b.x - a.x) * share,
  y: a.y + (b.y - a.y) * share,
});

const SAMPLES = 48;

/** The edges that a side lies on, out of `SAMPLES`. */
function edgesAlong(edges: Edges, a: Point, b: Point, line: Line): number[] {
  const found: number[] = [];
  for (let n = 0; n < SAMPLES; n += 1) {
    const edge = edgeNear(edges, along(a, b, (n + 0.5) / SAMPLES), line);
    if (edge >= 0) found.push(edge);
  }
  return found;
}

type Four<T> = readonly [T, T, T, T];

/** Each corner lies between a side and the one before it. */
const cornersOf = ([a, b, c, d]: Four<Line>): Quad => [
  crossing(d, a),
  crossing(a, b),
  crossing(b, c),
  crossing(c, d),
];

/** Starts with the corner nearest to the top left of the photo. */
function fromTopLeft(quad: Quad): Quad {
  const sums = quad.map(({ x, y }) => x + y);
  return turned(quad, 4 - sums.indexOf(Math.min(...sums)));
}

const isNear = ({ x, y }: Point) => Math.min(x, y) >= -OUTSIDE && Math.max(x, y) <= 1 + OUTSIDE;

/**
 * Finds the sheet of paper in a small picture. Its corners are shares of the picture. Its sides are
 * lines that all get brighter to the inside, or all to the outside, which the pattern of a table
 * hardly ever does. Null when nothing is clearly a sheet.
 */
export function findPage(picture: Pixels): Quad | null {
  const { width, height } = picture;
  const edges = edgesOf(picture);
  const lines = linesOf(edges);
  const shares = (quad: Quad) =>
    mapQuad(quad, ({ x, y }) => ({ x: (x + 0.5) / width, y: (y + 0.5) / height }));
  let best: { score: number; found: Four<number[]>; sides: Four<Line> } | null = null;
  for (const [i, a] of lines.entries()) {
    const others = lines.slice(i + 1);
    const towards = (turn: number) =>
      others.filter(({ angle }) => between(angle, a.angle + turn) <= BEND);
    const [bs, cs, ds] = [towards(90), towards(180), towards(270)];
    for (const b of bs) {
      for (const c of cs) {
        for (const d of ds) {
          const sides = [a, b, c, d] as const;
          const corners = cornersOf(sides);
          const quad = shares(corners);
          if (!quad.every(isNear) || !isUsable(quad)) continue;
          const area = areaOf(quad);
          if (area < LEAST_AREA) continue;
          // The rest can only make it worse.
          if (best && area <= best.score) continue;
          const side = (n: 0 | 1 | 2 | 3) =>
            edgesAlong(edges, corners[n], corners[((n + 1) % 4) as 0 | 1 | 2 | 3], sides[n]);
          const found = [side(0), side(1), side(2), side(3)] as const;
          const parts = found.map(({ length }) => length / SAMPLES);
          const all = parts.reduce((sum, part) => sum + part, 0) / 4;
          if (Math.min(...parts) < LEAST_SIDE || all < LEAST_ALL) continue;
          // Sides that run on beyond the paper must lose more than the area they win.
          const score = area * all ** 5;
          if (!best || score > best.score) best = { score, found, sides };
        }
      }
    }
  }
  if (!best) return null;
  const { found, sides } = best;
  const side = (n: 0 | 1 | 2 | 3) => fitted(found[n], width, sides[n]);
  const exact = shares(cornersOf([side(0), side(1), side(2), side(3)]));
  const within = mapQuad(exact, ({ x, y }) => ({
    x: Math.min(1, Math.max(0, x)),
    y: Math.min(1, Math.max(0, y)),
  }));
  return fromTopLeft(within);
}
