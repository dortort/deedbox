import { expect, it } from 'vitest';
import type { Json } from '../core/json.ts';
import { CURRENT_SCHEMA, fence, migrations, upcast } from './migrate.ts';

const steps = {
  1: (doc: Json) => ({ ...(doc as object), schema: 2, two: true }),
  2: (doc: Json) => ({ ...(doc as object), schema: 3, three: true }),
};

it('takes a document through every step up to the wanted schema', () => {
  expect(upcast({ schema: 1, a: 1 }, 3, steps)).toEqual({
    schema: 3,
    a: 1,
    two: true,
    three: true,
  });
  expect(upcast({ schema: 2 }, 3, steps)).toEqual({ schema: 3, three: true });
  expect(() => upcast({ schema: 3 }, 4, steps)).toThrow('no migration from schema 3');
});

it('leaves current documents and those without a schema alone', () => {
  const doc = { schema: CURRENT_SCHEMA };
  expect(upcast(doc)).toBe(doc);
  expect(upcast([1])).toEqual([1]);
  expect(fence.value).toBe(false);
});

it('has a migration for every schema before the current one', () => {
  const needed = Array.from({ length: CURRENT_SCHEMA - 1 }, (_, i) => String(i + 1));
  expect(Object.keys(migrations)).toEqual(needed);
});

it('a newer document raises the fence and stays as it is', () => {
  const doc = { schema: CURRENT_SCHEMA + 1, future: 1 };
  expect(upcast(doc)).toBe(doc);
  expect(fence.value).toBe(true);
});
