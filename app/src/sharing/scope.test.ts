import { describe, expect, it } from 'vitest';
import type { Member, ScopeItem } from '../vault/formats.ts';
import { covers } from './scope.ts';
import type { ScopedItem } from './scope.ts';

const will = { category: 'legal', pageId: 'will' };
const items: Record<string, ScopedItem> = {
  'the category': { kind: 'category', category: 'legal', fileId: 'legal-folder' },
  'another category': { kind: 'category', category: 'family', fileId: 'family-folder' },
  'the page': { kind: 'page', ...will, fileId: 'will-folder' },
  'its record': { kind: 'record', ...will, fileId: 'will-json' },
  'a folder in it': { kind: 'folder', ...will, fileId: 'scans' },
  'the file': { kind: 'file', ...will, fileId: 'scan' },
  'another file in it': { kind: 'file', ...will, fileId: 'photo' },
  'another page of the category': {
    kind: 'record',
    category: 'legal',
    pageId: 'trust',
    fileId: 'trust-json',
  },
  'a page elsewhere': { kind: 'record', category: 'family', pageId: 'pat', fileId: 'pat-json' },
  'a file in the Inbox': { kind: 'file', fileId: 'new' },
  'their manifest': { kind: 'manifest', fileId: 'mine' },
  'the manifest of another': { kind: 'manifest', fileId: 'theirs' },
};
const system = ['vault', 'vaultdoc', 'inbox', 'system', 'access', 'extraction', 'links'];
for (const kind of [...system, 'linkcopy', 'score', 'activity', 'shortcut']) {
  // Even one whose tags name a page that is shared.
  items[kind] = { kind, ...will, fileId: 'scan' };
}

const covered = (role: Member['role'], ...scope: ScopeItem[]) =>
  Object.keys(items).filter((name) =>
    covers({ role, scope, manifestId: 'mine' }, items[name] ?? { kind: '' }),
  );

describe.each(['view', 'edit'] as const)('covers, for access to %s', (access) => {
  const all = Object.keys(items);
  it.each<[string, Member['role'], ScopeItem[], string[]]>([
    ['the owner', 'owner', [], all],
    ['a full member', 'full', [], all],
    ['somebody who waits for legacy access', 'legacy', [{ kind: 'page', id: 'will', access }], []],
    ['a partial member without anything', 'partial', [], ['their manifest']],
    [
      'a category',
      'partial',
      [{ kind: 'category', id: 'legal', access }],
      [
        'the category',
        'the page',
        'its record',
        'a folder in it',
        'the file',
        'another file in it',
        'another page of the category',
        'their manifest',
      ],
    ],
    [
      'a page',
      'partial',
      [{ kind: 'page', id: 'will', access }],
      [
        'the page',
        'its record',
        'a folder in it',
        'the file',
        'another file in it',
        'their manifest',
      ],
    ],
    [
      'a file, without its record',
      'partial',
      [{ kind: 'file', id: 'scan', access }],
      ['the file', 'their manifest'],
    ],
    [
      'several',
      'partial',
      [
        { kind: 'file', id: 'new', access },
        { kind: 'page', id: 'pat', access },
      ],
      ['a page elsewhere', 'a file in the Inbox', 'their manifest'],
    ],
  ])('%s', (_, role, scope, expected) => {
    expect(covered(role, ...scope)).toEqual(expected);
  });
});

it('knows no manifest as their own before there is one', () => {
  const member = { role: 'partial', scope: [] } as const;
  expect(covers({ ...member, scope: [] }, { kind: 'manifest' })).toBe(false);
  expect(covers({ ...member, scope: [], manifestId: null }, { kind: 'manifest' })).toBe(false);
});
