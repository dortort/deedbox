import { pageType } from '@deedbox/registry';
import { afterEach, describe, expect, it } from 'vitest';
import { testFieldLock } from '../../test/fieldLock.ts';
import { LockedFields } from '../core/errors.ts';
import { fieldLock } from '../vault/fieldLock.ts';
import type { FieldValue, PageDoc, Register } from '../vault/formats.ts';
import type { Page, VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import {
  buildPlan,
  compareWith,
  derivedId,
  fieldsFor,
  fileName,
  LEFT_OUT,
  openField,
  subjectOf,
} from './plan.ts';
import { decision, field, suggestion } from './testing.ts';

afterEach(() => {
  fieldLock.value = null;
});

const register = (rest: Partial<Register<FieldValue>>): Register<FieldValue> => ({
  v: null,
  t: '2027-01-01T00:00:00.000Z',
  by: 'ann',
  ...rest,
});
const pageWith = (fields: PageDoc['fields']) => ({ id: 'car', doc: { fields } }) as unknown as Page;

describe('what a document says next to what a record has', () => {
  it('fills an empty field, and one that somebody has cleared', () => {
    const said = field('renewalDate', '2028-03-11');
    expect(compareWith(pageWith({}), said)).toEqual({ state: 'new' });
    const cleared = pageWith({ renewalDate: register({ del: true }) });
    expect(compareWith(cleared, said)).toEqual({ state: 'new' });
    expect(compareWith(undefined, said)).toEqual({ state: 'new' });
  });

  it('knows an equal value however its members are ordered', () => {
    const page = pageWith({ premium: register({ v: { currency: 'GBP', amount: '486.20' } }) });
    const said = field('premium', { amount: '486.20', currency: 'GBP' });
    expect(compareWith(page, said)).toEqual({ state: 'same' });
  });

  it('leaves the choice between two values to a person', () => {
    const page = pageWith({ renewalDate: register({ v: '2027-03-11' }) });
    expect(compareWith(page, field('renewalDate', '2028-03-11'))).toEqual({
      state: 'differs',
      current: '2027-03-11',
    });
  });

  it('cannot tell while the value is sealed, and can once the lock is open', async () => {
    const lock = testFieldLock();
    const e = await lock.seal('car', 'policyNumber', 'HM-7731902');
    const page = pageWith({ policyNumber: register({ e, sensitive: true }) });
    const said = field('policyNumber', 'HM-7731902', { sensitive: true });
    expect(compareWith(page, said)).toEqual({ state: 'locked' });
    fieldLock.value = lock;
    await expect.poll(() => compareWith(page, said)).toEqual({ state: 'same' });
  });
});

it('keeps the fields that a type of record has, with values that fit', () => {
  const type = pageType('insurance.vehicle');
  const sealed = field('policyNumber', null, { e: { k: '1', n: '2', c: '3' } });
  const left = field('vin', null, { warning: LEFT_OUT });
  const said = [
    field('renewalDate', '2028-03-11'),
    field('startDate', 'some day'),
    field('passportNumber', '533401372'),
    sealed,
    left,
  ];
  expect(fieldsFor(type, said)).toEqual([said[0], sealed, left]);
  expect(fieldsFor(undefined, said)).toEqual([]);
});

it.each([
  ['Car insurance 2027', 'scan.pdf', 'Car insurance 2027.pdf'],
  ['Car insurance.PDF', 'scan.pdf', 'Car insurance.PDF'],
  ['  ', 'scan.pdf', 'scan.pdf'],
  ['Notes', 'README', 'Notes'],
])('names a file %j that was %j', (title, name, expected) => {
  expect(fileName(title, { item: { name } } as VaultFile)).toBe(expected);
});

it.each([
  [
    suggestion({ pageType: 'family.person', fields: [field('legalName', 'Sam Rivers')] }),
    'Sam Rivers',
  ],
  [suggestion({ pageType: 'insurance.home', fields: [field('insurer', 'Aviva')] }), 'Aviva'],
  [suggestion({ pageType: 'insurance.home', institution: 'Allianz' }), 'Allianz'],
  [suggestion(), null],
])('finds what a new record is about', (said, expected) => {
  expect(subjectOf(said)).toBe(expected);
});

describe('the plan for an item', () => {
  let asked = 0;
  const vault = (isLocked = false) =>
    ({
      app: {
        drive: { ids: async (n: number) => Array.from({ length: n }, () => `id-${(asked += 1)}`) },
      },
      model: { locked: { peek: () => isLocked } },
    }) as unknown as OpenVault;
  const ids = { fileId: 'scan', extractionId: 'extraction' };

  it('has the IDs of everything it will make', async () => {
    asked = 0;
    const place = { create: { type: 'insurance.vehicle', title: 'Volvo' }, slot: 'policy' };
    const plan = await buildPlan(vault(), ids, decision({ place, company: 'Allianz' }));
    const id = await derivedId('extraction');
    expect(plan).toMatchObject({
      page: { id, create: { ...place.create, itemIds: { folder: 'id-1', record: 'id-2' } } },
      dest: { to: 'page', pageId: id, slot: 'policy' },
      company: { name: 'Allianz', itemIds: { folder: 'id-3', record: 'id-4' } },
    });
    expect(plan.company?.id).not.toBe(id);
  });

  it('is the same record for everybody who accepts the item', async () => {
    const place = (title: string) => ({ create: { type: 'insurance.vehicle', title } });
    const mine = await buildPlan(vault(), ids, decision({ place: place('Volvo') }));
    const theirs = await buildPlan(vault(), ids, decision({ place: place('Our car') }));
    expect(mine.page.id).toBe(theirs.page.id);
    const other = { ...ids, extractionId: 'other' };
    const next = await buildPlan(vault(), other, decision({ place: place('Volvo') }));
    expect(next.page.id).not.toBe(mine.page.id);
  });

  it('makes nothing for a record that exists', async () => {
    const place = { to: 'page', pageId: 'car', folderId: 'letters' } as const;
    const plan = await buildPlan(vault(), ids, decision({ place }));
    expect(plan.page).toEqual({ id: 'car', create: null });
    expect(plan.dest).toEqual(place);
    expect(plan).not.toHaveProperty('company');
    expect(plan).not.toHaveProperty('leave');
  });

  it('seals what is sensitive while locked fields are on', async () => {
    const place = { to: 'page', pageId: 'car' } as const;
    const number = field('policyNumber', 'HM-7731902', { sensitive: true });
    const date = field('renewalDate', '2028-03-11');
    const said = decision({ place, fields: [number, date] });
    await expect(buildPlan(vault(true), ids, said)).rejects.toThrow(LockedFields);
    fieldLock.value = testFieldLock();
    const { fields } = await buildPlan(vault(true), ids, said);
    expect(fields).toEqual([
      expect.objectContaining({ key: 'policyNumber', value: null, quote: null }),
      date,
    ]);
    const [sealed] = fields;
    expect(sealed && (await openField('scan', sealed))).toEqual(number);
    fieldLock.value = null;
    expect(sealed && (await openField('scan', sealed))).toBeNull();
  });
});
