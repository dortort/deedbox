import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { randomBytes } from '../core/crypto.ts';
import type { Bytes } from '../core/crypto.ts';
import type { DriveItem } from '../google/drive.ts';
import { openCache } from '../store/cache.ts';
import { openDb } from '../store/db.ts';
import { openAppLock } from './appLock.ts';
import type { AppLock, AppLockDeps } from './appLock.ts';

const ANN = { memberId: 'ann', email: 'ann@example.com', name: 'Ann Stone', photoUrl: null };
const PASSKEY = { credential: 'cGFzc2tleQ', salt: 'c2FsdA' };
const MINUTE = 60_000;
const item = { id: 'a', name: 'Passport of Ann' } as DriveItem;

let count = 0;
let name = '';
let secret: Bytes;
const stops: (() => void)[] = [];

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  name = `lock-${(count += 1)}`;
  secret = randomBytes(32);
  const cache = await openCache(name);
  await cache.session.start({ account: ANN, vaultId: 'v' });
  await cache.apply('v', { put: [{ item }], remove: [] });
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.useRealTimers();
});

/** Lets the database and the messages between tabs catch up. */
async function settle(): Promise<void> {
  for (let i = 0; i < 40; i++) await new Promise((resolve) => setImmediate(resolve));
}

async function pass(ms: number): Promise<void> {
  // In steps, because what one tab says has to reach the others in time.
  for (let left = ms; left > 0; left -= 1000) {
    vi.advanceTimersByTime(Math.min(left, 1000));
    await settle();
  }
}

interface Tab {
  lock: AppLock;
  reload: ReturnType<typeof vi.fn>;
  touch: () => void;
  show: (visible: boolean) => void;
  busy: { value: boolean };
}

async function openTab(ask: AppLockDeps['passkeys']['ask'] = async () => secret): Promise<Tab> {
  const cache = await openCache(name);
  await cache.session.get();
  const field = { blur: vi.fn() };
  const document = Object.assign(new EventTarget(), { hidden: false, activeElement: field });
  const page = Object.assign(new EventTarget(), { document });
  const busy = { value: false };
  const reload = vi.fn();
  const passkeys = { available: async () => true, create: async () => PASSKEY, ask };
  const isBusy = () => busy.value;
  const deps = { cache, passkeys, reload, isBusy, page: page as unknown as Window };
  const lock = await openAppLock(deps);
  stops.push(lock.watch());
  return {
    lock,
    reload,
    busy,
    touch: () => page.dispatchEvent(new Event('keydown')),
    show(visible) {
      document.hidden = !visible;
      document.dispatchEvent(new Event('visibilitychange'));
    },
  };
}

/** Everything in the database, as text. */
async function dump(): Promise<string> {
  const db = await openDb(name);
  const seen: unknown[] = [];
  for (const store of db.objectStoreNames) seen.push(await db.getAll(store));
  db.close();
  return JSON.stringify(seen, (_, value: unknown) => {
    if (value instanceof ArrayBuffer) return new TextDecoder().decode(value);
    if (value instanceof CryptoKey) return 'a usable key';
    return value;
  });
}

it('leaves neither a usable key nor plain text in the database', async () => {
  const { lock, reload } = await openTab();
  expect(await dump()).toContain('a usable key');
  await lock.turnOn(PASSKEY, secret);
  lock.lock();
  await pass(1000);
  expect(reload).toHaveBeenCalledOnce();
  const text = await dump();
  for (const plain of ['a usable key', 'Passport', 'Ann', 'example.com']) {
    expect(text).not.toContain(plain);
  }
});

it('opens again only with the passkey', async () => {
  await (await openTab()).lock.turnOn(PASSKEY, secret);
  const answers: (Bytes | null | Error)[] = [new Error('cancelled'), null, randomBytes(32), secret];
  const { lock } = await openTab(async () => {
    const answer = answers.shift() ?? null;
    if (answer instanceof Error) throw answer;
    return answer;
  });
  for (let tries = 1; tries <= 3; tries++) {
    expect(lock.state.value).toBe('locked');
    await expect(lock.unlock()).rejects.toBeDefined();
  }
  await lock.unlock();
  expect(lock.state.value).toBe('open');
});

it('without a secret of the passkey it asks all the same', async () => {
  const one = await openTab(async () => null);
  await one.lock.turnOn(PASSKEY, null);
  const { lock } = await openTab(async () => null);
  expect(lock.record.value?.kind).toBe('screen');
  expect(lock.state.value).toBe('locked');
  await lock.unlock();
  expect(lock.state.value).toBe('open');
  await lock.turnOff();
  expect((await openTab()).lock.state.value).toBe('open');
});

