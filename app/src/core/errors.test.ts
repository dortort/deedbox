import { expect, it } from 'vitest';
import { AccountMismatch, LockedFields, NewerSchema, SignInError } from './errors.ts';

it('names each error, so that a minified build still reports it', () => {
  const names = [new AccountMismatch(), new NewerSchema(), new LockedFields()].map((e) => e.name);
  expect(names).toEqual(['AccountMismatch', 'NewerSchema', 'LockedFields']);
});

it('SignInError carries its kind', () => {
  expect(new SignInError('popup-blocked')).toMatchObject({
    name: 'SignInError',
    kind: 'popup-blocked',
    message: 'popup-blocked',
  });
});
