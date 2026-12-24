import { expect, it } from 'vitest';
import { redact } from './redact.ts';

it('removes addresses, links, IDs and the given names, in keys too', () => {
  const personal = ['Sam Rivers', 'Sam', 'Rivers household', '04417'];
  expect(
    redact(
      {
        user: { displayName: 'Sam Rivers', emailAddress: 'sam.r+x@mail.example.com', n: '04417' },
        '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456': ['c_12ab@group.calendar.google.com'],
        photo: 'https://lh3.googleusercontent.com/a/xyz?sz=1',
        text: 'Shared by SAM with (ann@example.com), 1AbCdEfGhIjKlMnOpQrStUvWxYz0123456.',
      },
      personal,
    ),
  ).toEqual({
    user: { displayName: '[removed]', emailAddress: '[address]', n: '[removed]' },
    '[ID]': ['[address]'],
    photo: '[link]',
    text: 'Shared by [removed] with ([address]), [ID].',
  });
});

it('keeps what a report is for', () => {
  const answer = {
    status: 403,
    reason: 'cannotUseDefaultRemindersAndSpecifyOverride',
    expirationTime: '2027-01-01T10:00:00.000Z',
    note: 'The same sample, 100 items',
    ok: true,
    none: null,
  };
  expect(redact(answer, ['Sam', '', ' ', 'A'])).toEqual(answer);
});