it('turns off only for whoever has the passkey', async () => {
  const ask = vi.fn(async (): Promise<Bytes | null> => secret);
  const { lock } = await openTab(ask);
  await lock.turnOn(PASSKEY, secret);
  ask.mockRejectedValueOnce(new Error('cancelled'));
  await expect(lock.turnOff()).rejects.toThrow('cancelled');
  expect(lock.record.value).not.toBeNull();
  await lock.turnOff();
  expect(lock.record.value).toBeNull();
  expect((await openTab()).lock.state.value).toBe('open');
});

it('locks all tabs when none of them has been touched for the chosen time', async () => {
  const [one, two] = [await openTab(), await openTab()];
  await one.lock.turnOn(PASSKEY, secret);
  await settle();
  expect(two.lock.record.value?.minutes).toBe(5);
  await two.lock.change({ minutes: 1, away: false });
  await settle();
  await pass(40_000);
  two.touch();
  await pass(40_000);
  expect([one, two].map(({ lock }) => lock.state.value)).toEqual(['open', 'open']);
  await pass(MINUTE);
  expect(one.reload).toHaveBeenCalled();
  expect(two.reload).toHaveBeenCalled();
});

it('locks somebody out who comes back after a phone has slept, before they touch it', async () => {
  const { lock, show } = await openTab();
  await lock.turnOn(PASSKEY, secret);
  show(false);
  vi.setSystemTime(Date.now() + 6 * MINUTE);
  show(true);
  expect(lock.state.value).toBe('closing');
});

it('locks a minute after the last tab has gone out of sight, if asked to', async () => {
  const [one, two] = [await openTab(), await openTab()];
  await one.lock.turnOn(PASSKEY, secret);
  one.show(false);
  two.show(false);
  await pass(2 * MINUTE);
  expect(one.lock.state.value).toBe('open');
  one.show(true);
  two.show(true);
  await one.lock.change({ minutes: 60, away: true });
  await settle();

  one.show(false);
  await pass(3 * MINUTE);
  expect(one.lock.state.value).toBe('open');
  two.show(false);
  await pass(50_000);
  expect(two.lock.state.value).toBe('open');
  two.show(true);
  two.show(false);
  await pass(50_000);
  expect(two.lock.state.value).toBe('open');
  await pass(12_000);
  expect(one.reload).toHaveBeenCalled();
  expect(two.reload).toHaveBeenCalled();
});

it('hides everything at once, but waits for what a reload would lose', async () => {
  const { lock, reload, busy } = await openTab();
  await lock.turnOn(PASSKEY, secret);
  busy.value = true;
  lock.lock();
  expect(lock.state.value).toBe('closing');
  await pass(3000);
  expect(lock.state.value).toBe('held');
  expect(reload).not.toHaveBeenCalled();

  await lock.unlock();
  expect(lock.state.value).toBe('open');
  busy.value = false;
  await pass(3000);
  expect(reload).not.toHaveBeenCalled();

  busy.value = true;
  lock.lock();
  await pass(2000);
  busy.value = false;
  await pass(1000);
  expect(reload).toHaveBeenCalledOnce();
});

it('does not reload under a question for the passkey', async () => {
  let answer = (_: Bytes) => {};
  const asked = () => new Promise<Bytes>((resolve) => (answer = resolve));
  const { lock, reload, busy } = await openTab(asked);
  await lock.turnOn(PASSKEY, secret);
  busy.value = true;
  lock.lock();
  await pass(1000);
  const unlocking = lock.unlock();
  busy.value = false;
  await pass(2000);
  expect(reload).not.toHaveBeenCalled();
  answer(secret);
  await unlocking;
  expect(lock.state.value).toBe('open');
});

it('starting again empties the device and frees the other tabs', async () => {
  const open = await openTab();
  await open.lock.turnOn(PASSKEY, secret);
  await settle();
  const [lost, other] = [await openTab(), await openTab()];
  await lost.lock.forget();
  await settle();
  expect(lost.reload).toHaveBeenCalled();
  expect(other.reload).toHaveBeenCalled();
  expect(await dump()).toBe('[[],[],[],[],[],[],[]]');
  expect((await openTab()).lock.state.value).toBe('open');
});

it('a tab that cannot read the cache any more is loaded again', async () => {
  const cache = await openCache(name);
  const stranded = await openTab();
  // Signed out and in again elsewhere, and locked before this tab has read anything.
  await cache.wipe();
  await cache.session.start({ account: ANN, vaultId: 'v' });
  const other = await openTab();
  await other.lock.turnOn(PASSKEY, secret);
  await settle();
  expect(stranded.reload).toHaveBeenCalled();
  expect(other.reload).not.toHaveBeenCalled();
});

it('a sign-out ends the lock', async () => {
  const { lock, reload } = await openTab();
  await lock.turnOn(PASSKEY, secret);
  lock.reset();
  lock.lock();
  await pass(6 * MINUTE);
  expect(lock.state.value).toBe('open');
  expect(reload).not.toHaveBeenCalled();
});
