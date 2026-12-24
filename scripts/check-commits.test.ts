import { expect, it } from 'vitest';
import { checkCommit, readCommits } from './check-commits.ts';

const owner = { sha: 'a'.repeat(40), name: 'Francis Dortort', email: 'francis@dortort.com' };
const visitor = { sha: 'b'.repeat(40), name: 'Ada', email: 'ada@example.com' };

it.each([
  'feat: add a thing',
  'fix(sync): keep the later value',
  'feat(foundation)!: drop an old field',
  'chore(release): v1.2.0',
  'docs: PDF export is described',
  'feat: add a thing\n\nWhy it matters.',
])('accepts %j', (message) => {
  expect(checkCommit({ ...owner, message })).toEqual([]);
});

it.each([
  ['add a thing', 'type(scope)'],
  ['feature: add a thing', 'type(scope)'],
  ['feat(Sync): add a thing', 'type(scope)'],
  ['feat:add a thing', 'type(scope)'],
  ['feat: Add a thing', 'lower case'],
  ['feat: add a thing.', 'period'],
  ['feat: add a thing\nmore', 'blank'],
])('refuses %j', (message, reason) => {
  const problems = checkCommit({ ...owner, message });
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain(reason);
});

it('asks contributors for a sign-off that matches the author', () => {
  const message = 'fix: mend it';
  expect(checkCommit({ ...visitor, message })[0]).toContain('Signed-off-by: Ada <ada@example.com>');
  expect(
    checkCommit({ ...visitor, message: `${message}\n\nSigned-off-by: Bob <bob@example.com>` }),
  ).toHaveLength(1);
  expect(
    checkCommit({ ...visitor, message: `${message}\n\nSigned-off-by: Ada <Ada@example.com>` }),
  ).toEqual([]);
});

it.each([
  'noreply@anthropic.com',
  '49699333+dependabot[bot]@users.noreply.github.com',
  '123+dortort@users.noreply.github.com',
])('asks no sign-off of %s', (email) => {
  expect(checkCommit({ ...visitor, email, message: 'build(deps): bump a package' })).toEqual([]);
});

it.each(['noreply@anthropic.com.example.com', 'x-dortort@users.noreply.github.com'])(
  'is not fooled by %s',
  (email) => {
    expect(checkCommit({ ...visitor, email, message: 'fix: mend it' })).toHaveLength(1);
  },
);

it('reads the real history', () => {
  const commits = readCommits('HEAD');
  expect(commits.length).toBeGreaterThan(0);
  expect(commits.every((c) => c.sha.length === 40 && c.email.includes('@'))).toBe(true);
});
