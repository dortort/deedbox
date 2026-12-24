import { describe, expect, it } from 'vitest';
import type { VaultDoc } from './formats.ts';
import type { Page } from './model.ts';
import { inOrder } from './order.ts';

const page = (id: string, title = id) => ({ id, title }) as Page;
const at = { t: '2027', by: 'ann' };
const ids = (pages: Page[]) => pages.map(({ id }) => id);

describe('inOrder', () => {
  it('follows the household, then the names', () => {
    const order: VaultDoc['order'] = {
      c: { v: 0, ...at },
      a: { v: 1, ...at },
      d: { v: null, ...at, del: true },
    };
    const pages = [page('a'), page('b', 'Zoo'), page('c'), page('d', 'élan')];
    expect(ids(inOrder(pages, order))).toEqual(['c', 'a', 'd', 'b']);
  });

  it('is by name for somebody who cannot see the order', () => {
    expect(ids(inOrder([page('b'), page('a')]))).toEqual(['a', 'b']);
  });

  it('is stable for records of one name', () => {
    const twins = [page('b', 'Same'), page('a', 'Same')];
    expect(ids(inOrder(twins))).toEqual(['a', 'b']);
  });
});
