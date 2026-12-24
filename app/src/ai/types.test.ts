import { describe, expect, it } from 'vitest';
import { AiError, checkShape } from './types.ts';
import type { JsonSchema } from './types.ts';

const schema: JsonSchema = {
  type: 'object',
  properties: {
    title: { type: ['string', 'null'] },
    kind: { type: 'string', enum: ['policy', 'bill'] },
    pages: { type: 'array', items: { type: 'integer' } },
  },
  required: ['title', 'kind', 'pages'],
  additionalProperties: false,
};
const valid = { title: null, kind: 'bill', pages: [1, 2] };

describe('checkShape', () => {
  it('accepts a value that fits', () => {
    expect(checkShape(schema, valid)).toBe(true);
    expect(checkShape(schema, { ...valid, title: 'Car policy', pages: [] })).toBe(true);
  });

  it.each([
    ['a missing property', { title: null, kind: 'bill' }],
    ['an undeclared property', { ...valid, extra: 1 }],
    ['an inherited name as an undeclared property', { ...valid, constructor: 'x' }],
    ['a value outside the enum', { ...valid, kind: 'letter' }],
    ['a wrong type', { ...valid, title: 4 }],
    ['a wrong item', { ...valid, pages: [1, 'two'] }],
    ['an object for an array', { ...valid, pages: { 0: 1 } }],
    ['an array for an object', [valid]],
    ['null', null],
    ['undefined', undefined],
  ])('refuses %s', (_, value) => {
    expect(checkShape(schema, value)).toBe(false);
  });

  it('does not take an inherited name for a required property', () => {
    const inherits: JsonSchema = {
      type: 'object',
      properties: { toString: { type: 'string' as const } },
      required: ['toString'],
    };
    expect(checkShape(inherits, {})).toBe(false);
  });

  it('allows undeclared properties only when the schema is open', () => {
    expect(checkShape({ type: 'object' }, { any: 1 })).toBe(true);
  });

  it('separates the scalar types', () => {
    expect(checkShape({ type: 'number' }, 1.5)).toBe(true);
    expect(checkShape({ type: 'number' }, Number.NaN)).toBe(false);
    expect(checkShape({ type: 'integer' }, 1.5)).toBe(false);
    expect(checkShape({ type: 'boolean' }, false)).toBe(true);
    expect(checkShape({ type: 'null' }, null)).toBe(true);
    expect(checkShape({ type: 'array' }, ['anything', 1])).toBe(true);
  });
});

it('AiError carries its kind', () => {
  expect(new AiError('rate')).toMatchObject({ name: 'AiError', kind: 'rate', message: 'rate' });
});
