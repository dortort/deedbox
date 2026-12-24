import { describe, expect, it } from 'vitest';
import type { RouteDef } from '../feature.ts';
import { matchRoute } from './router.ts';

const defs = ['/:a/new', '/inbox/:fileId', '/inbox/shared', '/inbox', '/', '/p/:pageId/x'].map(
  (path): RouteDef => ({ path, title: () => path, load: async () => ({ default: () => null }) }),
);
const match = (path: string) => {
  const found = matchRoute(defs, path);
  return found && [found.def.path, found.params];
};

describe('matchRoute', () => {
  it.each([
    ['/', ['/', {}]],
    ['/inbox', ['/inbox', {}]],
    ['/inbox/', ['/inbox', {}]],
    ['/inbox/abc', ['/inbox/:fileId', { fileId: 'abc' }]],
    ['/inbox/a%20b%2Fc', ['/inbox/:fileId', { fileId: 'a b/c' }]],
    ['/files/new', ['/:a/new', { a: 'files' }]],
  ])('%s', (path, expected) => {
    expect(match(path)).toEqual(expected);
  });

  it('prefers a literal segment at the first difference, in any order of registration', () => {
    expect(match('/inbox/shared')).toEqual(['/inbox/shared', {}]);
    expect(match('/inbox/new')).toEqual(['/inbox/:fileId', { fileId: 'new' }]);
  });

  it.each(['/nothing', '/p', '/p/1', '/p/1/x/y', '/inbox/%E0%A4%A'])(
    '%s matches nothing',
    (path) => {
      expect(match(path)).toBeNull();
    },
  );
});
