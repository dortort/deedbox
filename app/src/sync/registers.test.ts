import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../core/json.ts';
import type { Json } from '../core/json.ts';
import type { Register } from '../vault/formats.ts';
import { covers, live, merge, purge, registerAt, registers } from './registers.ts';

/** Small alphabets, so that the documents collide in keys, times, authors and kinds of node. */
function generator(seed: number) {
  let state = seed;
  const below = (n: number) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return Math.floor((state / 0x80000000) * n);
  };
  const pick = <T>(...options: [T, ...T[]]): T => options[below(options.length)] ?? options[0];

  const scalar = () => pick<Json>(null, true, 0, 1, 9, 10, '', 'a', 'b', '10');
  const value = (): Json =>
    pick<() => Json>(
      scalar,
      () => [scalar(), scalar()],
      () => ({ x: scalar(), t: scalar() }),
    )();
  const register = (): Json => {
    const base = { t: pick('2027-01-01', '2027-01-02'), by: pick('ann', 'bob', 'pipeline') };
    return pick<() => Json>(
      () => ({ v: value(), ...base }),
      () => ({ v: 'same', ...base }),
      () => ({ v: 'same', ...base, src: pick('file-1', 'file-2') }),
      () => ({ v: 'same', ...base, sensitive: true }),
      () => ({ v: null, ...base, del: true }),
      () => ({ v: null, ...base, e: { k: 'k', n: pick('1', '2'), c: 'c' } }),
    )();
  };
  const node = (depth: number): Json =>
    pick<() => Json>(register, register, value, () =>
      depth > 0 ? object(depth - 1) : register(),
    )();
  const object = (depth: number): { [key: string]: Json } => {
    const entries = Array.from(
      { length: below(5) },
      () => [pick('a', 'b', 'c', 'schema', '__proto__'), node(depth)] as const,
    );
    return Object.fromEntries(entries);
  };
  return {
    document: () =>
      pick<() => Json | undefined>(
        () => undefined,
        () => node(2),
        ...Array.from({ length: 8 }, () => () => ({
          ...object(3),
          schema: pick<Json>(1, 2, 9, 10, '10', null, [1]),
        })),
      )(),
  };
}

const reg = (v: Json, t: string, by: string, extra = {}) => ({ v, t, by, ...extra });

describe('merge', () => {
  it(
    'is commutative, associative and idempotent over random documents',
    { timeout: 30_000 },
    () => {
      const { document } = generator(20_270_101);
      let changed = 0;
      for (let i = 0; i < 20_000; i++) {
        const [a, b, c] = [document(), document(), document()];
        const same = (x: Json | undefined, y: Json | undefined, law: string) => {
          if (canonicalJson(x) !== canonicalJson(y)) {
            throw new Error(`not ${law}: ${JSON.stringify([a, b, c])}`);
          }
        };
        same(merge(a, b), merge(b, a), 'commutative');
        same(merge(merge(a, b), c), merge(a, merge(b, c)), 'associative');
        same(merge(a, a), a, 'idempotent');
        same(merge(merge(a, b), b), merge(a, b), 'idempotent');
        if (!covers(a, b) && !covers(b, a)) changed++;
      }
      expect(changed).toBeGreaterThan(5000);
    },
  );

  it.each<[string, Json | undefined, Json | undefined, Json | undefined]>([
    ['the later time wins', reg('b', '1', 'bob'), reg('a', '2', 'ann'), reg('a', '2', 'ann')],
    ['then the greater author', reg('b', '1', 'ann'), reg('a', '1', 'bob'), reg('a', '1', 'bob')],
    [
      'the author also counts before an unknown key',
      reg('b', '1', 'ann', { a: 9 }),
      reg('a', '1', 'bob', { a: 1 }),
      reg('a', '1', 'bob', { a: 1 }),
    ],
    ['then the greater text', reg('a', '1', 'x'), reg('b', '1', 'x'), reg('b', '1', 'x')],
    [
      'src alone decides when all else is equal',
      reg('a', '1', 'x', { src: 'f' }),
      reg('a', '1', 'x', { src: 'g' }),
      reg('a', '1', 'x', { src: 'g' }),
    ],
    [
      'a register beats an object',
      { a: { b: 1 } },
      { a: reg(1, '1', 'x') },
      { a: reg(1, '1', 'x') },
    ],
    ['an object beats a list', { a: [1] }, { a: {} }, { a: {} }],
    ['anything beats nothing', { a: null }, {}, { a: null }],
    ['unknown keys survive', { a: 1 }, { future: { x: [1] } }, { a: 1, future: { x: [1] } }],
    ['schema takes the maximum', { schema: 9 }, { schema: 10 }, { schema: 10 }],
    ['only at the root', { a: { schema: 9 } }, { a: { schema: 10 } }, { a: { schema: 9 } }],
    ['nothing and nothing', undefined, undefined, undefined],
  ])('%s', (_name, a, b, expected) => {
    expect(merge(a, b)).toEqual(expected);
    expect(merge(b, a)).toEqual(expected);
  });

  it('never looks inside a value', () => {
    const older = reg({ t: '9', by: 'z', a: 1 }, '1', 'x');
    const newer = reg({ b: 2 }, '2', 'x');
    expect(merge({ a: older }, { a: newer })).toEqual({ a: newer });
  });

  it('keeps a key named __proto__ as data', () => {
    const a = JSON.parse('{"__proto__":{"v":1,"t":"1","by":"x"}}') as Json;
    expect(JSON.stringify(merge(a, {}))).toBe(JSON.stringify(a));
  });
});

const at = (t: string, v: Json = 1, del = false): Register =>
  del ? { v: null, t, by: 'ann', del } : { v, t, by: 'ann' };

it('live leaves out deleted entries', () => {
  expect(live({ a: at('1'), b: at('1', null, true) })).toEqual({ a: at('1') });
});

it('purge drops map entries deleted over 90 days ago, and nothing else', () => {
  const now = Date.parse('2027-06-01T00:00:00.000Z');
  const old = '2027-01-01T00:00:00.000Z';
  const recent = '2027-05-01T00:00:00.000Z';
  const doc = {
    notes: at(old, null, true),
    fields: { gone: at(old, null, true), fresh: at(recent, null, true), kept: at(old) },
    list: [at(old, null, true)],
  } as unknown as Json;
  const mine = { fields: { gone: at(old, null, true) } } as unknown as Json;
  expect(purge(doc, now, mine)).toEqual(doc);
  expect(purge(doc, now)).toEqual({
    notes: at(old, null, true),
    fields: { fresh: at(recent, null, true), kept: at(old) },
    list: [at(old, null, true)],
  });
});

it('finds registers by path and lists them all', () => {
  const doc = { title: at('1'), fields: { a: at('2', { b: 1 }) }, id: 'x' } as unknown as Json;
  expect(registerAt(doc, ['fields', 'a'])).toEqual(at('2', { b: 1 }));
  expect(registerAt(doc, ['fields', 'a', 'v'])).toBeUndefined();
  expect(registerAt(doc, ['fields', 'toString'])).toBeUndefined();
  expect(registerAt(doc, ['fields'])).toBeUndefined();
  expect([...registers(doc)].map(([path]) => path.join('.'))).toEqual(['title', 'fields.a']);
});
