import { DETECT_SIDE, findPage } from './detect.ts';
import { mapQuad, sizeOf, turned } from './geometry.ts';
import type { Quad } from './geometry.ts';
import { applyLook, straighten } from './pixels.ts';
import type { Look, Pixels } from './pixels.ts';
import { NotAPhoto } from './problem.ts';

/** Beyond this, some phones draw nothing at all. */
const CANVAS_PIXELS = 16_000_000;
/** Each is tried when the one before it takes too much room. Then the page gets smaller. */
const QUALITIES = [0.85, 0.7, 0.55];
const SMALLER = 0.75;

export interface PageOptions {
  quad: Quad;
  /** Quarter turns to the right. */
  turns: number;
  look: Look;
  /** The most points and bytes that the page may have. */
  pixels: number;
  bytes: number;
}

export interface PagePicture {
  jpeg: Blob;
  width: number;
  height: number;
}

/** What the worker is asked. */
export interface ScanRequest {
  photo: Blob;
  /** Without it the corners are looked for. */
  page?: PageOptions;
}

export type ScanAnswer =
  { quad: Quad | null } | { page: PagePicture } | { failed: string; isPhoto: boolean };

async function open(photo: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(photo);
  } catch (error) {
    throw new NotAPhoto('not a photo', { cause: error });
  }
}

function contextOf(width: number, height: number): OffscreenCanvasRenderingContext2D {
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('no canvas');
  return context;
}

function drawnAt(photo: ImageBitmap, scale: number): Pixels {
  const [width, height] = [photo.width, photo.height].map((n) =>
    Math.max(1, Math.round(n * scale)),
  );
  const context = contextOf(width!, height!);
  context.imageSmoothingQuality = 'high';
  context.drawImage(photo, 0, 0, width!, height!);
  return context.getImageData(0, 0, width!, height!);
}

/** The corners of the sheet in a photo, or null when it is not clear where they are. */
export async function findInPhoto(photo: Blob): Promise<Quad | null> {
  const bitmap = await open(photo);
  try {
    return findPage(drawnAt(bitmap, DETECT_SIDE / Math.max(bitmap.width, bitmap.height)));
  } finally {
    bitmap.close();
  }
}

/** Straightens the page between the corners, and packs it. */
export async function makePage(photo: Blob, o: PageOptions): Promise<PagePicture> {
  const bitmap = await open(photo);
  const pointsOf = (scale: number) =>
    mapQuad(turned(o.quad, o.turns), ({ x, y }) => ({
      x: x * bitmap.width * scale,
      y: y * bitmap.height * scale,
    }));
  const full = sizeOf(pointsOf(1));
  const scale = Math.min(
    1,
    Math.sqrt(o.pixels / (full.width * full.height)),
    Math.sqrt(CANVAS_PIXELS / (bitmap.width * bitmap.height)),
  );
  // Drawn smaller first, because the straightening looks only at the nearest points.
  const pixels = drawnAt(bitmap, scale);
  const points = pointsOf(scale);
  bitmap.close();
  const { width, height } = sizeOf(points);
  const page = straighten(
    pixels,
    points,
    Math.max(1, Math.round(width)),
    Math.max(1, Math.round(height)),
  );
  return pack(applyLook(page, o.look), o.bytes);
}

async function pack(page: Pixels, bytes: number): Promise<PagePicture> {
  const { canvas } = contextOf(page.width, page.height);
  const context = canvas.getContext('2d');
  context?.putImageData(new ImageData(page.data, page.width, page.height), 0, 0);
  let sheet = canvas;
  for (;;) {
    const { width, height } = sheet;
    for (const quality of QUALITIES) {
      const jpeg = await sheet.convertToBlob({ type: 'image/jpeg', quality });
      if (jpeg.size <= bytes || Math.min(width, height) < 100) return { jpeg, width, height };
    }
    const smaller = contextOf(Math.round(width * SMALLER), Math.round(height * SMALLER));
    smaller.imageSmoothingQuality = 'high';
    smaller.drawImage(sheet, 0, 0, smaller.canvas.width, smaller.canvas.height);
    sheet = smaller.canvas;
  }
}
