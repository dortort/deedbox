import type { Repeat } from '@deedbox/registry/fields.ts';
import { describe, expect, it } from 'vitest';
import { complete, isOverdue, isPressing, nextDue, reopen, whenOf } from './schedule.ts';

const state = (doneThrough: string | null) => ({ doneThrough, muted: false });

/** What is due after each time that somebody marks it as done on the day. */
function run(due: string, repeat: Repeat, times: number): (string | null)[] {
  const reminder = { due, repeat };
  const seen: (string | null)[] = [];
  let doneThrough: string | null = null;
  for (let i = 0; i < times; i++) {
    const next = nextDue(reminder, state(doneThrough));
    seen.push(next);
    if (next !== null) doneThrough = complete(reminder, state(doneThrough), next);
  }
  return seen;
}

describe('one after the other', () => {
  it.each<[Repeat, string, (string | null)[]]>([
    ['NONE', '2027-05-01', ['2027-05-01', null]],
    ['DAILY', '2027-02-28', ['2027-02-28', '2027-03-01', '2027-03-02']],
    ['WEEKLY', '2027-12-27', ['2027-12-27', '2028-01-03', '2028-01-10']],
    ['MONTHLY', '2027-12-29', ['2027-12-29', '2028-01-29', '2028-02-29', '2028-03-29']],
    ['MONTHLY', '2027-01-30', ['2027-01-30', '2027-02-28', '2027-03-30', '2027-04-30']],
    ['MONTHLY', '2027-01-31', ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']],
    [
      'YEARLY',
      '2028-02-29',
      ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29'],
    ],
  ])('%s from %s', (repeat, due, expected) => {
    expect(run(due, repeat, expected.length)).toEqual(expected);
  });
});

describe('complete', () => {
  it.each<[string, Repeat, string, string | null, string, string | null]>([
    ['ahead of the day covers that one', 'MONTHLY', '2027-03-10', null, '2027-03-01', '2027-03-10'],
    [
      'late covers everything until today',
      'MONTHLY',
      '2027-01-31',
      null,
      '2027-05-02',
      '2027-04-30',
    ],
    ['counts today', 'WEEKLY', '2027-01-04', '2027-01-04', '2027-01-25', '2027-01-25'],
    ['of a single day long ago', 'NONE', '2020-01-01', null, '2027-01-01', '2020-01-01'],
    [
      'of something that is done changes nothing',
      'NONE',
      '2027-01-01',
      '2027-01-01',
      '2027-02-01',
      '2027-01-01',
    ],
  ])('%s', (_, repeat, due, doneThrough, today, expected) => {
    expect(complete({ due, repeat }, state(doneThrough), today)).toBe(expected);
  });

  it('a date that moves on is open again', () => {
    expect(nextDue({ due: '2027-03-11', repeat: 'NONE' }, state('2027-03-11'))).toBeNull();
    expect(nextDue({ due: '2028-03-11', repeat: 'NONE' }, state('2027-03-11'))).toBe('2028-03-11');
  });
});

it.each<[Repeat, string, string | null]>([
  ['NONE', '2027-01-31', '2027-01-31'],
  ['MONTHLY', '2027-01-31', '2027-01-31'],
  ['MONTHLY', '2027-02-28', '2027-02-28'],
  ['DAILY', '2027-03-01', '2027-03-01'],
  // The date was changed after it was done.
  ['NONE', '2027-02-10', '2027-01-31'],
  ['WEEKLY', '2027-02-12', '2027-02-07'],
  ['MONTHLY', '2027-03-15', '2027-02-28'],
  ['YEARLY', '2029-01-30', '2028-01-31'],
  ['YEARLY', '2027-06-01', '2027-01-31'],
])('reopen gives back the last occurrence of %s, done on %s', (repeat, done, expected) => {
  const reminder = { due: '2027-01-31', repeat };
  expect(nextDue(reminder, state(reopen(reminder, state(done))))).toBe(expected);
});

it('reopen of what was never done changes nothing', () => {
  expect(reopen({ due: '2027-01-31', repeat: 'DAILY' }, undefined)).toBeNull();
});

it.each([
  ['2027-02-28', 'overdue', true],
  ['2027-03-01', 'week', false],
  ['2027-03-07', 'week', false],
  ['2027-03-08', 'month', false],
  ['2027-03-30', 'month', false],
  ['2027-03-31', 'later', false],
])('%s is %s on 1 March', (due, when, overdue) => {
  const reminder = { due, repeat: 'NONE' } as const;
  expect(whenOf(reminder, undefined, '2027-03-01')).toBe(when);
  expect(isOverdue(reminder, undefined, '2027-03-01')).toBe(overdue);
  expect(whenOf(reminder, state(due), '2027-03-01')).toBe('done');
  expect(isOverdue(reminder, state(due), '2027-03-01')).toBe(false);
});

it.each([
  [['P7D'], '2027-03-08', true],
  [['P7D'], '2027-03-09', false],
  [['P0D'], '2027-03-02', false],
  [['P0D'], '2027-03-01', true],
  [[], '2027-02-01', true],
] as const)('with %j, what is due on %s presses on 1 March: %s', (notify, due, expected) => {
  const reminder = { due, repeat: 'NONE' as const, notify: [...notify] };
  expect(isPressing(reminder, null, '2027-03-01')).toBe(expected);
  expect(isPressing(reminder, state(due), '2027-03-01')).toBe(false);
});
