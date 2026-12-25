import type { Bytes } from '../core/crypto.ts';
import { randomBytes } from '../core/crypto.ts';
import { SIGNS, signsIn } from '../core/dbx.ts';

const SECRET_BYTES = 20;
const SECRET_SIGNS = 32;
const CHECK_SIGNS = 4;
const GROUP = 4;
/** Of a code as it is printed. The last one only tells whether the others were typed right. */
export const GROUPS = (SECRET_SIGNS + CHECK_SIGNS) / GROUP;

export type CodeProblem = 'length' | 'mistyped';

export class CodeError extends Error {
  override name = 'CodeError';
  problem: CodeProblem;

  constructor(problem: CodeProblem) {
    super(problem);
    this.problem = problem;
  }
}

/** Five bits for each sign. What is left over at the end is dropped. */
function toSigns(bytes: Bytes): string {
  let signs = '';
  let [bits, held] = [0, 0];
  for (const byte of bytes) {
    bits = (bits << 8) | byte;
    held += 8;
    while (held >= 5) {
      held -= 5;
      signs += SIGNS[(bits >> held) & 31];
    }
    bits &= (1 << held) - 1;
  }
  return signs;
}

function toBytes(signs: string): Bytes {
  const bytes: number[] = [];
  let [bits, held] = [0, 0];
  for (const sign of signs) {
    bits = (bits << 5) | SIGNS.indexOf(sign);
    held += 5;
    if (held >= 8) {
      held -= 8;
      bytes.push((bits >> held) & 255);
    }
    bits &= (1 << held) - 1;
  }
  return Uint8Array.from(bytes);
}

async function checkOf(secret: Bytes): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', secret));
  return toSigns(digest).slice(0, CHECK_SIGNS);
}

export const groupsOf = (code: string): string[] => code.split('-');

/** 160 random bits, as they are printed on the recovery sheet. */
export async function newCode(): Promise<string> {
  const secret = randomBytes(SECRET_BYTES);
  const signs = toSigns(secret) + (await checkOf(secret));
  return (signs.match(new RegExp(`.{${GROUP}}`, 'g')) ?? []).join('-');
}

/** What somebody has typed from the sheet, or read from its QR code. */
export async function readCode(typed: string): Promise<Bytes> {
  const signs = signsIn(typed);
  if (signs.length !== SECRET_SIGNS + CHECK_SIGNS) throw new CodeError('length');
  if (!new RegExp(`^[${SIGNS}]*$`).test(signs)) throw new CodeError('mistyped');
  const secret = toBytes(signs.slice(0, SECRET_SIGNS));
  if ((await checkOf(secret)) !== signs.slice(SECRET_SIGNS)) throw new CodeError('mistyped');
  return secret;
}

export const isGroup = (code: string, index: number, typed: string): boolean =>
  signsIn(typed) === groupsOf(code)[index];
