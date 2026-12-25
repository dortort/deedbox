import type { Bytes } from '../core/crypto.ts';
import { safeFileName } from '../core/fileName.ts';
import type { GmailPart } from '../google/gmail.ts';

const HEADER = '%PDF-';
/** Where readers of PDF still look for its beginning. */
const HEADER_WITHIN = 1024;
const MAX_NAME = 150;

const isNamedPdf = (name = '') => /\.pdf$/i.test(name.trim());

/** Everything in a mail that claims to be a PDF, also inside of a mail that is attached to it. */
export function pdfParts(part: GmailPart | undefined): (GmailPart & { partId: string })[] {
  if (!part) return [];
  const { partId, mimeType, filename, parts = [] } = part;
  const isClaimed = isNamedPdf(filename) || mimeType?.toLowerCase() === 'application/pdf';
  const own = isClaimed && partId !== undefined && parts.length === 0 ? [{ ...part, partId }] : [];
  return [...own, ...parts.flatMap(pdfParts)];
}

/** The type of an attachment is only what the sender says it is. */
export function isPdf(bytes: Bytes): boolean {
  return new TextDecoder('latin1').decode(bytes.subarray(0, HEADER_WITHIN)).includes(HEADER);
}

const clean = (text = '') =>
  safeFileName(text.replace(/\p{Bidi_Control}/gu, ''), '').replace(/\.pdf$/i, '');

/** A name to show, without the signs that turn letters around and so hide an ending. */
export function nameOf(filename: string | undefined, subject: string, unnamed: string): string {
  const name = [clean(filename), clean(subject), unnamed].find((text) => text.trim() !== '') ?? '';
  return `${Array.from(name).slice(0, MAX_NAME).join('').trim()}.pdf`;
}
