import { expect, it } from 'vitest';
import type { Card } from '../../vcard/card.ts';
import { findDuplicate, identityOfCard } from './duplicates.ts';

const card = (o: Partial<Card>): Card => ({
  isCompany: false,
  name: 'Dana Lee',
  aliases: [],
  company: '',
  jobTitle: '',
  phones: [],
  emails: [],
  websites: [],
  addresses: [],
  birthDate: '',
  birthday: '',
  notes: '',
  ...o,
});
const compare = (a: Partial<Card>, ...known: Partial<Card>[]) =>
  findDuplicate(
    identityOfCard(card(a)),
    known.map((other) => identityOfCard(card(other))),
  );

it.each<[string, Partial<Card>, Partial<Card>, string | null, boolean?]>([
  ['the same email', { emails: ['D@X.org'] }, { name: 'Dee', emails: ['d@x.org'] }, 'email', true],
  ['the same name in another order', { name: 'Lee, Dána' }, {}, 'name', true],
  ['an alias', { name: 'Dee Lee' }, { aliases: ['Dee Lee'] }, 'name', true],
  ['a name with another word', { name: 'Dana M. Lee' }, {}, 'similar', false],
  ['one shared word', { name: 'Dana Fox' }, {}, null],
  [
    'a phone with and without its country',
    { name: 'Dee', phones: ['+44 1632 960983'] },
    { phones: ['01632 960 983'] },
    'phone',
    false,
  ],
  [
    'a phone and a similar name',
    { name: 'Dana M. Lee', phones: ['01632 960983'] },
    { phones: ['01632 960983'] },
    'phone',
    true,
  ],
  ['a short number', { name: 'Dee', phones: ['101'] }, { phones: ['101'] }, null],
  [
    'a person and a company',
    { emails: ['a@b.org'] },
    { isCompany: true, emails: ['a@b.org'] },
    null,
  ],
])('%s', (_, a, b, reason, isLikely = false) => {
  const name = b.name ?? 'Dana Lee';
  const expected = reason === null ? null : { name, reason, isLikely };
  expect(compare(a, b)).toEqual(expected);
  expect(compare(b, a)?.reason ?? null).toBe(reason);
});

it('names the one that is most alike', () => {
  const match = compare(
    { name: 'Dana M. Lee', emails: ['d@x.org'] },
    { name: 'Dana Lee' },
    { name: 'D.', emails: ['d@x.org'] },
    { name: 'Lee Dana' },
  );
  expect(match).toEqual({ name: 'D.', reason: 'email', isLikely: true });
  expect(compare({})).toBeNull();
});
