import type { FieldDef } from '@deedbox/registry';
import { registry } from '@deedbox/registry';
import { expect, it } from 'vitest';
import { formOf, readValue } from './promptValues.ts';

const def = (kind: FieldDef['kind'], more: Partial<FieldDef> = {}): FieldDef => ({
  key: 'it',
  label: 'It',
  kind,
  ...more,
});
const paid = def('select', {
  options: [
    { value: 'monthly', label: 'Monthly' },
    { value: 'yearly', label: 'Yearly' },
  ],
});

it.each([
  [def('text'), ' AXA ', 'AXA'],
  [def('text', { validator: 'iban' }), 'de89 3704 0044 0532 0130 00', 'DE89370400440532013000'],
  [def('multiline'), 'one\ntwo', 'one\ntwo'],
  [def('date'), '2027-02-28', '2027-02-28'],
  [def('date'), '28/02/2027', null],
  [def('money'), '1250.50 EUR', { amount: '1250.50', currency: 'EUR' }],
  [def('money'), '1,250 usd', { amount: '1250', currency: 'USD' }],
  [def('money'), '$1,250', null],
  [def('number'), '2,019', 2019],
  [def('percent'), '3.25', 3.25],
  [def('percent'), '325', null],
  [def('boolean'), 'True', true],
  [def('boolean'), 'perhaps', null],
  [paid, 'yearly', 'yearly'],
  [paid, 'weekly', null],
  [def('list'), 'Ann Lee\n\n Bo Lee ', ['Ann Lee', 'Bo Lee']],
  [def('country'), 'de', 'DE'],
  [def('email'), 'ann@Example.com', 'ann@example.com'],
  [def('phone'), '+44 20 7946 0000', '+44 20 7946 0000'],
  [def('url'), 'axa.example', 'https://axa.example/'],
  [
    def('address'),
    '1 High Street\nFlat 2; Leeds;; LS1 4AP; GB',
    {
      lines: ['1 High Street', 'Flat 2'],
      city: 'Leeds',
      region: '',
      postcode: 'LS1 4AP',
      country: 'GB',
    },
  ],
  [
    def('shares'),
    'Ann Lee = 50\nBo Lee',
    [
      { name: 'Ann Lee', percent: 50 },
      { name: 'Bo Lee', percent: null },
    ],
  ],
])('reads %j from %j', (field, text, expected) => {
  expect(readValue(field, text)).toEqual(expected);
});

it('describes every field of the registry, and the choices of a select', () => {
  const fields = registry.categories.flatMap(({ types }) => types.flatMap((type) => type.fields));
  for (const field of fields) expect(formOf(field)).toMatch(/\S/);
  expect(formOf(paid)).toBe('one of monthly, yearly');
});
