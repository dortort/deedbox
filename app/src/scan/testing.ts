import { homography, mapQuad } from './geometry.ts';
import type { Quad } from './geometry.ts';
import { blank } from './pixels.ts';
import type { Pixels } from './pixels.ts';

export type Paint = (x: number, y: number) => number;

/** A grey picture from the brightness of each of its points. */
export function drawn(width: number, height: number, paint: Paint): Pixels {
  const picture = blank(width, height);
  for (let i = 0; i < width * height; i += 1) {
    const level = paint(i % width, Math.floor(i / width));
    picture.data.set([level, level, level, 255], i * 4);
  }
  return picture;
}

/** Print, as shares of the page: a heading, a frame around a table, and lines of words. */
export const letterOf =
  (paper: number, ink: number): Paint =>
  (x, y) => {
    const isHeading = y > 0.07 && y < 0.1 && x > 0.1 && x < 0.55;
    const isText = y > 0.15 && y < 0.55 && x > 0.1 && x < 0.9 && (y * 40) % 1 < 0.35;
    const isWord = isText && (x * 11 + Math.floor(y * 40) * 0.37) % 1 < 0.75;
    const isFrame =
      x > 0.1 &&
      x < 0.9 &&
      y > 0.6 &&
      y < 0.9 &&
      (x < 0.107 || x > 0.893 || y < 0.605 || y > 0.895);
    return isHeading || isWord || isFrame ? ink : paper;
  };

/** A photo of a sheet with its corners at `quad`, given as shares of the photo. */
export function photoOf(o: {
  width: number;
  height: number;
  table: Paint;
  quad: Quad;
  sheet: Paint;
}): Pixels {
  const { width, height, table, quad, sheet } = o;
  const photo = drawn(width, height, table);
  const placeOf = homography(mapQuad(quad, ({ x, y }) => ({ x: x * width, y: y * height })));
  const sums = new Float32Array(width * height);
  const counts = new Uint32Array(width * height);
  const steps = 3 * Math.max(width, height);
  for (let v = 0; v < steps; v += 1) {
    for (let u = 0; u < steps; u += 1) {
      const [x, y] = [(u + 0.5) / steps, (v + 0.5) / steps];
      const place = placeOf(x, y);
      if (place.x < 0 || place.y < 0 || place.x >= width || place.y >= height) continue;
      const i = Math.floor(place.y) * width + Math.floor(place.x);
      sums[i]! += sheet(x, y);
      counts[i]! += 1;
    }
  }
  for (const [i, count] of counts.entries()) {
    if (count > 0) photo.data.fill(sums[i]! / count, i * 4, i * 4 + 3);
  }
  return photo;
}

/** The same grain on every run, between -1 and 1. */
export function grain(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43_758.5453;
  return (n - Math.floor(n)) * 2 - 1;
}
