import { deriveKey, open, randomBytes } from './crypto.ts';
import type { Bytes } from './crypto.ts';

/** Web Crypto takes a file only as a whole, so it has to fit into the memory of a phone, twice. */
export const MAX_LOCKED_BYTES = 50 * 1024 ** 2;

const MAGIC = new TextEncoder().encode('DBX1');
const HEADER = 36;
const TAG = 16;
const LENGTH = 4;
const ITERATIONS = 600_000;
/** The header can be anybody's, and an unlimited count would hang the browser. */
const MAX_ITERATIONS = 5_000_000;
/** The name and type take little. More than this is not a file that Deedbox has made. */
const MAX_DETAILS = 1024 ** 2;

export type DbxProblem = 'not-dbx' | 'damaged' | 'too-large' | 'passphrase';

export class DbxError extends Error {
  override name = 'DbxError';
  problem: DbxProblem;

  constructor(problem: DbxProblem) {
    super(problem);
    this.problem = problem;
  }
}

export interface LockedFile {
  name: string;
  type: string;
  bytes: Bytes;
}

interface Details {
  name: string;
  type: string;
  size: number;
}

const bytesOf = async (blob: Blob): Promise<Bytes> => new Uint8Array(await blob.arrayBuffer());

function joined(...parts: Bytes[]): Bytes {
  const all = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

function uint32(value: number): Bytes {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value);
  return bytes;
}

const readUint32 = (bytes: Bytes, at: number): number =>
  new DataView(bytes.buffer, bytes.byteOffset).getUint32(at);

export async function sealDbx(
  { name, type, bytes }: LockedFile,
  passphrase: string,
): Promise<Bytes> {
  if (bytes.length > MAX_LOCKED_BYTES) throw new DbxError('too-large');
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const header = joined(MAGIC, salt, uint32(ITERATIONS), iv);
  const details: Details = { name, type, size: bytes.length };
  const json = new TextEncoder().encode(JSON.stringify(details));
  const key = await deriveKey(passphrase, salt, ITERATIONS);
  // Not `seal`, which would choose the IV too late: here the header that it protects contains it.
  const how = { name: 'AES-GCM', iv, additionalData: header };
  const plain = joined(uint32(json.length), json, bytes);
  return joined(header, new Uint8Array(await crypto.subtle.encrypt(how, key, plain)));
}

/** What can be told without the passphrase, before any time is spent on it. */
export async function checkDbx(file: Blob): Promise<{ header: Bytes; iterations: number }> {
  const header = await bytesOf(file.slice(0, HEADER));
  if (!MAGIC.every((byte, i) => header[i] === byte)) throw new DbxError('not-dbx');
  if (file.size < HEADER + TAG + LENGTH) throw new DbxError('damaged');
  if (file.size > HEADER + TAG + LENGTH + MAX_DETAILS + MAX_LOCKED_BYTES) {
    throw new DbxError('too-large');
  }
  const iterations = readUint32(header, 20);
  if (iterations < ITERATIONS || iterations > MAX_ITERATIONS) throw new DbxError('damaged');
  return { header, iterations };
}

/** A wrong passphrase and a changed file look the same, because one check covers both. */
export async function openDbx(file: Blob, passphrase: string): Promise<LockedFile> {
  const { header, iterations } = await checkDbx(file);
  const key = await deriveKey(passphrase, header.slice(4, 20), iterations);
  const sealed = { iv: header.slice(24, HEADER), c: await bytesOf(file.slice(HEADER)) };
  let plain: Bytes;
  try {
    plain = await open(key, sealed, header);
  } catch {
    throw new DbxError('passphrase');
  }
  const start = LENGTH + readUint32(plain, 0);
  const details = parse(plain.subarray(LENGTH, start));
  const bytes = plain.subarray(start);
  if (details?.size !== bytes.length) throw new DbxError('damaged');
  return { name: details.name, type: details.type, bytes };
}

function parse(json: Bytes): Details | null {
  try {
    const { name, type, size } = JSON.parse(new TextDecoder().decode(json)) as Details;
    return typeof name === 'string' && typeof type === 'string' ? { name, type, size } : null;
  } catch {
    return null;
  }
}

/** 32 signs, none of which can be taken for another one of them. */
export const SIGNS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const GROUPS = 5;
const GROUP = 4;

const grouped = (signs: string): string =>
  (signs.match(new RegExp(`.{${GROUP}}`, 'g')) ?? []).join('-');

/** 100 random bits, which nobody can guess even with the file at hand. */
export function newPassphrase(): string {
  return grouped(Array.from(randomBytes(GROUPS * GROUP), (byte) => SIGNS[byte % 32]).join(''));
}

/** The signs that somebody meant who has typed them from paper. */
export function signsIn(typed: string): string {
  return typed
    .toUpperCase()
    .replaceAll(/[\s\p{Pd}]/gu, '')
    .replaceAll('O', '0')
    .replaceAll(/[IL]/g, '1');
}

/** A passphrase as `newPassphrase` writes it, from what somebody has read or heard and typed. */
export function tidyPassphrase(typed: string): string {
  const signs = signsIn(typed);
  return signs.length === GROUPS * GROUP ? grouped(signs) : typed.trim();
}
