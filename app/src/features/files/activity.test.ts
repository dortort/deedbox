import { expect, it } from 'vitest';
import { filesVault } from '../../vault/ops/files.testing.ts';
import { activity } from './activity.ts';

const { v } = filesVault({
  pages: [{ id: 'home', type: 'insurance.home', title: 'Home insurance' }],
  files: [{ id: 'scan' }],
});
const said = (type: string, more: object) =>
  activity[type]?.({ id: 'e', t: '', by: 'ann', type, ...more }, v);

it.each([
  ['file.upload', { title: 'a.pdf' }, 'Added a.pdf to the Inbox'],
  ['file.upload', { title: 'a.pdf', page: 'home' }, 'Added a.pdf to Home insurance'],
  ['file.file', { title: 'a.pdf', page: 'home' }, 'Filed a.pdf in Home insurance'],
  ['file.move', { title: 'a.pdf', page: 'home' }, 'Moved a.pdf to Home insurance'],
  ['file.move', { title: 'a.pdf', page: 'home', file: 'scan' }, 'Moved a.pdf back to the Inbox'],
  ['file.rename', { title: 'b.pdf', page: 'home' }, 'Renamed a file to b.pdf'],
  ['file.trash', { title: 'a.pdf' }, 'Deleted a.pdf'],
  ['file.trash', {}, 'Deleted a file'],
  ['folder.create', { title: 'Home insurance', page: 'home' }, 'Made a folder in Home insurance'],
  ['folder.create', { page: 'gone' }, 'Made a folder in a record'],
])('%s %o', (type, event, text) => {
  expect(said(type, event)).toBe(text);
});
