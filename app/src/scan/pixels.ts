import { homography } from './geometry.ts';
import type { Quad } from './geometry.ts';

/** Red, green, blue and opacity of each point, as a canvas has them. */
export interface Pixels {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

/** What to do with a page: leave it, take the shadows off the paper, or leave only black and white. */
export type Look = 'photo' | 'clean' | 'mono';

export const blank = (width: number, height: number): Pixels => ({
  data: new Uint8ClampedArray(width * height * 4),
  width,
  height,
});

/** Straightens the page between four corners, given in points of `from`. */
export function straighten(from: Pixels, quad: Quad, width: number, height: number): Pixels {
  const page = blank(width, height);
  const placeOf = homography(quad);
  const { data } = from;
  const row = from.width * 4;
  const [lastX, lastY] = [from.width - 1, from.height - 1];
  for (let y = 0, o = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, o += 4) {
      const place = placeOf((x + 0.5) / width, (y + 0.5) / height);
      const u = Math.min(lastX, Math.max(0, place.x - 0.5));
      const v = Math.min(lastY, Math.max(0, place.y - 0.5));
      const [left, top] = [Math.floor(u), Math.floor(v)];
      const [fx, fy] = [u - left, v - top];
      const p = top * row + left * 4;
      const right = left < lastX ? 4 : 0;
      const below = top < lastY ? row : 0;
      for (let c = 0; c < 3; c += 1) {
        const upper = data[p + c]! + (data[p + right + c]! - data[p + c]!) * fx;
        const lower =
          data[p + below + c]! + (data[p + below + right + c]! - data[p + below + c]!) * fx;
        page.data[o + c] = upper + (lower - upper) * fy;
      }
      page.data[o + 3] = 255;
    }
  }
  return page;
}

/** So many squares lie along the longer side when the light on the paper is measured. */
const SQUARES = 24;
/** The paper is what the brightest tenth of a square shows. */
const BRIGHT = 0.9;
/** A square darker than this share of the brightest one shows a picture, not a shadow. */
const DARKEST_PAPER = 0.55;

/** The brightness of the paper in a grid of squares, for one colour. */
function paperOf({ data, width, height }: Pixels, colour: number, across: number, down: number) {
  const paper = new Float32Array(across * down);
  const counts = new Uint32Array(256);
  for (let row = 0; row < down; row += 1) {
    for (let column = 0; column < across; column += 1) {
      counts.fill(0);
      const [x0, x1] = [column, column + 1].map((n) => Math.floor((n * width) / across));
      const [y0, y1] = [row, row + 1].map((n) => Math.floor((n * height) / down));
      let all = 0;
      for (let y = y0!; y < y1!; y += 2) {
        for (let x = x0!; x < x1!; x += 2, all += 1)
          counts[data[(y * width + x) * 4 + colour]!]! += 1;
      }
      let [level, above] = [255, counts[255]!];
      while (level > 1 && above < all * (1 - BRIGHT)) above += counts[(level -= 1)]!;
      paper[row * across + column] = level;
    }
  }
  const floor = Math.max(...paper) * DARKEST_PAPER;
  return smooth(
    paper.map((level) => Math.max(level, floor)),
    across,
    down,
  );
}

function smooth(grid: Float32Array, across: number, down: number): Float32Array {
  return grid.map((_, i) => {
    const [x, y] = [i % across, Math.floor(i / across)];
    let [sum, n] = [0, 0];
    for (let v = Math.max(0, y - 1); v <= Math.min(down - 1, y + 1); v += 1) {
      for (let u = Math.max(0, x - 1); u <= Math.min(across - 1, x + 1); u += 1, n += 1) {
        sum += grid[v * across + u]!;
      }
    }
    return sum / n;
  });
}

/** What each brightness becomes, from 0 for no light to 255 for that of the paper. */
const curve = (black: number, white: number) =>
  Uint8ClampedArray.from({ length: 256 }, (_, n) => ((n - black) / (white - black)) * 255);

const CURVES = { clean: curve(24, 236), mono: curve(110, 205) };

/** Takes shadows and the colour of the light off the paper. It changes `page`. */
export function applyLook(page: Pixels, look: Look): Pixels {
  if (look === 'photo') return page;
  const { data, width, height } = page;
  const longer = Math.max(width, height);
  const across = Math.max(1, Math.round((SQUARES * width) / longer));
  const down = Math.max(1, Math.round((SQUARES * height) / longer));
  const papers = [0, 1, 2].map((colour) => paperOf(page, colour, across, down));
  const out = CURVES[look];

  for (let y = 0, o = 0; y < height; y += 1) {
    const v = Math.min(down - 1, Math.max(0, ((y + 0.5) * down) / height - 0.5));
    const top = Math.floor(v) * across;
    const below = v < down - 1 ? across : 0;
    const fy = v - Math.floor(v);
    for (let x = 0; x < width; x += 1, o += 4) {
      const u = Math.min(across - 1, Math.max(0, ((x + 0.5) * across) / width - 0.5));
      const left = Math.floor(u);
      const right = u < across - 1 ? 1 : 0;
      const fx = u - left;
      const levels = [0, 0, 0];
      for (let c = 0; c < 3; c += 1) {
        const paper = papers[c]!;
        const p = top + left;
        const upper = paper[p]! + (paper[p + right]! - paper[p]!) * fx;
        const lower = paper[p + below]! + (paper[p + below + right]! - paper[p + below]!) * fx;
        levels[c] = Math.min(255, (data[o + c]! * 255) / (upper + (lower - upper) * fy));
      }
      const [r, g, b] = levels as [number, number, number];
      if (look === 'mono') {
        const grey = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        data[o] = data[o + 1] = data[o + 2] = out[grey]!;
      } else {
        data[o] = out[Math.round(r)]!;
        data[o + 1] = out[Math.round(g)]!;
        data[o + 2] = out[Math.round(b)]!;
      }
    }
  }
  return page;
}
