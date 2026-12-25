import { expect, it } from 'vitest';
import { filesVault } from '../../vault/ops/files.testing.ts';
import { activity } from './activity.ts';

const { v } = filesVault({
  pages: [
    { id: 'home', type: 'insurance.home', title: 'Home insurance' },
    { id: 'safe', type: 'passwords.code', title: 'Safe' },
  ],
  files: [
    { id: 'policy', name: 'Policy.pdf', dest: { to: 'page', pageId: 'home' } },
    { id: 'codes', dest: { to: 'page', pageId: 'safe' } },
  ],
});

it.each([
  ['link.create', { file: 'policy', page: 'home' }, 'made a link to “Policy.pdf”'],
  ['link.end', { file: 'policy' }, 'ended the link to “Policy.pdf”'],
  [
    'link.end',
    { file: 'policy', data: { expired: true } },
    'ended the link to “Policy.pdf” after its time was over',
  ],
  ['link.create', { file: 'codes', page: 'safe' }, 'made a link to a file'],
  ['link.end', { file: 'gone' }, 'ended the link to a file'],
])('%s %o', (type, event, text) => {
  expect(activity[type]?.({ id: 'e', t: '', by: 'ann', type, ...event }, v)).toBe(text);
});
