import { describe, expect, it } from 'vitest';
import { COUNTRIES } from './countries.ts';
import { normaliseField } from './fields.ts';
import { pageType } from './index.ts';
import type { FieldDef } from './index.ts';
import institutions from './institutions.json' with { type: 'json' };

const names = institutions.flatMap(({ name, aliases }) => [name, ...aliases]);
const field = (key: string) =>
  pageType('contacts.company')?.fields.find((def) => def.key === key) as FieldDef;

describe('the directory of institutions', () => {
  it('has a few hundred of them, by name', () => {
    expect(institutions.length).toBeGreaterThanOrEqual(300);
    const sorted = institutions.toSorted((a, b) =>
      a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1,
    );
    expect(institutions.map(({ name }) => name)).toEqual(sorted.map(({ name }) => name));
  });

  it('gives no name to two of them', () => {
    const seen = new Set<string>();
    const twice = names
      .map((name) => name.toLowerCase())
      .filter((name) => seen.size === seen.add(name).size);
    expect(twice).toEqual([]);
  });

  it('leaves out names that a letter also uses as a word', () => {
    const words =
      'apple discover ford guardian halifax lemonade orange principal progressive ring saga spectrum tim travelers vitality wise'.split(
        ' ',
      );
    expect(names.filter((name) => words.includes(name.toLowerCase()))).toEqual([]);
  });

  it.each(institutions)('$name fits a company record', (one) => {
    expect(COUNTRIES).toContain(one.country);
    expect(normaliseField(field('website'), one.website)).toBe(one.website);
    expect(one.website).toMatch(/^https:\/\//);
  });

  it.each(institutions.filter(({ phone }) => phone !== undefined))(
    '$name has a phone number in international form',
    ({ phone }) => {
      // Ten digits after +1, and elsewhere groups of digits, without the 0 dialled inside a country.
      expect(phone).toMatch(/^\+(?:1 [2-9]\d{2} [2-9]\d{2} \d{4}|[2-9]\d{0,2} [1-9]\d*( \d+)+)$/);
      expect(phone?.replaceAll(/\D/g, '')).toMatch(/^\d{8,15}$/);
      expect(normaliseField(field('phone'), phone)).toBe(phone);
    },
  );
});
