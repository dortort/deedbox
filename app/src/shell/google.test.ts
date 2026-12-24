import { expect, it } from 'vitest';
import { AccountMismatch, SignInError } from '../core/errors.ts';
import { explainSignIn, googleLibrary, loadGoogle } from './google.ts';

it('follows the library through a failure and a second try', async () => {
  const first = loadGoogle(() => Promise.reject(new Error('blocked')));
  expect(googleLibrary.value).toBe('loading');
  await first;
  expect(googleLibrary.value).toBe('failed');
  await loadGoogle(async () => {});
  expect(googleLibrary.value).toBe('ready');
});

it.each<[Error, string]>([
  [new SignInError('popup-blocked'), 'blocked the Google window'],
  [new SignInError('cancelled'), 'closed before you finished'],
  [new SignInError('scope-missing'), 'every permission'],
  [new SignInError('failed'), 'did not complete'],
  [new AccountMismatch(), 'open for ann@example.com'],
  [new Error('odd'), 'did not complete'],
])('explains %s', (error, text) => {
  expect(explainSignIn(error, 'ann@example.com')).toContain(text);
});
