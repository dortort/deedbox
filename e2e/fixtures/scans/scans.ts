import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scannedPdf } from '@deedbox/app/src/preview/testing.ts';

const file = (name: string) => new Uint8Array(readFileSync(join(import.meta.dirname, name)));

/** The photo of a schedule for a car insurance: a grey JPEG, a little askew. */
export const letter = file('letter.jpg');

/** `count` sheets of that letter, as a scanner saves them. */
export const scannedLetter = (count = 1) =>
  scannedPdf(Array.from({ length: count }, () => ({ jpeg: letter, width: 1240, height: 1754 })));

/** A PDF that opens only with a password. */
export const lockedPdf = file('locked.pdf');
