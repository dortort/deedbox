import {
  b64url,
  deriveKey,
  hkdfKey,
  open,
  randomBytes,
  seal,
  unwrapKey,
  wrapKey,
} from '../core/crypto.ts';
import type { Bytes } from '../core/crypto.ts';
import { canonicalJson } from '../core/json.ts';
import type { Json } from '../core/json.ts';
import { readCode } from './fieldLockCode.ts';
import type { FieldLock } from './fieldLock.ts';
import type { LocksConfig, VaultDoc } from './formats.ts';

export const MIN_PASSPHRASE = 15;
const ITERATIONS = 600_000;
/** Whoever can edit the household can write the count, and a huge one would hang the browser. */
const MAX_ITERATIONS = 5_000_000;
const RECOVERY = 'deedbox/recovery/v1';
const BLOCK = 64;

/** One of the two ways to the key. */
export type Secret = { passphrase: string } | { code: string };

/** The key of now with all that came before it, by their IDs. */
export interface FieldKeys {
  kid: string;
  keys: ReadonlyMap<string, CryptoKey>;
}

export type LocksProblem =
  /** The passphrase or the code is another one, or what is stored was changed. */
  | 'wrong'
  /** What is stored is not what Deedbox writes. */
  | 'damaged'
  /** Somebody else has changed them at the same time, and theirs count. */
  | 'overtaken';

export class LocksError extends Error {
  override name = 'LocksError';
  problem: LocksProblem;

  constructor(problem: LocksProblem) {
    super(problem);
    this.problem = problem;
  }
}

/** As people count them, whatever the keyboard has made of an accent. */
export const lengthOf = (passphrase: string): number =>
  Array.from(passphrase.normalize('NFC')).length;

const areTexts = (...values: unknown[]) => values.every((value) => typeof value === 'string');

/** Null when the household never had locked fields. */
export function locksOf(vault: Pick<VaultDoc, 'locks'> | null): LocksConfig | null {
  const register = vault?.locks;
  if (!register?.v || register.del) return null;
  return register.v;
}

function checked(config: LocksConfig): LocksConfig {
  const { kid, pass, recovery, v } = config;
  const isWhole =
    v === 1 &&
    areTexts(kid, pass?.salt, pass?.iv, pass?.wrapped) &&
    areTexts(recovery?.salt, recovery?.iv, recovery?.wrapped) &&
    pass.iter >= ITERATIONS &&
    pass.iter <= MAX_ITERATIONS;
  if (!isWhole) throw new LocksError('damaged');
  return config;
}

async function wrappingKey({ pass, recovery }: LocksConfig, secret: Secret): Promise<CryptoKey> {
  if ('passphrase' in secret) {
    return deriveKey(secret.passphrase, b64url.decode(pass.salt), pass.iter);
  }
  return hkdfKey(await readCode(secret.code), RECOVERY, b64url.decode(recovery.salt));
}

/** Only for wrapping them again may the keys leave Web Crypto. */
export async function openKeys(
  config: LocksConfig,
  secret: Secret,
  o: { extractable?: boolean } = {},
): Promise<FieldKeys> {
  const { kid, pass, previous = {}, recovery } = checked(config);
  const wrapping = await wrappingKey(config, secret);
  let key: CryptoKey;
  try {
    key = await unwrapKey(wrapping, 'passphrase' in secret ? pass : recovery, o);
  } catch {
    throw new LocksError('wrong');
  }
  const keys = new Map([[kid, key]]);
  for (const [id, wrapped] of Object.entries(previous)) {
    // Without this one its values stay locked, and all the others can still be read.
    const older = await unwrapKey(key, wrapped, o).catch(() => null);
    if (older && id !== kid) keys.set(id, older);
  }
  return { kid, keys };
}

async function wrapForPassphrase(key: CryptoKey, passphrase: string): Promise<LocksConfig['pass']> {
  if (lengthOf(passphrase) < MIN_PASSPHRASE) throw new RangeError('the passphrase is too short');
  const salt = randomBytes(16);
  const wrapped = await wrapKey(await deriveKey(passphrase, salt, ITERATIONS), key);
  return { iter: ITERATIONS, salt: b64url.encode(salt), ...wrapped };
}

/** A new key. The ones before it are wrapped under it, so what they have sealed can still be read. */
export async function newLocks(
  { code, passphrase }: { passphrase: string; code: string },
  retired: FieldKeys | null,
  now: string,
  before: LocksConfig['previous'] = {},
): Promise<LocksConfig> {
  const how = { name: 'AES-GCM', length: 256 };
  const uses: KeyUsage[] = ['encrypt', 'decrypt', 'wrapKey', 'unwrapKey'];
  const key = await crypto.subtle.generateKey(how, true, uses);
  const salt = randomBytes(16);
  const recovery = await wrapKey(await hkdfKey(await readCode(code), RECOVERY, salt), key);
  const previous: NonNullable<LocksConfig['previous']> = {};
  for (const [id, older] of retired?.keys ?? []) {
    previous[id] = { ...(await wrapKey(key, older)), retiredAt: before[id]?.retiredAt ?? now };
  }
  return {
    v: 1,
    kid: b64url.encode(randomBytes(9)),
    pass: await wrapForPassphrase(key, passphrase),
    recovery: { salt: b64url.encode(salt), ...recovery },
    ...(retired && { previous }),
  };
}

/** The same key behind another passphrase. The recovery sheet stays as it is. */
export async function withPassphrase(
  config: LocksConfig,
  secret: Secret,
  passphrase: string,
): Promise<LocksConfig> {
  const { keys, kid } = await openKeys(config, secret, { extractable: true });
  return { ...config, pass: await wrapForPassphrase(keys.get(kid) as CryptoKey, passphrase) };
}

/** Binds a value to its place, so that nobody can pass it off as that of another field. */
const placeOf = (vaultId: string, scopeId: string, key: string): Bytes =>
  new TextEncoder().encode(['deedbox/field/v1', vaultId, scopeId, key].join('\0'));

/** Spaces at the end mean nothing in JSON, and they hide how long the value is. */
function padded(value: Json): Bytes {
  const text = new TextEncoder().encode(canonicalJson(value));
  const bytes = new Uint8Array(Math.ceil(text.length / BLOCK) * BLOCK).fill(0x20);
  bytes.set(text);
  return bytes;
}

export function createFieldLock(vaultId: string, { keys, kid }: FieldKeys): FieldLock {
  const keyOf = (id: string): CryptoKey => {
    const key = keys.get(id);
    if (!key) throw new LocksError('wrong');
    return key;
  };
  return {
    kid,
    async seal(scopeId, key, value) {
      const { c, iv } = await seal(keyOf(kid), padded(value), placeOf(vaultId, scopeId, key));
      return { k: kid, n: b64url.encode(iv), c: b64url.encode(c) };
    },
    async open(scopeId, key, { c, k, n }) {
      const sealed = { iv: b64url.decode(n), c: b64url.decode(c) };
      const bytes = await open(keyOf(k), sealed, placeOf(vaultId, scopeId, key));
      return JSON.parse(new TextDecoder().decode(bytes)) as Json;
    },
  };
}
