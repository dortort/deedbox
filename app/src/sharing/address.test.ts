import { expect, it } from 'vitest';
import { emailOf, sameEmail } from './address.ts';

it('takes what is typed for an address, or for none', () => {
  expect(emailOf(' ann@example.com ')).toBe('ann@example.com');
  for (const text of ['', ' ', 'ann', 'ann@example', 'ann stone@example.com']) {
    expect(emailOf(text)).toBeNull();
  }
});

it('compares addresses as Google does', () => {
  expect(sameEmail(' Ann@Example.com', 'ann@example.com')).toBe(true);
  expect(sameEmail('ann@example.com', 'anna@example.com')).toBe(false);
});
