import { beforeAll, describe, expect, it } from 'vitest';
import { b64url } from '../core/crypto.ts';
import type { Json } from '../core/json.ts';
import type { FieldLock } from './fieldLock.ts';
import { newCode } from './fieldLockCode.ts';
import { createFieldLock, lengthOf, newLocks, openKeys, withPassphrase } from './fieldLockKeys.ts';
import { locksOf } from './fieldLockState.ts';
import type { LocksConfig } from './formats.ts';

const NOW = '2027-01-01T00:00:00.000Z';
const passphrase = 'heron under the café roof';
const wrong = { name: 'LocksError', problem: 'wrong' };
/** By Web Crypto, whose check covers the value, the place and the key. */
const refused = { name: 'OperationError' };
const damaged = { name: 'LocksError', problem: 'damaged' };

let code: string;
let config: LocksConfig;
let lock: FieldLock;
beforeAll(async () => {
  code = await newCode();
  config = await newLocks({ passphrase, code }, null, NOW);
  lock = createFieldLock('home', await openKeys(config, { passphrase }));
});

describe('a sealed value', () => {
  it.each<Json>(['533380006', '', { amount: 1200, currency: 'EUR' }, ['a', 'b'], true, 'ключ 🔑 '])(
    'opens again where it was sealed: %j',
    async (value) => {
      expect(await lock.open('p1', 'code', await lock.seal('p1', 'code', value))).toEqual(value);
    },
  );

  it('is refused anywhere else', async () => {
    const sealed = await lock.seal('p1', 'code', '4711');
    await expect(lock.open('p2', 'code', sealed)).rejects.toMatchObject(refused);
    await expect(lock.open('p1', 'other', sealed)).rejects.toMatchObject(refused);
    // The parts of the place cannot be shifted into each other.
    await expect(lock.open('p1\0code', '', sealed)).rejects.toMatchObject(refused);
    const elsewhere = createFieldLock('away', await openKeys(config, { passphrase }));
    await expect(elsewhere.open('p1', 'code', sealed)).rejects.toMatchObject(refused);
    const changed = b64url.decode(sealed.c);
    changed[0] = (changed[0] ?? 0) ^ 1;
    await expect(
      lock.open('p1', 'code', { ...sealed, c: b64url.encode(changed) }),
    ).rejects.toMatchObject(refused);
    await expect(lock.open('p1', 'code', { ...sealed, k: 'none' })).rejects.toMatchObject(wrong);
  });

  it('does not tell how long it is, and never looks the same twice', async () => {
    const sizeOf = async (value: string) =>
      b64url.decode((await lock.seal('p1', 'code', value)).c).length;
    expect(await sizeOf('1')).toBe(64 + 16);
    expect(await sizeOf('x'.repeat(62))).toBe(64 + 16);
    expect(await sizeOf('x'.repeat(63))).toBe(128 + 16);
    const [a, b] = [await lock.seal('p1', 'code', '1'), await lock.seal('p1', 'code', '1')];
    expect(a.n).not.toBe(b.n);
    expect(a.c).not.toBe(b.c);
  });
});

