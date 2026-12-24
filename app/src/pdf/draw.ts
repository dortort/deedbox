import type { PdfRun } from './doc.ts';
import { isRightToLeft, wrapRuns } from './wrap.ts';

export interface DrawnLine {
  jpeg: Uint8Array;
  /** In points, as are all sizes here. */
  width: number;
  height: number;
  align: 'left' | 'right';
}

export type DrawText = (
  runs: readonly PdfRun[],
  o: { size: number; width: number; color: string },
) => Promise<DrawnLine[]>;

/** Pixels for each point, which is about 216 to the inch. */
const DENSITY = 3;
/** Scripts that the font lacks can reach higher and lower than Latin. */
const LINE_HEIGHT = 1.6;
const BASELINE = 1.15;

/** The browser shapes the letters and orders the words, and picks a font that has them. */
export const drawText: DrawText = async (runs, { size, width, color }) => {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('the browser cannot draw');
  const style = ({ bold, italic }: PdfRun) => {
    context.font = `${italic ? 'italic ' : ''}${bold ? 600 : 400} ${size}px Roboto, system-ui, sans-serif`;
  };
  const measure = (run: PdfRun, text: string) => {
    style(run);
    return context.measureText(text).width;
  };
  const isRtl = isRightToLeft(runs.map(({ text }) => text).join(''));
  const height = size * LINE_HEIGHT;
  const drawn: DrawnLine[] = [];
  for (const line of wrapRuns(runs, width, measure)) {
    const sizes = line.map((run) => measure(run, run.text));
    // A slanted letter leans out of the width that is measured.
    const lineWidth = Math.min(width, sizes.reduce((sum, own) => sum + own, 0) + size / 4);
    canvas.width = Math.ceil(lineWidth * DENSITY);
    canvas.height = Math.ceil(height * DENSITY);
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.scale(DENSITY, DENSITY);
    context.fillStyle = color;
    context.direction = isRtl ? 'rtl' : 'ltr';
    let at = isRtl ? lineWidth : 0;
    for (const [i, run] of line.entries()) {
      style(run);
      context.fillText(run.text, at, size * BASELINE);
      at += (isRtl ? -1 : 1) * (sizes[i] ?? 0);
    }
    drawn.push({
      jpeg: await jpegOf(canvas),
      width: lineWidth,
      height,
      align: isRtl ? 'right' : 'left',
    });
  }
  return drawn;
};

async function jpegOf(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.92),
  );
  if (!blob) throw new Error('the browser cannot make a picture');
  return new Uint8Array(await blob.arrayBuffer());
}
