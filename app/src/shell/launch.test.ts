import { expect, it } from 'vitest';
import { parseLaunch } from './launch.ts';

const search = (state: unknown) => `?${new URLSearchParams({ state: JSON.stringify(state) })}`;

it('reads Open with, for several files and their resource keys', () => {
  const state = {
    action: 'open',
    ids: ['1a_B-c', '2'],
    resourceKeys: { '2': 'k-1', '9': 'x' },
    userId: '77',
  };
  expect(parseLaunch(search(state))).toEqual({
    action: 'open',
    ids: ['1a_B-c', '2'],
    resourceKeys: { '2': 'k-1' },
    userId: '77',
  });
});

it('reads New', () => {
  const state = { action: 'create', folderId: 'f1', folderResourceKey: '', userId: '77' };
  expect(parseLaunch(search(state))).toEqual({ action: 'create', folderId: 'f1', userId: '77' });
});

it.each([
  ['nothing', '?x=1'],
  ['broken JSON', '?state={'],
  ['a list', search([1])],
  ['null', search(null)],
  ['an unknown action', search({ action: 'delete', ids: ['1'], userId: '7' })],
  ['no user', search({ action: 'open', ids: ['1'] })],
  ['no usable ID', search({ action: 'open', ids: ['../x', 3], userId: '7' })],
  ['an ID that is a query', search({ action: 'create', folderId: "x' or '1", userId: '7' })],
])('refuses %s', (_what, text) => {
  expect(parseLaunch(text)).toBeNull();
});
