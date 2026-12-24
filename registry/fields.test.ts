import { describe, expect, it } from 'vitest';
import { normaliseField } from './fields.ts';
import type { FieldDef, FieldKind } from './index.ts';

const options = [{ value: 'single', label: 'Single' }];
const def = (kind: FieldKind, validator?: FieldDef['validator']): FieldDef => ({
  key: 'k',
  label: 'K',
  kind,
  ...(kind === 'select' && { options }),
  ...(validator && { validator }),
});

const address = { lines: [], city: '', region: '', postcode: '', country: '' };

const cases: [FieldKind, raw: unknown, stored: unknown][] = [
  ['text', '  two  words ', 'two  words'],
  ['text', '   ', null],
  ['text', 7, null],
  ['multiline', '\r\n  \r\n  Gate code\r\nthen left \n\n', '  Gate code\nthen left'],
  ['multiline', ' \n ', null],
  ['multiline', null, null],
  ['date', ' 2028-02-29 ', '2028-02-29'],
  ['date', '2027-02-29', null],
  ['date', '2027-13-01', null],
  ['date', '31/03/2027', null],
  ['money', { amount: ' 01250.50 ', currency: 'eur' }, { amount: '1250.50', currency: 'EUR' }],
  ['money', { amount: 12.5, currency: 'USD' }, { amount: '12.5', currency: 'USD' }],
  ['money', { amount: '-0', currency: 'USD' }, { amount: '-0', currency: 'USD' }],
  ['money', { amount: '1,250.50', currency: 'EUR' }, null],
  ['money', { amount: '5', currency: 'euro' }, null],
  ['money', { amount: '', currency: 'EUR' }, null],
  ['money', '5 EUR', null],
  ['number', ' 3.5 ', 3.5],
  ['number', 0, 0],
  ['number', -0, 0],
  ['number', '', null],
  ['number', 'three', null],
  ['number', Infinity, null],
  ['percent', '12.5', 12.5],
  ['percent', 101, null],
  ['percent', -1, null],
  ['boolean', false, false],
  ['boolean', 'yes', null],
  ['select', 'single', 'single'],
  ['select', 'Single', null],
  ['list', [' Bob', '', 'Rob ', 3], ['Bob', 'Rob']],
  ['list', [' '], null],
  ['list', 'Bob', null],
  ['country', ' de ', 'DE'],
  ['country', 'ZZ', null],
  [
    'address',
    { lines: [' 1 High St ', ''], city: ' York ', country: 'gb', floor: 2 },
    { ...address, lines: ['1 High St'], city: 'York', country: 'GB' },
  ],
  ['address', { ...address, country: 'nowhere' }, null],
  ['address', 'York', null],
  ['phone', ' +44 20 7946 0000 ', '+44 20 7946 0000'],
  ['email', ' Ann.B@Example.COM ', 'Ann.B@example.com'],
  ['email', 'ann', null],
  ['url', 'example.com', 'https://example.com/'],
  ['url', 'HTTP://Example.com/a', 'http://example.com/a'],
  ['url', 'example.com:8080/a', 'https://example.com:8080/a'],
  ['url', 'mailto:ann@example.com', 'mailto:ann@example.com'],
  ['url', 'javascript:alert(1)', null],
  ['url', 'ftp://example.com', null],
  ['url', 'nope nope', null],
  ['url', 'https://example.com/a b', 'https://example.com/a%20b'],
  ['url', '', null],
  [
    'shares',
    [
      { name: ' Ann ', percent: '60' },
      { name: '', pageId: 'p1', percent: 140 },
      { name: ' ' },
      'x',
    ],
    [
      { name: 'Ann', percent: 60 },
      { name: '', pageId: 'p1', percent: null },
    ],
  ],
  ['shares', [], null],
  ['shares', { name: 'Ann' }, null],
];

describe('normaliseField', () => {
  it.each(cases)('%s: %j is stored as %j, and stays so', (kind, raw, stored) => {
    const once = normaliseField(def(kind), raw);
    expect(once).toEqual(stored);
    expect(normaliseField(def(kind), once)).toEqual(stored);
  });

  it('stores the normal form of the validator, or what was typed when it does not fit', () => {
    const iban = def('text', 'iban');
    expect(normaliseField(iban, 'gb29 nwbk 6016 1331 9268 19')).toBe('GB29NWBK60161331926819');
    expect(normaliseField(iban, ' not one ')).toBe('not one');
    expect(normaliseField(iban, ' ')).toBeNull();
  });
});