describe('the key', () => {
  it('opens with the passphrase and with the code of the sheet, and with nothing else', async () => {
    const sealed = await lock.seal('p1', 'code', '4711');
    const recovered = createFieldLock('home', await openKeys(config, { code }));
    expect(await recovered.open('p1', 'code', sealed)).toBe('4711');
    const other = `${passphrase}!`;
    await expect(openKeys(config, { passphrase: other })).rejects.toMatchObject(wrong);
    await expect(openKeys(config, { code: await newCode() })).rejects.toMatchObject(wrong);
    await expect(openKeys(config, { code: 'AAAA' })).rejects.toMatchObject({ problem: 'length' });
    const { keys, kid } = await openKeys(config, { passphrase });
    expect(keys.get(kid)?.extractable).toBe(false);
  });

  it('takes the same passphrase from any keyboard', async () => {
    const decomposed = passphrase.normalize('NFD');
    expect(decomposed).not.toBe(passphrase);
    expect(await openKeys(config, { passphrase: decomposed })).toMatchObject({ kid: config.kid });
    expect(lengthOf(decomposed)).toBe(lengthOf(passphrase));
    expect(lengthOf('🔑'.repeat(3))).toBe(3);
  });

  it('is not wrapped for a short passphrase', async () => {
    const short = 'x'.repeat(14);
    await expect(newLocks({ passphrase: short, code }, null, NOW)).rejects.toBeInstanceOf(
      RangeError,
    );
    await expect(withPassphrase(config, { code }, short)).rejects.toBeInstanceOf(RangeError);
  });

  it('stays the same behind another passphrase, and so does the sheet', async () => {
    const next = 'a whole new passphrase';
    const changed = await withPassphrase(config, { passphrase }, next);
    const sealed = await lock.seal('p1', 'code', '4711');
    for (const secret of [{ passphrase: next }, { code }]) {
      const opened = createFieldLock('home', await openKeys(changed, secret));
      expect(await opened.open('p1', 'code', sealed)).toBe('4711');
    }
    await expect(openKeys(changed, { passphrase })).rejects.toMatchObject(wrong);
    await expect(withPassphrase(config, { passphrase: next }, next)).rejects.toMatchObject(wrong);
    // Who has forgotten it needs only the sheet.
    await expect(withPassphrase(config, { code }, next)).resolves.toMatchObject({
      kid: config.kid,
    });
  });

  it('keeps every key before it', async () => {
    const values = [await lock.seal('p1', 'code', 'first')];
    let current = config;
    for (const [i, value] of ['second', 'third'].entries()) {
      const old = await openKeys(current, { code }, { extractable: true });
      const later = `2028-01-0${i + 1}T00:00:00.000Z`;
      const next = await newLocks({ passphrase, code }, old, later, current.previous);
      const opened = createFieldLock('home', await openKeys(next, { passphrase }));
      values.push(await opened.seal('p1', 'code', value));
      current = next;
    }
    const last = createFieldLock('home', await openKeys(current, { passphrase }));
    expect(await Promise.all(values.map((sealed) => last.open('p1', 'code', sealed)))).toEqual([
      'first',
      'second',
      'third',
    ]);
    expect(current.previous?.[config.kid]?.retiredAt).toBe('2028-01-01T00:00:00.000Z');
    // Whoever only knows the first key reads nothing newer.
    await expect(lock.open('p1', 'code', values[2] as never)).rejects.toMatchObject(wrong);
  });

  it('opens although an older one was changed', async () => {
    const old = await openKeys(config, { passphrase }, { extractable: true });
    const next = await newLocks({ passphrase, code }, old, NOW);
    const broken = { ...next, previous: { [config.kid]: { iv: 'AAAA', wrapped: 'AAAA' } } };
    expect([...(await openKeys(broken as never, { code })).keys.keys()]).toEqual([next.kid]);
  });
});

describe('what is stored', () => {
  it('counts only while it is there', () => {
    const at = { t: NOW, by: 'ann' };
    expect(locksOf(null)).toBeNull();
    expect(locksOf({})).toBeNull();
    expect(locksOf({ locks: { v: null, del: true, ...at } })).toBeNull();
    expect(locksOf({ locks: { v: config, ...at } })).toBe(config);
  });

  it.each([
    ['no passphrase', { pass: undefined }],
    ['too few rounds', { pass: { iter: 1000, salt: '', iv: '', wrapped: '' } }],
    ['rounds without end', { pass: { iter: 1e12, salt: '', iv: '', wrapped: '' } }],
    ['no recovery', { recovery: {} }],
    ['another version', { v: 2 }],
  ])('is refused when it is not what Deedbox writes: %s', async (_, change) => {
    const forged = { ...config, ...change } as LocksConfig;
    await expect(openKeys(forged, { passphrase })).rejects.toMatchObject(damaged);
  });
});
