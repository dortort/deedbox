import { computed } from '@preact/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testFieldLock } from '../../test/fieldLock.ts';
import { LockedFields } from '../core/errors.ts';
import { settle } from '../core/testing.ts';
import { fieldLock, openSealed, readAccountNumber, readField, sealValue } from './fieldLock.ts';
import type { Register } from './formats.ts';
import type { Page } from './model.ts';

afterEach(() => {
  fieldLock.value = null;
});

const reg = (v: string | null, extra: Partial<Register> = {}) => ({ v, t: '', by: '', ...extra });
const page = (fields: object, accountNumbers = {}) =>
  ({ id: 'p1', doc: { fields, accountNumbers } }) as unknown as Page;

describe('readField', () => {
  it('reads plain values', () => {
    const plain = page(
      { a: reg('x'), b: reg(null, { del: true }), c: reg(null) },
      { n: reg('12') },
    );
    expect(readField(plain, 'a')).toEqual({ state: 'value', v: 'x' });
    for (const key of ['b', 'c', 'none']) expect(readField(plain, key)).toEqual({ state: 'empty' });
    expect(readAccountNumber(plain, 'n')).toEqual({ state: 'value', v: '12' });
    expect(readAccountNumber(plain, 'none')).toEqual({ state: 'empty' });
  });

  it('opens sealed values once there is a key, and locks them again without it', async () => {
    const lock = testFieldLock();
    fieldLock.value = lock;
    const sealed = page(
      { a: reg(null, { e: await sealValue('p1', 'a', 'secret') }) },
      { n: reg(null, { e: await sealValue('p1', 'account/n/number', '12') }) },
    );
    const open = vi.spyOn(lock, 'open');
    const shown = computed(() => [readField(sealed, 'a'), readAccountNumber(sealed, 'n')]);
    expect(shown.value).toEqual([{ state: 'locked' }, { state: 'locked' }]);
    await settle(2);
    expect(shown.value).toEqual([
      { state: 'value', v: 'secret' },
      { state: 'value', v: '12' },
    ]);
    expect(open).toHaveBeenCalledTimes(2);
    fieldLock.value = null;
    expect(readField(sealed, 'a')).toEqual({ state: 'locked' });
    // Another unlock starts with an empty memory.
    fieldLock.value = testFieldLock();
    expect(readField(sealed, 'a')).toEqual({ state: 'locked' });
  });

  it('a value of another page or key stays locked, and is tried once', async () => {
    const lock = testFieldLock();
    fieldLock.value = lock;
    const moved = page({ a: reg(null, { e: await sealValue('p2', 'a', 'secret') }) });
    const open = vi.spyOn(lock, 'open');
    for (let i = 0; i < 3; i++) {
      expect(readField(moved, 'a')).toEqual({ state: 'locked' });
      await settle(2);
    }
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('openSealed', () => {
  it('waits until everything can be read', async () => {
    fieldLock.value = testFieldLock();
    const sealed = page(
      { a: reg(null, { e: await sealValue('p1', 'a', 'secret') }), b: reg('open') },
      { n: reg(null, { e: await sealValue('p1', 'account/n/number', '12') }) },
    );
    expect(await openSealed(sealed)).toBe(true);
    expect(readField(sealed, 'a')).toEqual({ state: 'value', v: 'secret' });
    expect(readAccountNumber(sealed, 'n')).toEqual({ state: 'value', v: '12' });
  });

  it('tells when something stays locked', async () => {
    fieldLock.value = testFieldLock();
    const e = await sealValue('p2', 'a', 'secret');
    expect(await openSealed(page({ a: reg(null, { e }) }))).toBe(false);
    expect(await openSealed(page({ a: reg(null, { e, del: true }), b: reg('open') }))).toBe(true);
    fieldLock.value = null;
    expect(await openSealed(page({ a: reg(null, { e }) }))).toBe(false);
  });
});

it('nothing is sealed without a key', async () => {
  await expect(sealValue('p1', 'a', 'x')).rejects.toBeInstanceOf(LockedFields);
});
