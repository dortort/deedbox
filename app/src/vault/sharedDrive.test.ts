import { expect, it } from 'vitest';
import type { Permission } from '../google/drive.ts';
import { canMakeDrives, membersOf, onlyReads } from './sharedDrive.ts';

it('offers a shared drive only when Google says that the account can make one', () => {
  expect(canMakeDrives({ canCreateDrives: true })).toBe(true);
  expect(canMakeDrives({ canCreateDrives: false })).toBe(false);
  expect(canMakeDrives({} as { canCreateDrives: boolean })).toBe(false);
  expect(canMakeDrives(null)).toBe(false);
});

const permission = (id: string, more: Partial<Permission> = {}): Permission => ({
  id,
  type: 'user',
  role: 'fileOrganizer',
  inherited: false,
  ...more,
});

it('puts people on the roster with full access, but no group and no link', () => {
  const members = membersOf(
    [
      permission('bob', { emailAddress: 'bob@example.com', displayName: 'Bob' }),
      permission('carl', { role: 'reader', expirationTime: '2028-01-01T00:00:00Z' }),
      permission('group', { type: 'group', emailAddress: 'all@example.com' }),
      permission('anyoneWithLink', { type: 'anyone', role: 'reader' }),
    ],
    Date.parse('2027-03-01T09:00:00Z'),
  );
  expect(Object.keys(members)).toEqual(['bob', 'carl']);
  expect(members['bob']).toEqual({
    email: 'bob@example.com',
    name: 'Bob',
    pageId: null,
    role: 'full',
    scope: [],
    grants: [],
    manifestId: null,
    invitedAt: '2027-03-01T09:00:00.000Z',
    expiresAt: null,
    enforcedBy: null,
  });
  expect(members['carl']).toMatchObject({ expiresAt: '2028-01-01T00:00:00Z', enforcedBy: 'drive' });
});

it('knows who can only look', () => {
  expect(['reader', 'commenter'].every((role) => onlyReads(permission('x', { role })))).toBe(true);
  expect(['writer', 'organizer'].some((role) => onlyReads(permission('x', { role })))).toBe(false);
});
