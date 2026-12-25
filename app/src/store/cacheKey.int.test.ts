import { expect, it, vi } from 'vitest';
import { randomBytes } from '../core/crypto.ts';
import type { DriveItem } from '../google/drive.ts';
import { openCache } from './cache.ts';
import type { Cache } from './cache.ts';
import type { KeyRecord } from './cacheKey.ts';
import { openDb } from './db.ts';

let count = 0;
const freshName = () => `keys-${(count += 1)}`;

const ANN = { memberId: 'ann', email: 'ann@example.com', name: 'Ann', photoUrl: null };
const choices = { credential: 'passkey', salt: 'c2FsdA', minutes: 5, away: false };
const SIGNED_OUT = { reason: 'signed-out' };
const WRONG_KEY = { name: 'OperationError' };
const item = { id: 'a', name: 'secret' } as DriveItem;

async function filled(name: string): Promise<Cache> {
  const cache = await openCache(name);
  await cache.session.start({ account: ANN, vaultId: 'v' });
  await cache.apply('v', { put: [{ item }], remove: [] });
  return cache;
}

async function stored(name: string) {
  const db = await openDb(name);
  const record = (await db.get('session', 'key')) as KeyRecord;
  db.close();
  return record;
}

it('keeps no key that opens anything while it is locked', async () => {
  const name = freshName();
  const secret = randomBytes(32);
  const cache = await filled(name);
  await cache.lock.turnOn(choices, secret);
  expect(Object.keys(await stored(name))).toEqual(['id', 'locked']);

  const locked = await openCache(name);
  expect(await locked.lock.get()).toEqual({ ...choices, kind: 'key' });
  expect(await locked.lock.isOpen()).toBe(false);
  expect(await locked.session.get()).toBeNull();
  expect(await locked.loadVault('v')).toEqual([]);
  await expect(locked.apply('v', { put: [{ item }], remove: [] })).rejects.toMatchObject(
    SIGNED_OUT,
  );
  await expect(locked.session.start({ account: ANN, vaultId: null })).rejects.toMatchObject(
    SIGNED_OUT,
  );

  await expect(locked.lock.open(randomBytes(32))).rejects.toMatchObject(WRONG_KEY);
  expect(await locked.lock.isOpen()).toBe(false);
  await locked.lock.open(secret);
  expect(await locked.session.get()).toEqual({ account: ANN, vaultId: 'v' });
  expect(await locked.loadVault('v')).toEqual([{ item }]);
});

it('lets the tabs that were open carry on when one of them turns the lock on', async () => {
  const name = freshName();
  const one = await filled(name);
  const two = await openCache(name);
  await two.session.get();
  await one.lock.turnOn(choices, randomBytes(32));
  for (const cache of [one, two, two.pin()]) {
    await cache.apply('v', { put: [{ item }], remove: [] });
    expect(await cache.loadVault('v')).toHaveLength(1);
  }
});

it('turns off only with the secret, and keeps what is stored', async () => {
  const name = freshName();
  const secret = randomBytes(32);
  const cache = await filled(name);
  await cache.lock.turnOn(choices, secret);
  await expect(cache.lock.turnOff(null)).rejects.toThrow('gave no secret');
  await expect(cache.lock.turnOff(randomBytes(32))).rejects.toMatchObject(WRONG_KEY);
  expect(await cache.lock.get()).not.toBeNull();
  await cache.lock.turnOff(secret);

  const next = await openCache(name);
  expect(await next.lock.get()).toBeNull();
  expect(await next.loadVault('v')).toEqual([{ item }]);
  expect(await stored(name)).toMatchObject({ key: { extractable: false } });
  await next.lock.turnOn(choices, secret);
  expect(await (await openCache(name)).loadVault('v')).toEqual([]);
});

it('without a secret it only asks, and the key stays where it was', async () => {
  const name = freshName();
  const cache = await filled(name);
  expect(await cache.lock.turnOn(choices, null)).toMatchObject({ kind: 'screen' });
  const next = await openCache(name);
  expect(await next.loadVault('v')).toHaveLength(1);
  await next.lock.turnOff(null);
  expect(await next.lock.get()).toBeNull();
});

it('remembers when to lock, and forgets it with the sign-out', async () => {
  const cache = await filled(freshName());
  expect(await cache.lock.change({ minutes: 1, away: true })).toBeNull();
  await cache.lock.turnOn(choices, null);
  expect(await cache.lock.change({ minutes: 1, away: true })).toMatchObject({ minutes: 1 });
  expect(await cache.lock.get()).toMatchObject({ credential: 'passkey', minutes: 1, away: true });
  await cache.wipe();
  expect(await cache.lock.get()).toBeNull();
  await expect(cache.lock.turnOn(choices, null)).rejects.toMatchObject(SIGNED_OUT);
});

/** Runs while App lock wraps the key, which is between reading the records and writing them. */
function meanwhile(run: () => Promise<unknown>): void {
  const wrapKey = crypto.subtle.wrapKey.bind(crypto.subtle);
  vi.spyOn(crypto.subtle, 'wrapKey').mockImplementationOnce(async (...given) => {
    await run();
    return wrapKey(...given);
  });
}

it('changes nothing when another tab signs out or locks while the key is wrapped', async () => {
  const name = freshName();
  const secret = randomBytes(32);
  const one = await filled(name);
  const two = await openCache(name);

  meanwhile(async () => {
    await two.wipe();
    await two.session.start({ account: { ...ANN, memberId: 'bob' }, vaultId: null });
  });
  await expect(one.lock.turnOn(choices, randomBytes(32))).rejects.toMatchObject(SIGNED_OUT);
  expect(await stored(name)).toHaveProperty('key');
  expect(await two.lock.get()).toBeNull();

  meanwhile(() => two.lock.turnOn(choices, secret));
  const other = { ...choices, credential: 'another' };
  await expect(one.lock.turnOn(other, randomBytes(32))).rejects.toMatchObject(SIGNED_OUT);
  expect(await one.lock.get()).toMatchObject({ credential: 'passkey' });

  // Two tabs turn it off at once, and the first one has made another record already.
  meanwhile(() => two.lock.turnOff(secret));
  await expect(one.lock.turnOff(secret)).rejects.toMatchObject(SIGNED_OUT);
  expect(await (await openCache(name)).session.get()).toMatchObject({
    account: { memberId: 'bob' },
  });
});
