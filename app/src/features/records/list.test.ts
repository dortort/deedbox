import type { Category } from '@deedbox/registry';
import { pageType, registry } from '@deedbox/registry';
import { describe, expect, it } from 'vitest';
import type { Page } from '../../vault/model.ts';
import { groupPages, rearranged } from './list.ts';

const page = (id: string, type = 'insurance.home', title = id) =>
  ({ id, title, type: pageType(type) ?? null }) as Page;
const ids = (pages: Page[]) => pages.map(({ id }) => id);

describe('groupPages', () => {
  const insurance = registry.categories.find(({ id }) => id === 'insurance') as Category;

  it('takes types in the order of the registry and leaves out empty ones', () => {
    const pages = [
      page('trip', 'insurance.travel'),
      page('new', 'insurance.from-the-future'),
      page('car', 'insurance.vehicle'),
      page('house'),
    ];
    const groups = groupPages(insurance, pages);
    expect(groups.map(({ label, pages: some }) => [label, ids(some)])).toEqual([
      ['Home insurance', ['house']],
      ['Vehicle insurance', ['car']],
      ['Travel insurance', ['trip']],
      ['Other records', ['new']],
    ]);
  });

  it('puts types that share a group under one heading', () => {
    const [home, renters] = insurance.types
      .slice(0, 2)
      .map((type) => ({ ...type, group: 'Homes' }));
    if (!home || !renters) throw new Error('two types expected');
    const pages = [
      { ...page('a'), type: renters },
      { ...page('b'), type: home },
    ];
    const groups = groupPages({ ...insurance, types: [home, renters] }, pages);
    expect(groups.map(({ label, pages: some }) => [label, ids(some)])).toEqual([
      ['Homes', ['a', 'b']],
    ]);
  });
});

describe('rearranged', () => {
  it('moves some records and keeps the places of the others', () => {
    expect(rearranged(['a', 'x', 'b', 'y', 'c'], ['c', 'a', 'b'])).toEqual([
      'c',
      'x',
      'a',
      'y',
      'b',
    ]);
  });

  it('keeps every record when nothing moves', () => {
    expect(rearranged(['a', 'b'], [])).toEqual(['a', 'b']);
  });
});
