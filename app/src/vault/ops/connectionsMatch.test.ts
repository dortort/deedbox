import { categoryOf, pageType } from '@deedbox/registry';
import { afterEach, describe, expect, it } from 'vitest';
import type { FieldValue, PageDoc, Register } from '../formats.ts';
import type { Page } from '../model.ts';
import { likelyLabel, nameKey, nameKeysOf, proposeConnections } from './connectionsMatch.ts';

const set = <T>(v: T): Register<T> => ({ v, t: '2027-01-01T00:00:00.000Z', by: 'ann' });
const pages = new Map<string, Page>();
afterEach(() => pages.clear());

function page(
  id: string,
  type: string,
  title: string,
  fields: Record<string, FieldValue> = {},
  doc: Partial<PageDoc> = {},
): Page {
  const made = {
    id,
    title,
    type: pageType(type) ?? null,
    category: categoryOf(type)?.id ?? '',
    doc: {
      archived: set(false),
      connections: {},
      fields: Object.fromEntries(Object.entries(fields).map(([key, v]) => [key, set(v)])),
      ...doc,
    },
  } as unknown as Page;
  pages.set(id, made);
  return made;
}

const proposed = (id: string) =>
  proposeConnections(pages, id).map(({ pageId, label }) => `${pageId}: ${label}`);

describe('nameKey', () => {
  it.each([
    ['Zoë  Müller', 'muller, ZOE'],
    ['Aviva plc', 'AVIVA'],
    ['O’Neil & Sons Co. Ltd.', "O'Neil Sons"],
    ['Rivers, Sam', 'Sam Rivers'],
  ])('takes %s and %s for the same', (a, b) => expect(nameKey(a)).toBe(nameKey(b)));

  it.each([
    ['Sam Rivers', 'Samuel Rivers'],
    ['Co', 'Ltd'],
    ['Bank of Kent', 'Bank of Essex'],
    ['山田 太郎', '山田 花子'],
  ])('keeps %s and %s apart', (a, b) => expect(nameKey(a)).not.toBe(nameKey(b)));

  it('is empty for what holds no name', () => expect(nameKey(' –. ')).toBe(''));
});

describe('proposeConnections', () => {
  it('finds a company by its title, from either side', () => {
    page('policy', 'insurance.home', 'House', { insurer: 'Aviva' });
    page('aviva', 'contacts.company', 'Aviva plc');
    page('other', 'contacts.company', 'Allianz');
    expect(proposed('policy')).toEqual(['aviva: Insurer']);
    expect(proposed('aviva')).toEqual(['policy: Insurer']);
    expect(proposed('other')).toEqual([]);
  });

  it('finds people by an alias or a legal name, and every one of a list', () => {
    page('wedding', 'family.marriage', 'Wedding', { spouses: ['Bob Rivers', 'Alexandra Moss'] });
    page('bob', 'family.person', 'Robert', { aliases: ['Bobby', 'Bob Rivers'] });
    page('alex', 'family.person', 'Alex', { legalName: 'Alexandra Moss' });
    page('kim', 'family.person', 'Kim');
    expect(proposed('wedding')).toEqual(['bob: Spouse', 'alex: Spouse']);
  });

  it('looks only at the type a rule names', () => {
    page('policy', 'insurance.home', 'House', { insurer: 'Sam Rivers' });
    page('sam', 'family.person', 'Sam Rivers');
    expect(proposed('policy')).toEqual([]);
  });

  it('leaves out what is connected, what somebody has disconnected and what is archived', () => {
    page('policy', 'insurance.home', 'House', { insurer: 'Aviva', policyholder: 'Sam Rivers' });
    const removed = { v: null, t: '2027-01-02T00:00:00.000Z', by: 'ann', del: true as const };
    page('a', 'contacts.company', 'Aviva', {}, { connections: { policy: removed } });
    page('b', 'contacts.company', 'Aviva', {}, { connections: { policy: set({ auto: false }) } });
    page('c', 'contacts.company', 'Aviva', {}, { archived: set(true) });
    page('sam', 'family.person', 'Sam Rivers');
    expect(proposed('policy')).toEqual(['sam: Policyholder']);
  });

  it('does without values that are sealed, of another kind or missing', () => {
    const sealed = { v: null, t: '', by: '', e: { k: 'k', n: 'n', c: 'c' } };
    page('policy', 'insurance.home', 'House', {}, { fields: { insurer: sealed } });
    page('aviva', 'contacts.company', 'Aviva', { aliases: 7 });
    expect(nameKeysOf(pages.get('aviva') as Page)).toEqual(new Set(['aviva']));
    expect(proposed('policy')).toEqual([]);
    expect(proposed('gone')).toEqual([]);
  });
});

describe('likelyLabel', () => {
  it('is what a field says, or the only thing it can be', () => {
    const car = page('car', 'insurance.vehicle', 'Car', { drivers: ['Kim'] });
    const kim = page('kim', 'family.person', 'Kim');
    const sam = page('sam', 'family.person', 'Sam');
    const aviva = page('aviva', 'contacts.company', 'Aviva');
    expect(likelyLabel(car, kim)).toBe('Driver');
    expect(likelyLabel(kim, car)).toBe('Driver');
    expect(likelyLabel(car, sam)).toBeUndefined();
    expect(likelyLabel(aviva, car)).toBe('Insurer');
    expect(likelyLabel(kim, sam)).toBeUndefined();
  });
});
