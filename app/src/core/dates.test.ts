import { describe, expect, it } from 'vitest';
import { addDays, addMonths, diffDays, isDate, nextOccurrence, today } from './dates.ts';

it.each([
  ['2027-03-31', true],
  ['2028-02-29', true],
  ['2100-02-29', false],
  ['2000-02-29', true],
  ['2027-02-29', false],
  ['2027-04-31', false],
  ['2027-13-01', false],
  ['2027-00-10', false],
  ['2027-01-00', false],
  ['2027-1-01', false],
  ['2027-01-01T00:00', false],
])('isDate(%s) is %s', (value, expected) => {
  expect(isDate(value)).toBe(expected);
});

it('today is the local calendar day', () => {
  expect(today(new Date(2027, 0, 5, 23, 59).getTime())).toBe('2027-01-05');
  expect(today(new Date(2027, 0, 6, 0, 0).getTime())).toBe('2027-01-06');
});

it('adds and compares days across months, leap days and clock changes', () => {
  expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  expect(addDays('2027-03-27', 2)).toBe('2027-03-29');
  expect(diffDays('2027-03-27', '2027-03-29')).toBe(2);
  expect(diffDays('2027-01-02', '2027-01-01')).toBe(-1);
});

it('clamps a month step to the end of a shorter month', () => {
  expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
  expect(addMonths('2027-12-15', 1)).toBe('2028-01-15');
  expect(addMonths('2027-01-15', -1)).toBe('2026-12-15');
  expect(addMonths('2028-02-29', 12)).toBe('2029-02-28');
});

describe('nextOccurrence', () => {
  it.each([
    ['nothing done yet', '2027-01-10', 'MONTHLY', null, '2027-01-10'],
    ['due moved past what was done', '2027-05-10', 'NONE', '2027-01-10', '2027-05-10'],
    ['a single date that is done', '2027-01-10', 'NONE', '2027-01-10', null],
    ['daily', '2027-01-10', 'DAILY', '2027-02-28', '2027-03-01'],
    ['weekly on the day', '2027-01-04', 'WEEKLY', '2027-01-11', '2027-01-18'],
    ['weekly between', '2027-01-04', 'WEEKLY', '2027-01-13', '2027-01-18'],
    ['monthly into a short month', '2027-01-31', 'MONTHLY', '2027-01-31', '2027-02-28'],
    ['monthly out of a short month', '2027-01-31', 'MONTHLY', '2027-02-28', '2027-03-31'],
    ['monthly before the day', '2027-01-20', 'MONTHLY', '2027-03-05', '2027-03-20'],
    ['yearly', '2027-06-01', 'YEARLY', '2030-01-01', '2030-06-01'],
    ['leap day in a common year', '2028-02-29', 'YEARLY', '2028-02-29', '2029-02-28'],
    ['leap day in the next leap year', '2028-02-29', 'YEARLY', '2031-02-28', '2032-02-29'],
  ] as const)('%s', (_name, due, repeat, after, expected) => {
    expect(nextOccurrence(due, repeat, after)).toBe(expected);
  });
});
