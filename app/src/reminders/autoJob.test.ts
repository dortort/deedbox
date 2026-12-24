import { pageType } from '@deedbox/registry';
import { afterEach, describe, expect, it } from 'vitest';
import { fieldLock } from '../vault/fieldLock.ts';
import type { FieldValue, Register, Reminder } from '../vault/formats.ts';
import type { Page } from '../vault/model.ts';
import { autoChanges, ruleOf } from './autoJob.ts';

const at = <T>(v: T | null, day = 1): Register<T> => ({
  v,
  t: `2027-01-0${day}T00:00:00.000Z`,
  by: 'ann',
  ...(v === null && { del: true }),
});

const RENEWAL: Reminder = {
  title: 'Policy renewal',
  due: '2027-06-01',
  notify: ['P0D', 'P7D'],
  repeat: 'YEARLY',
  notes: '',
  auto: 'renewal',
};

function page(
  fields: Record<string, Register<FieldValue>>,
  reminders: Record<string, Register<Reminder>> = {},
  type = 'insurance.home',
): Page {
  const doc = { fields, reminders, reminderState: {} };
  return { id: 'house', type: pageType(type) ?? null, doc } as unknown as Page;
}
const changes = (of: Page) => autoChanges(of).map(({ id, reminder }) => [id, reminder]);

afterEach(() => {
  fieldLock.value = null;
});

describe('autoChanges', () => {
  it('a date that is added brings a reminder, which bears the time of the date', () => {
    const renewalDate = at('2027-06-01', 3);
    expect(autoChanges(page({ renewalDate }))).toEqual([
      { id: 'auto:renewal', reminder: RENEWAL, from: renewalDate },
    ]);
  });

  it('gives nothing to do when the reminder is there', () => {
    expect(
      changes(page({ renewalDate: at('2027-06-01') }, { 'auto:renewal': at(RENEWAL) })),
    ).toEqual([]);
    expect(changes(page({}))).toEqual([]);
  });

  it('a date that is changed moves the reminder, and what a person edited stays', () => {
    const edited: Reminder = {
      ...RENEWAL,
      title: 'Compare prices',
      notify: ['P7D'],
      repeat: 'NONE',
      notes: 'Ask Ann',
    };
    // Also when they edited it later than the date.
    const of = page({ renewalDate: at('2028-06-01', 2) }, { 'auto:renewal': at(edited, 3) });
    expect(changes(of)).toEqual([['auto:renewal', { ...edited, due: '2028-06-01' }]]);
  });

  it('a date that is cleared takes the reminder away, and brings it back when it returns', () => {
    const live = { 'auto:renewal': at(RENEWAL) };
    expect(changes(page({ renewalDate: at<string>(null, 2) }, live))).toEqual([
      ['auto:renewal', null],
    ]);
    const gone = { 'auto:renewal': at<Reminder>(null, 2) };
    expect(changes(page({ renewalDate: at<string>(null, 2) }, gone))).toEqual([]);
    expect(changes(page({ renewalDate: at('2027-06-01', 3) }, gone))).toEqual([
      ['auto:renewal', RENEWAL],
    ]);
  });

  it('leaves alone what it does not know or cannot read', () => {
    const own = { ...RENEWAL, auto: null };
    const later = { ...RENEWAL, auto: 'from-a-newer-build' };
    const reminders = { r1: at(own), 'auto:from-a-newer-build': at(later) };
    expect(changes(page({ renewalDate: at<string>(null) }, reminders))).toEqual([]);
    expect(changes({ ...page({}, { 'auto:renewal': at(RENEWAL) }), type: null })).toEqual([]);
    const sealed = { ...at<string>(null), del: undefined, e: { k: 'k', n: 'n', c: 'c' } };
    const locked = { renewalDate: sealed as unknown as Register<string> };
    expect(changes(page(locked, { 'auto:renewal': at(RENEWAL) }))).toEqual([]);
  });
});

it('a reminder follows a date only while the record has that date', () => {
  const dated = page({ renewalDate: at('2027-06-01') });
  expect(ruleOf(dated, RENEWAL)?.field).toBe('renewalDate');
  expect(ruleOf(dated, { auto: null })).toBeNull();
  expect(ruleOf(page({}), RENEWAL)).toBeNull();
  const retyped = page({ renewalDate: at('2027-06-01') }, {}, 'insurance.travel');
  expect(ruleOf(retyped, RENEWAL)).toBeNull();
});
