import { expect, it } from 'vitest';
import { similarity, vectorOf } from './vectors.ts';

const matrix = {
  dims: 2,
  scales: new Float32Array([0.5, 0.25, 1]),
  values: new Int8Array([2, 0, 0, 4, -3, 0]),
};
const vector = (...tokens: number[]) => vectorOf(matrix, tokens);

it('adds up the rows of the tokens and brings the sum to length 1', () => {
  expect([...vector(0)]).toEqual([1, 0]);
  expect([...vector(0, 1)].map((v) => v.toFixed(4))).toEqual(['0.7071', '0.7071']);
});

it('compares by direction', () => {
  expect(similarity(vector(0), vector(0, 0, 0))).toBeCloseTo(1);
  expect(similarity(vector(0), vector(1))).toBe(0);
  expect(similarity(vector(0), vector(2))).toBe(-1);
  expect(similarity(vector(0), vector(0, 1))).toBeCloseTo(Math.SQRT1_2);
});

it('makes nothing of a text without known tokens', () => {
  expect([...vector()]).toEqual([0, 0]);
  expect([...vector(99)]).toEqual([0, 0]);
});
