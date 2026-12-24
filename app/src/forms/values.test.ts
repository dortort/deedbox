import type { FieldDef, FieldKind } from '@deedbox/registry';
import { pageType } from '@deedbox/registry';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FieldValue, PageDoc } from '../vault/formats.ts';
import { regionCurrency } from './currencies.ts';
import { addressLines, countryChoices, currencyChoices } from './names.ts';
import {
  fieldLabel,
  fieldsOf,
  inputText,
  parseInput,
  parseMoney,
  valueLines,
  valueText,
} from './values.ts';

beforeEach(() => vi.stubGlobal('navigator', { languages: ['en-GB'] }));

const field = (kind: FieldKind, rest: Partial<FieldDef> = {}): FieldDef => ({
  key: 'x',
  label: 'X',
  kind,
  ...rest,
});
const options = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
];
const address = {
  lines: ['12 Mill Lane'],
  city: 'Oxford',
  region: '',
  postcode: 'OX1 2AB',
  country: 'GB',
};

describe('a value of each kind', () => {
  it.each<[FieldDef, FieldValue, string]>([
    [field('text'), 'Acme', 'Acme'],
    [field('multiline'), 'a\nb', 'a\nb'],
    [field('date'), '2027-03-31', '31 Mar 2027'],
    [field('money'), { amount: '1250.50', currency: 'EUR' }, '€1,250.50'],
    [field('number'), 1250.5, '1,250.5'],
    [field('percent'), 12.5, '12.5%'],
    [field('boolean'), true, 'Yes'],
    [field('boolean'), false, 'No'],
    [field('select', { options }), 'yearly', 'Yearly'],
    [field('list'), ['Bob', 'Rob'], 'Bob, Rob'],
    [field('country'), 'DE', 'Germany'],
    [field('country'), 'England', 'England'],
    [field('address'), address, '12 Mill Lane, Oxford, OX1 2AB, United Kingdom'],
    [field('phone'), '+44 20 7946 0000', '+44 20 7946 0000'],
    [field('email'), 'ann@example.com', 'ann@example.com'],
    [field('url'), 'https://example.com/', 'https://example.com/'],
    [
      field('shares'),
      [
        { name: 'Ann', percent: 50 },
        { name: 'Bob', percent: null },
      ],
      'Ann (50%), Bob',
    ],
  ])('$kind reads as text', (def, value, expected) => {
    expect(valueText(def, value)).toBe(expected);
  });

  it.each<[FieldDef, FieldValue, string]>([
    [field('text'), 'Acme', 'Acme'],
    [field('number'), 1250.5, '1250.5'],
    [field('percent'), 12.5, '12.5'],
    [field('boolean'), false, 'no'],
    [field('select', { options }), 'yearly', 'yearly'],
    [field('list'), ['Bob', 'Rob'], 'Bob\nRob'],
    [field('date'), '2027-03-31', '2027-03-31'],
  ])('$kind survives being edited', (def, value, typed) => {
    expect(inputText(def, value)).toBe(typed);
    expect(parseInput(def, typed)).toEqual({ value });
  });

  it('an empty control means no value', () => {
    expect(inputText(field('text'), null)).toBe('');
    expect(parseInput(field('number'), ' ')).toEqual({ value: null });
    expect(parseMoney('', 'EUR')).toEqual({ value: null });
  });

  it.each<[FieldKind, string, string]>([
    ['number', 'ten', 'notNumber'],
    ['number', '1e5', 'notNumber'],
    ['percent', '120', 'notPercent'],
    ['email', 'ann', 'notEmail'],
    ['url', 'not a site', 'notUrl'],
    ['date', '2027-02-30', 'notValue'],
  ])('%s refuses %s', (kind, typed, problem) => {
    expect(parseInput(field(kind), typed)).toEqual({ problem });
  });

  it('takes what people add to numbers and addresses', () => {
    expect(parseInput(field('percent'), '12.5 %')).toEqual({ value: 12.5 });
    expect(parseInput(field('url'), 'example.com')).toEqual({ value: 'https://example.com/' });
    expect(parseMoney('$1,250', 'USD')).toEqual({ value: { amount: '1250', currency: 'USD' } });
    expect(parseMoney('lots', 'USD')).toEqual({ problem: 'notNumber' });
  });
});

