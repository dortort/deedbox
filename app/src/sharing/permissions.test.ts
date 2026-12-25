import { expect, it } from 'vitest';
import { GoogleError } from '../google/http.ts';
import { canExpire, explainRefusal } from './permissions.ts';

const now = Date.parse('2027-01-01T00:00:00Z');
const inDays = (days: number) => new Date(now + days * 86_400_000).toISOString();

it.each([
  ['user', 'reader', 'file', 7, true],
  ['user', 'commenter', 'file', 7, true],
  ['user', 'writer', 'file', 7, true],
  ['group', 'writer', 'file', 7, true],
  ['user', 'reader', 'folder', 7, true],
  ['group', 'reader', 'folder', 7, true],
  ['user', 'writer', 'folder', 7, false],
  ['user', 'fileOrganizer', 'folder', 7, false],
  ['anyone', 'reader', 'file', 7, false],
  ['domain', 'reader', 'file', 7, false],
  ['user', 'reader', 'file', 365, true],
  ['user', 'reader', 'file', 366, false],
  ['user', 'reader', 'file', 0, false],
  ['user', 'reader', 'file', -1, false],
])('%s as %s on a %s for %i days: %s', (type, role, item, days, expected) => {
  const o = { isFolder: item === 'folder', expiresAt: inDays(days), now };
  expect(canExpire({ type, role }, o)).toBe(expected);
});

it.each([
  ['a policy', new GoogleError('invalid', 400, 'invalidSharingRequest'), 'did not allow this'],
  ['another policy', new GoogleError('policy', 403, 'domainPolicy'), 'did not allow this'],
  ['a daily limit', new GoogleError('rate', 403, 'sharingRateLimitExceeded'), 'tomorrow'],
  [
    'missing rights',
    new GoogleError('no-access', 403, 'insufficientFilePermissions'),
    'not allowed to share',
  ],
])('names %s', (_, error, text) => {
  expect(explainRefusal(error)).toContain(text);
});

it('leaves other failures to whoever asked', () => {
  expect(explainRefusal(new GoogleError('offline', 0, 'network'))).toBeNull();
  expect(explainRefusal(new Error('broken'))).toBeNull();
});
