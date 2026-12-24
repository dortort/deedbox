import { expect, it } from 'vitest';
import { untestedReason } from './tested-tree.ts';

interface World {
  merged?: boolean;
  tree?: string;
  check?: string | null;
  e2e?: string | null;
}

function ask({ merged = true, tree = 'tree', check = 'success', e2e = 'success' }: World) {
  const answers: Record<string, unknown> = {
    'commits/main/pulls': [
      { merged_at: null, head: { sha: 'open' } },
      ...(merged ? [{ merged_at: '2026-12-24T00:00:00Z', head: { sha: 'head' } }] : []),
    ],
    'git/commits/head': { tree: { sha: tree } },
    'commits/head/check-runs?per_page=100': {
      check_runs: [
        { name: 'check', conclusion: check },
        { name: 'e2e', conclusion: e2e },
        { name: 'main', conclusion: 'skipped' },
      ],
    },
  };
  return untestedReason(
    (path) => {
      if (!(path in answers)) throw new Error(`unexpected request ${path}`);
      return answers[path];
    },
    'main',
    'tree',
  );
}

it('trusts the pull request that passed on the same tree', () => {
  expect(ask({})).toBeNull();
  expect(ask({ e2e: 'skipped' })).toBeNull();
});

it.each<[World, string]>([
  [{ merged: false }, 'no pull request'],
  [{ tree: 'other' }, 'another tree'],
  [{ check: 'failure', e2e: 'skipped' }, 'check'],
  [{ check: null }, 'check'],
  [{ e2e: 'failure' }, 'e2e'],
  [{ e2e: null }, 'e2e'],
])('does not trust %j', (world, reason) => {
  expect(ask(world)).toContain(reason);
});
