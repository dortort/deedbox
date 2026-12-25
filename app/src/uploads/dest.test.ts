import { describe, expect, it } from 'vitest';
import { filesVault } from '../vault/ops/files.testing.ts';
import { destOf, mayAdd, queryOf } from './dest.ts';

describe('the query of a screen that adds files', () => {
  it.each([
    ['', { to: 'inbox' }],
    ['page=home', { to: 'page', pageId: 'home' }],
    ['page=home&folder=claims', { to: 'page', pageId: 'home', folderId: 'claims' }],
    ['page=home&slot=policy', { to: 'page', pageId: 'home', slot: 'policy' }],
    ['folder=claims', { to: 'inbox' }],
  ] as const)('%s', (query, dest) => {
    expect(destOf(new URLSearchParams(query))).toEqual(dest);
    expect(destOf(queryOf(dest))).toEqual(dest);
  });
});

it('files can be added where the person may edit', () => {
  const household = (role: 'owner' | 'partial') =>
    filesVault({
      role,
      pages: [
        {
          id: 'home',
          type: 'insurance.home',
          title: 'Home insurance',
          folders: [{ id: 'claims', name: 'Claims' }],
        },
        { id: 'car', type: 'insurance.vehicle', title: 'Car', can: { canEdit: false } },
      ],
    }).v;
  const v = household('owner');
  expect(mayAdd(v, { to: 'inbox' })).toBe(true);
  expect(mayAdd(household('partial'), { to: 'inbox' })).toBe(false);
  expect(mayAdd(v, { to: 'page', pageId: 'home' })).toBe(true);
  expect(mayAdd(v, { to: 'page', pageId: 'home', folderId: 'claims' })).toBe(true);
  expect(mayAdd(v, { to: 'page', pageId: 'home', folderId: 'elsewhere' })).toBe(false);
  expect(mayAdd(v, { to: 'page', pageId: 'car' })).toBe(false);
  expect(mayAdd(v, { to: 'page', pageId: 'unknown' })).toBe(false);
});
