import { useEffect, useState } from 'preact/hooks';
import type { ScanPage } from '../../scan/draft.ts';
import type { Look } from '../../scan/pixels.ts';
import { pictureOf } from '../../scan/scanner.ts';

/** Enough for a sharp picture of about 100 by 140 points. */
const PIXELS = 130_000;

/** The address of a small picture of the page as it will be. Null until there is one. */
export function usePicture({ photo, quad, turns }: ScanPage, look: Look): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const stopping = new AbortController();
    const { signal } = stopping;
    const page = { quad, turns, look, pixels: PIXELS, bytes: Infinity };
    pictureOf(photo, page, signal).then(
      ({ jpeg }) => !signal.aborted && setUrl(URL.createObjectURL(jpeg)),
      (error: unknown) => !signal.aborted && console.warn(error),
    );
    return () => stopping.abort();
  }, [photo, quad, turns, look]);
  // The old picture stays on show until there is a new one.
  useEffect(() => () => URL.revokeObjectURL(url ?? ''), [url]);
  return url;
}
