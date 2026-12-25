import { signal } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import type { DriveItem } from '../../google/drive.ts';
import type { ScopeItem } from '../../vault/formats.ts';
import { createModel } from '../../vault/model.ts';
import { writeTags } from '../../vault/tags.ts';
import type { Tags } from '../../vault/tags.ts';
import { diffGrants, planGrants } from './plan.ts';

const VAULT = 'root';
const reg = <T>(v: T) => ({ v, t: '', by: '' });
const item = (id: string, tags: Omit<Tags, 'vault'>, parent = VAULT): DriveItem =>
  ({
    id,
    name: id,
    parents: [parent],
    trashed: false,
    createdTime: '',
    modifiedTime: '',
    capabilities: {},
    appProperties: writeTags({ vault: VAULT, ...tags }),
  }) as unknown as DriveItem;
const page = (id: string, cat: string) => {
  const doc = { kind: 'page', type: reg('x'), title: reg(id), category: cat };
  return [
    [`${id}-folder`, { item: item(`${id}-folder`, { kind: 'page', id, cat }, `${cat}-folder`) }],
    [
      `${id}-doc`,
      { item: item(`${id}-doc`, { kind: 'record', id, cat }, `${id}-folder`), doc: doc as never },
    ],
    [`${id}-file`, { item: item(`${id}-file`, { kind: 'file', id }, `${id}-folder`) }],
  ] as const;
};
const items = new Map<string, { item: DriveItem }>([
  [VAULT, { item: item(VAULT, { kind: 'vault' }, 'my-drive') }],
  ['taxes-folder', { item: item('taxes-folder', { kind: 'category', cat: 'taxes' }) }],
  ['list', { item: item('list', { kind: 'manifest' }) }],
  ...page('2025', 'taxes'),
  ...page('will', 'legal'),
]);
const model = createModel(signal(items), VAULT, 'ann');
const home = { id: VAULT, driveId: null, model };
const scope = (kind: ScopeItem['kind'], id: string, access: ScopeItem['access'] = 'view') => ({
  kind,
  id,
  access,
});
const plan = (...parts: ScopeItem[]) =>
  Object.fromEntries(
    planGrants(home, { role: 'partial', scope: parts }).map(({ itemId, role }) => [itemId, role]),
  );

describe('the grants a scope needs', () => {
  it('is one on the household, or on the whole of a shared drive', () => {
    const full = { role: 'full' as const, scope: [] };
    expect(planGrants(home, full)).toEqual([{ itemId: VAULT, role: 'writer' }]);
    expect(planGrants({ ...home, driveId: 'drive' }, full)).toEqual([
      { itemId: 'drive', role: 'fileOrganizer' },
    ]);
  });

  it('is one on the folder of a category or record, or on the file', () => {
    expect(
      plan(scope('category', 'taxes'), scope('page', 'will', 'edit'), scope('file', 'will-file')),
    ).toEqual({ 'taxes-folder': 'reader', 'will-folder': 'writer' });
    expect(plan(scope('file', 'will-file', 'edit'))).toEqual({ 'will-file': 'writer' });
  });

  it('leaves out only what a wider one already allows', () => {
    expect(plan(scope('category', 'taxes', 'edit'), scope('page', '2025'))).toEqual({
      'taxes-folder': 'writer',
    });
    expect(
      plan(scope('category', 'taxes'), scope('page', '2025', 'edit'), scope('file', '2025-file')),
    ).toEqual({ 'taxes-folder': 'reader', '2025-folder': 'writer' });
  });

  it('keeps the greater access when a part is there twice, and skips what is gone', () => {
    const twice = [scope('page', 'will', 'edit'), scope('page', 'will')];
    expect(plan(...twice)).toEqual({ 'will-folder': 'writer' });
    expect(plan(...twice.toReversed())).toEqual({ 'will-folder': 'writer' });
    expect(plan(scope('page', 'gone'), scope('category', 'gone'), scope('file', 'gone'))).toEqual(
      {},
    );
  });

  it('has the own list of a partial member, and nothing for somebody without access', () => {
    const member = { role: 'partial' as const, scope: [scope('page', 'will')], manifestId: 'list' };
    expect(planGrants(home, member)).toContainEqual({ itemId: 'list', role: 'writer' });
    expect(planGrants(home, { ...member, role: 'legacy' })).toEqual([]);
  });
});

it('the difference between two scopes names what ends, changes and starts', () => {
  const from = [
    { itemId: 'a', role: 'reader' },
    { itemId: 'b', role: 'reader' },
    { itemId: 'c', role: 'writer' },
  ] as const;
  const to = [
    { itemId: 'b', role: 'writer' },
    { itemId: 'c', role: 'writer' },
    { itemId: 'd', role: 'reader' },
  ] as const;
  expect(diffGrants(from, to)).toEqual({ remove: ['a'], change: [to[0]], add: [to[2]] });
  expect(diffGrants(to, to)).toEqual({ remove: [], change: [], add: [] });
});
