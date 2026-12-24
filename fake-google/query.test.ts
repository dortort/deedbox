import { describe, expect, it } from 'vitest';
import { parseQuery, type Searchable } from './query.ts';

const item: Searchable = {
  name: 'Lease 2027.pdf',
  text: ['Lease 2027.pdf', 'Rent is due on the first'],
  mimeType: 'application/pdf',
  createdTime: '2027-01-01T00:00:00.000Z',
  modifiedTime: '2027-02-01T00:00:00.000Z',
  trashed: false,
  sharedWithMe: true,
  parents: ['p1'],
  owners: ['ann@gmail.com'],
  writers: ['ann@gmail.com'],
  readers: ['ann@gmail.com', 'bob@gmail.com'],
  properties: {},
  appProperties: { vfKind: 'file', quote: "it's" },
  shortcutTarget: 't1',
};

describe('parseQuery', () => {
  it.each([
    [`name contains 'lea'`, true],
    [`name contains 'ease'`, false],
    [`fullText contains 'rent 2027'`, true],
    [`fullText contains '"rent is due"'`, true],
    [`fullText contains '"pdf rent"'`, false],
    [`fullText contains 'ren'`, false],
    [`not trashed=true and sharedWithMe`, true],
    [`createdTime < '2027-01-02T00:00:00Z'`, true],
    [`modifiedTime >= '2027-01-31T23:00:00-03:00'`, false],
    [`appProperties has { key='quote' and value='it\\'s' }`, true],
    [`properties has { key='vfKind' and value='file' }`, false],
    [`shortcutDetails.targetId = 't1'`, true],
    [`'bob@gmail.com' in readers`, true],
    [`'bob@gmail.com' in writers`, false],
    [`'p2' in parents or 'p1' in parents`, true],
    [`mimeType != 'application/pdf'`, false],
    [`name='x' and name='y' or trashed=false`, true],
    [`name='x' and (name='y' or trashed=false)`, false],
  ])('%s is %s', (q, expected) => {
    expect(parseQuery(q)(item)).toBe(expected);
  });

  it.each([`name = `, `name = 'a`, `name = 'a' and`, `(name = 'a'`, `name < 'a'`])(
    'refuses %s',
    (q) => {
      expect(() => parseQuery(q)).toThrow(expect.objectContaining({ code: 400 }));
    },
  );
});
