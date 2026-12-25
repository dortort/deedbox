import { expect, it } from 'vitest';
import type { ShareLink } from '../vault/formats.ts';
import { DURATIONS, linkState } from './links.ts';

const at = Date.parse('2027-03-01T09:00:00.000Z');
const link: ShareLink = {
  sourceFileId: 'will',
  name: 'Will.pdf',
  copyFileId: 'copy',
  permissionId: 'anyoneWithLink',
  url: 'https://drive.google.com/file/d/copy/view',
  recipient: null,
  passphrase: false,
  createdAt: new Date(at).toISOString(),
  createdBy: 'ann',
  expiresAt: new Date(at + DURATIONS.day).toISOString(),
  enforcedBy: 'app',
  status: 'active',
};
const MINUTE = 60_000;

it.each<[string, Partial<ShareLink>, number, ReturnType<typeof linkState>]>([
  ['before its end', {}, DURATIONS.day - 1, 'active'],
  ['at its end', {}, DURATIONS.day, 'overdue'],
  ['at its end, when Google ends the access', { enforcedBy: 'drive' }, DURATIONS.day, 'overdue'],
  ['listed, not shared yet', { status: 'pendingDelete', permissionId: '' }, MINUTE, 'making'],
  ['interrupted', { status: 'pendingDelete', permissionId: '' }, 10 * MINUTE, 'unfinished'],
  ['waiting for the owner of the copy', { status: 'pendingDelete' }, MINUTE, 'leftover'],
  ['gone', { status: 'ended' }, MINUTE, 'ended'],
  ['gone, long ago', { status: 'ended' }, DURATIONS.month, 'ended'],
])('a link %s', (_, change, after, state) => {
  expect(linkState({ ...link, ...change }, at + after)).toBe(state);
});
