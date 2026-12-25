import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Entry } from '../../activity/merge.ts';
import { features } from '../../features.ts';
import type { ActivityEvent } from '../../vault/formats.ts';
import type { DriveItem } from '../../google/drive.ts';
import { filesVault } from '../../vault/ops/files.testing.ts';
import { applyFilters, describeEvent, filtersIn, kindOf } from './list.ts';

const { v } = filesVault({
  pages: [
    { id: 'car', type: 'insurance.vehicle', title: 'Family car' },
    { id: 'bank', type: 'passwords.login', title: 'Bank of Secrets' },
  ],
  files: [
    { id: 'policy', name: 'Policy.pdf', dest: { to: 'page', pageId: 'car' } },
    { id: 'codes', name: 'Codes.pdf', dest: { to: 'page', pageId: 'bank' } },
  ],
});
const event = (type: string, o: Partial<ActivityEvent> = {}): ActivityEvent => ({
  id: type,
  t: '2027-03-01T09:00:00.000Z',
  by: 'ann',
  type,
  ...o,
});

it('there is a description of every type that the architecture lists, and of no other', () => {
  const path = join(import.meta.dirname, '../../../../docs/architecture.md');
  const [, listed = ''] = /^Types: (.*?)\n\n/ms.exec(readFileSync(path, 'utf8')) ?? [];
  // The first is never shown, and the second is a part of an event.
  const others = ['record.save', 'data.step'];
  const documented = Array.from(
    listed.matchAll(/`(view|[a-z]+\.[a-z]+)`/g),
    ([, type = '']) => type,
  ).filter((type) => !others.includes(type));
  const described = features.flatMap(({ activity = {} }) => Object.keys(activity));
  expect(described.toSorted()).toEqual([...new Set(documented)].toSorted());
});

it('every description reads on from the name of a person', () => {
  const all = features.flatMap(({ activity = {} }) => Object.entries(activity));
  const texts = all.map(([type, describer]) => describer(event(type), v));
  expect(texts.filter((text) => !/^\p{Ll}/u.test(text))).toEqual([]);
});

describe('describeEvent', () => {
  it('has a line for a type of a newer build', () => {
    expect(describeEvent(event('tax.return'), v)).toBe('made a change');
  });

  it.each([
    ['view', { page: 'car' }, 'opened “Family car”'],
    ['view', { file: 'policy' }, 'opened “Policy.pdf”'],
    ['view', { page: 'gone' }, 'opened a record'],
    ['view', { file: 'gone' }, 'opened a file'],
    ['outside.add', { page: 'car', file: 'policy' }, 'added “Policy.pdf”'],
    ['outside.change', { page: 'car' }, 'changed “Family car”'],
    ['outside.change', { page: 'bank' }, 'changed a record in Passwords'],
    // From before the record moved to Passwords.
    ['page.create', { page: 'bank', title: 'Bank of Secrets' }, 'created a record'],
    [
      'connection.add',
      { page: 'bank', title: 'Bank of Secrets', data: { id: 'car' } },
      'connected a record to “Family car”',
    ],
    ['letter.save', { page: 'bank', title: 'Bank of Secrets' }, 'wrote in the letter of a record'],
    ['view', { file: 'codes' }, 'opened a file in Passwords'],
  ])('%s %o', (type, o, text) => {
    expect(describeEvent(event(type, o), v)).toBe(text);
  });

  it('says that a change was made in Drive only when a log would tell of others', () => {
    const spy = vi.spyOn(v.model, 'items').mockReturnValue([{ name: 'ann.jsonl' } as DriveItem]);
    expect(describeEvent(event('outside.change', { page: 'car' }), v)).toBe(
      'changed “Family car” in Google Drive',
    );
    expect(describeEvent(event('outside.change', { page: 'car', by: 'bob' }), v)).toBe(
      'changed “Family car”',
    );
    spy.mockRestore();
  });
});

describe('filters', () => {
  const entry = (e: ActivityEvent, outcome?: ActivityEvent): Entry => ({
    id: e.id,
    event: e,
    n: 1,
    ...(outcome && { outcome }),
  });
  const accept = event('inbox.accept', { file: 'scan', page: 'car' });
  const entries = [
    entry(event('page.update', { page: 'car' })),
    entry(event('file.rename', { file: 'policy', by: 'bob' })),
    entry(event('connection.add', { page: 'bank', data: { id: 'car' } })),
    entry(event('file.upload', { file: 'scan' }), accept),
    entry(event('page.create', { page: 'bank' })),
    entry(event('tax.return')),
  ];
  const shown = (query: string) =>
    applyFilters(entries, filtersIn(new URLSearchParams(query)), v).map(({ id }) => id);

  it('follow the address', () => {
    expect(shown('')).toHaveLength(6);
    expect(shown('by=bob')).toEqual(['file.rename']);
    expect(shown('kind=records')).toEqual(['page.update', 'connection.add', 'page.create']);
    expect(shown('kind=files&by=ann')).toEqual(['file.upload']);
    expect(shown('kind=other')).toEqual(['tax.return']);
    expect(shown('kind=nonsense')).toHaveLength(6);
  });

  it('find all that is about a record: its files, both ends of a connection, what was filed', () => {
    expect(shown('page=car')).toEqual([
      'page.update',
      'file.rename',
      'connection.add',
      'file.upload',
    ]);
  });

  it('know the kind of every documented type', () => {
    const types = features.flatMap(({ activity = {} }) => Object.keys(activity));
    const other = types.filter((type) => kindOf(event(type)) === 'other');
    expect(other).toEqual(['view']);
  });
});
