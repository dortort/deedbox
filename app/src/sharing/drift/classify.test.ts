import { signal } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import type { DriveItem } from '../../google/drive.ts';
import type { Member } from '../../vault/formats.ts';
import { createModel } from '../../vault/model.ts';
import { writeTags } from '../../vault/tags.ts';
import type { Tags } from '../../vault/tags.ts';
import { classify } from './classify.ts';

const VAULT = 'root';
const NOW = Date.parse('2027-01-01T00:00:00Z');
const reg = <T>(v: T) => ({ v, t: '', by: '' });

type Extra = Partial<DriveItem> & { doc?: object };
const make = (
  id: string,
  tags: Omit<Tags, 'vault'>,
  parent: string | null,
  permissionIds: string[],
  { doc, ...extra }: Extra = {},
) => ({
  doc,
  item: {
    id,
    name: id,
    parents: parent === null ? [] : [parent],
    trashed: false,
    createdTime: '',
    modifiedTime: '',
    capabilities: {},
    owners: [{ permissionId: 'ann' }],
    permissionIds,
    appProperties: writeTags({ vault: VAULT, ...tags }),
    ...extra,
  } as unknown as DriveItem,
});
type Made = ReturnType<typeof make>;

/** A household of Ann, in which `who` has access to everything. */
function household(
  who: string[],
  change: Record<string, Partial<DriveItem>> = {},
  more: Made[] = [],
) {
  const doc = { kind: 'page', type: reg('x'), title: reg('Will'), category: 'legal' };
  const all = [
    make(VAULT, { kind: 'vault' }, 'my-drive', who),
    make('system', { kind: 'system' }, VAULT, who),
    make('legal', { kind: 'category', cat: 'legal' }, VAULT, who),
    make('will', { kind: 'page', id: 'w', cat: 'legal' }, 'legal', who),
    make('will.json', { kind: 'record', id: 'w', cat: 'legal' }, 'will', who, { doc }),
    make('will.pdf', { kind: 'file', id: 'w' }, 'will', who),
    ...more,
  ].map((one) => ({ ...one, item: { ...one.item, ...change[one.item.id] } }));
  const model = createModel(
    signal(new Map(all.map((one) => [one.item.id, one as never]))),
    VAULT,
    'ann',
  );
  return { model, items: all.map(({ item }) => item) };
}

const member = (m: Partial<Member>): Member => ({
  email: '',
  name: '',
  pageId: null,
  role: 'full',
  scope: [],
  grants: [],
  manifestId: null,
  invitedAt: '',
  expiresAt: null,
  enforcedBy: null,
  ...m,
});
const check = (
  h: ReturnType<typeof household>,
  members: Record<string, Member> = {},
  driveId: string | null = null,
) =>
  classify({
    ...h,
    id: VAULT,
    driveId,
    me: 'ann',
    now: NOW,
    members: { ann: member({ role: 'owner' }), ...members },
  });

const seeWill = member({ role: 'partial', scope: [{ kind: 'page', id: 'w', access: 'view' }] });
const withWill = (...ids: string[]) => {
  const permissionIds = ['ann', ...ids];
  return Object.fromEntries(['will', 'will.json', 'will.pdf'].map((id) => [id, { permissionIds }]));
};

describe('who has access, compared with the roster', () => {
  it('agrees when everybody has what they were given', () => {
    expect(check(household(['ann']))).toEqual([]);
    expect(check(household(['ann', 'bob']), { bob: member({}) })).toEqual([]);
    expect(check(household(['ann'], withWill('cpa')), { cpa: seeWill })).toEqual([]);
  });

  it('names somebody nobody knows once, at the topmost item they have', () => {
    expect(check(household(['ann', 'eve']))).toEqual([
      { kind: 'unknown', itemId: VAULT, permissionId: 'eve' },
    ]);
    expect(check(household(['ann'], withWill('anyoneWithLink')))).toEqual([
      { kind: 'unknown', itemId: 'will', permissionId: 'anyoneWithLink' },
    ]);
  });

  it('names a partial member who has more than was given to them', () => {
    const legal = { legal: { permissionIds: ['ann', 'cpa'] }, ...withWill('cpa') };
    expect(check(household(['ann'], legal), { cpa: seeWill })).toEqual([
      { kind: 'unknown', itemId: 'legal', permissionId: 'cpa' },
    ]);
    const inside = withWill('cpa');
    delete inside['will'];
    expect(check(household(['ann'], inside), { cpa: member({ role: 'legacy' }) })).toHaveLength(2);
  });

  it('lets people keep what they own, and what others have put into their folder', () => {
    const owners = [{ permissionId: 'gone', displayName: '' }];
    const h = household(['ann'], {
      ...withWill('gone'),
      will: { permissionIds: ['ann', 'gone'], owners },
    });
    expect(check(h)).toEqual([]);
  });

  it('names who has less than the roster says, unless they were never let in or their time is up', () => {
    const cases: [string, Member][] = [
      ['bob', member({})],
      ['cpa', seeWill],
      ['pending:1', member({})],
      ['legacy:1', member({ role: 'legacy' })],
      ['late', member({ expiresAt: '2026-12-31T00:00:00Z' })],
    ];
    expect(check(household(['ann']), Object.fromEntries(cases))).toEqual([
      { kind: 'missing', itemId: VAULT, memberId: 'bob' },
      { kind: 'missing', itemId: 'will', memberId: 'cpa' },
    ]);
  });

  it('names a folder with limited access', () => {
    const limited = { legal: { inheritedPermissionsDisabled: true } };
    expect(check(household(['ann'], limited))).toEqual([{ kind: 'limited', itemId: 'legal' }]);
  });

  it('says nothing about share links, or where it does not see everything', () => {
    const anyone = ['ann', 'anyoneWithLink'];
    const more = [
      make('copy', { kind: 'linkcopy' }, 'system', anyone),
      make('lost', { kind: 'file', id: 'w' }, 'unseen', anyone),
      make('blind', { kind: 'file', id: 'w' }, 'will', []),
    ];
    expect(check(household(['ann'], { blind: { permissionIds: [] } }, more))).toEqual([]);
  });

  it('compares the members of a shared drive once, and else only what was shared by itself', () => {
    const inDrive = { owners: [], hasAugmentedPermissions: false };
    const ids = [VAULT, 'system', 'legal', 'will', 'will.json', 'will.pdf'];
    const change = Object.fromEntries(ids.map((id) => [id, inDrive]));
    expect(check(household(['ann', 'bob'], change), { bob: member({}) }, 'drive')).toEqual([]);
    expect(check(household(['ann', 'eve'], change), {}, 'drive')).toEqual([
      { kind: 'unknown', itemId: VAULT, permissionId: 'eve' },
    ]);
    expect(check(household(['ann'], change), { bob: member({}) }, 'drive')).toEqual([
      { kind: 'missing', itemId: VAULT, memberId: 'bob' },
    ]);
    const shared = { ...inDrive, hasAugmentedPermissions: true, permissionIds: ['ann', 'eve'] };
    expect(check(household(['ann'], { ...change, 'will.pdf': shared }), {}, 'drive')).toEqual([
      { kind: 'unknown', itemId: 'will.pdf', permissionId: 'eve' },
    ]);
  });
});
