import { hkdfKey, unwrapKey, wrapKey } from '../core/crypto.ts';
import type { Bytes, WrappedKey } from '../core/crypto.ts';
import { signedOut } from '../google/http.ts';
import type { Db } from './db.ts';

/** A new one with each sign-in on a clean device, and gone with the sign-out in any tab. */
export type KeyRecord = OpenRecord | LockedRecord;

interface OpenRecord {
  id: string;
  key: CryptoKey;
  /** `key` cannot leave the browser, so App lock takes this copy of it. `by` cannot leave either. */
  copy: { by: CryptoKey; of: WrappedKey };
}

interface LockedRecord {
  id: string;
  /** Only the passkey opens it. */
  locked: WrappedKey;
}

export interface LockRecord {
  /** The ID of the passkey. */
  credential: string;
  /** What the passkey makes its secret from. */
  salt: string;
  /** `screen` where the browser gets no secret from a passkey. The cache key is then not locked. */
  kind: 'key' | 'screen';
  /** Locks after so many minutes without a touch. */
  minutes: number;
  /** Locks also soon after the app has gone out of sight. */
  away: boolean;
}

export type LockChoices = Pick<LockRecord, 'minutes' | 'away'>;

/** `secret` is what the passkey gave. A lock of kind `screen` has none. */
export interface CacheLock {
  get(): Promise<LockRecord | null>;
  /** Whether this tab can read the cache of the person who is signed in on this device now. */
  isOpen(): Promise<boolean>;
  turnOn(record: Omit<LockRecord, 'kind'>, secret: Bytes | null): Promise<LockRecord>;
  /** Rejects when the secret is not the right one. */
  open(secret: Bytes): Promise<void>;
  change(choices: LockChoices): Promise<LockRecord | null>;
  turnOff(secret: Bytes | null): Promise<void>;
}

export interface CacheKeys {
  /** Of the sign-in with this ID. Null when that one is over or this tab is locked. */
  of(id: string | null): Promise<CryptoKey | null>;
  read(record: KeyRecord): CryptoKey | null;
  lock: CacheLock;
}

const AES = { name: 'AES-GCM', length: 256 } as const;

function lockingKey(secret: Bytes): Promise<CryptoKey> {
  return hkdfKey(secret, 'deedbox/cache/v1');
}

/** `key` must be extractable, and nothing may keep it. */
async function openRecord(id: string, key: CryptoKey): Promise<OpenRecord> {
  const by = await crypto.subtle.generateKey(AES, false, ['wrapKey', 'unwrapKey']);
  const of = await wrapKey(by, key);
  return { id, key: await unwrapKey(by, of), copy: { by, of } };
}

export async function newKey(): Promise<OpenRecord> {
  const key = await crypto.subtle.generateKey(AES, true, ['encrypt', 'decrypt']);
  return openRecord(crypto.randomUUID(), key);
}

export function createKeys(db: Db): CacheKeys {
  /** While App lock is on, a key is nowhere but here. */
  let held: { id: string; key: CryptoKey } | null = null;

  const present = async () => (await db.get('session', 'key')) as KeyRecord | undefined;
  const lockRecord = async () => (await db.get('session', 'lock')) as LockRecord | undefined;

  function read(record: KeyRecord): CryptoKey | null {
    if ('key' in record) held = { id: record.id, key: record.key };
    return held?.id === record.id ? held.key : null;
  }

  /** Changes both records together, unless the sign-in or the lock has changed since `from`. */
  async function replace(from: KeyRecord, to: KeyRecord, lock: LockRecord | null): Promise<void> {
    const tx = db.transaction('session', 'readwrite');
    const now = (await tx.store.get('key')) as KeyRecord | undefined;
    if (now?.id !== from.id || 'key' in now !== 'key' in from) throw signedOut();
    void tx.store.put(to, 'key');
    if (lock) void tx.store.put(lock, 'lock');
    else void tx.store.delete('lock');
    await tx.done;
  }

  return {
    async of(id) {
      // Read each time, because another tab may have signed out.
      const record = await present();
      return record?.id === id ? read(record) : null;
    },
    read,

    lock: {
      get: async () => (await lockRecord()) ?? null,

      async isOpen() {
        const record = await present();
        return record !== undefined && read(record) !== null;
      },

      async turnOn(choices, secret) {
        const record = await present();
        if (!record || !('key' in record)) throw signedOut();
        const lock: LockRecord = { ...choices, kind: secret ? 'key' : 'screen' };
        let next: KeyRecord = record;
        if (secret) {
          const { by, of } = record.copy;
          const key = await unwrapKey(by, of, { extractable: true });
          next = { id: record.id, locked: await wrapKey(await lockingKey(secret), key) };
          read(record);
        }
        await replace(record, next, lock);
        return lock;
      },

      async open(secret) {
        const record = await present();
        if (!record || 'key' in record) return;
        held = { id: record.id, key: await unwrapKey(await lockingKey(secret), record.locked) };
      },

      async change(choices) {
        const tx = db.transaction('session', 'readwrite');
        const lock = (await tx.store.get('lock')) as LockRecord | undefined;
        const next = lock && { ...lock, ...choices };
        if (next) void tx.store.put(next, 'lock');
        await tx.done;
        return next ?? null;
      },

      async turnOff(secret) {
        const record = await present();
        if (!record) throw signedOut();
        let next = record;
        if (!('key' in record)) {
          if (!secret) throw new Error('the passkey gave no secret');
          const wrapping = await lockingKey(secret);
          const key = await unwrapKey(wrapping, record.locked, { extractable: true });
          next = await openRecord(record.id, key);
        }
        await replace(record, next, null);
      },
    },
  };
}
