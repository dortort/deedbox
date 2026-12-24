import { expect, it } from 'vitest';
import { differences } from './check-repro.ts';

it('names files that changed, appeared or vanished', () => {
  const first = new Map([
    ['same', '1'],
    ['changed', '1'],
    ['gone', '1'],
  ]);
  const second = new Map([
    ['same', '1'],
    ['changed', '2'],
    ['new', '1'],
  ]);
  expect(differences(first, second)).toEqual(['changed', 'gone', 'new']);
  expect(differences(first, first)).toEqual([]);
});