describe('a value that does not fit its field', () => {
  it('is shown as it is, and its control starts empty', () => {
    expect(valueText(field('date'), 'last spring')).toBe('last spring');
    expect(valueText(field('text'), { amount: '5', currency: 'EUR' })).toBe('€5.00');
    expect(valueText(field('select', { options }), 'weekly')).toBe('weekly');
    expect(valueText(field('money'), 5)).toBe('5');
    expect(valueText(field('money'), true)).toBe('Yes');
    expect(valueText(field('text'), ['a', 'b'])).toBe('a, b');
    expect(valueText(field('text'), [{ name: 'Ann', percent: 5 }])).toBe('Ann (5%)');
    expect(valueLines(field('text'), address)).toHaveLength(4);
    expect(inputText(field('date'), 'last spring')).toBe('');
  });
});

describe('fieldsOf', () => {
  const at = { t: '2027', by: 'ann' };
  const fields = {
    species: { v: 'dog', ...at },
    policyNumber: { v: 'P-1', ...at, sensitive: true },
    premium: { v: { amount: '5', currency: 'EUR' }, ...at },
    passportNumber: { v: null, ...at, sensitive: true, e: { k: 'k', n: 'n', c: 'c' } },
    gateCode: { v: 'a\nb', ...at },
    insurer: { v: null, ...at, del: true },
  } as unknown as PageDoc['fields'];

  it('after a change of type every value still has a place', () => {
    const { declared, other } = fieldsOf(pageType('family.pet') ?? null, { fields });
    expect(declared.map(({ key }) => key)).toContain('species');
    expect(other.map(({ key, label, kind, sensitive }) => [key, label, kind, sensitive])).toEqual([
      ['policyNumber', 'Policy number', 'text', true],
      ['premium', 'Premium', 'money', undefined],
      ['passportNumber', 'Passport number', 'text', true],
      ['gateCode', 'Gate code', 'multiline', undefined],
    ]);
  });

  it('covers what is stored as sensitive, also where its type does not', () => {
    const { declared } = fieldsOf(pageType('insurance.home') ?? null, {
      fields: {
        insurer: { v: 'Acme', ...at, sensitive: true },
        renewalDate: { v: null, ...at, e: { k: 'k', n: 'n', c: 'c' } },
        premium: { v: null, ...at, sensitive: true, del: true },
      } as unknown as PageDoc['fields'],
    });
    const covered = declared.filter(({ sensitive }) => sensitive).map(({ key }) => key);
    expect(covered.toSorted()).toEqual(['insurer', 'policyNumber', 'renewalDate']);
  });

  it('a type this build does not know shows all of them', () => {
    const { declared, other } = fieldsOf(null, { fields });
    expect(declared).toEqual([]);
    expect(other).toHaveLength(5);
  });
});

it('names a field by its type first', () => {
  const type = pageType('insurance.renters') ?? null;
  expect(fieldLabel('propertyAddress', type)).toBe('Insured address');
  expect(fieldLabel('insurer')).toBe('Insurer');
  expect(fieldLabel('someThing_new')).toBe('Some thing new');
});

it('writes an address as its country does', () => {
  const at = (country: string, region = '') =>
    addressLines({ lines: [], city: 'Town', region, postcode: '123', country });
  expect(at('US', 'CA')).toEqual(['Town, CA 123', 'United States']);
  expect(at('DE')).toEqual(['123 Town', 'Germany']);
  expect(at('GB', 'Kent')).toEqual(['Town', 'Kent', '123', 'United Kingdom']);
  expect(at('')).toEqual(['Town, 123']);
});

it('offers every country and currency by name', () => {
  const countries = countryChoices().map(({ label }) => label);
  expect(countries).toHaveLength(249);
  expect(countries.indexOf('France')).toBeLessThan(countries.indexOf('Germany'));
  expect(currencyChoices()).toContainEqual({ value: 'EUR', label: 'EUR', hint: 'Euro' });
  expect(countryChoices()).toBe(countryChoices());
});

it('guesses a currency from the languages of the browser', () => {
  expect(regionCurrency(['fr-FR'])).toBe('EUR');
  expect(regionCurrency(['en', 'en-AU'])).toBe('AUD');
  expect(regionCurrency(['en'])).toBe('USD');
  expect(regionCurrency()).toBe('GBP');
});
