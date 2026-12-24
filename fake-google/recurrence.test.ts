import { describe, expect, it } from 'vitest';
import { occurrences } from './recurrence.ts';

const first = (start: string, rule: string, count: number) =>
  [...occurrences(start, `RRULE:${rule}`)].slice(0, count);

describe('occurrences', () => {
  it.each([
    ['FREQ=DAILY;INTERVAL=2;COUNT=2', ['2027-01-31', '2027-02-02']],
    ['FREQ=WEEKLY;UNTIL=20270207', ['2027-01-31', '2027-02-07']],
    ['FREQ=MONTHLY;INTERVAL=6;BYMONTHDAY=28,29,30,31;BYSETPOS=-1', ['2027-01-31', '2027-07-31']],
    ['FREQ=YEARLY;INTERVAL=10', ['2027-01-31', '2037-01-31']],
    ['FREQ=YEARLY;BYMONTH=2,1;BYMONTHDAY=28;COUNT=2', ['2027-02-28', '2028-01-28']],
  ])('%s', (rule, dates) => {
    expect(first('2027-01-31', rule, 2)).toEqual(dates);
  });

  it('ends a series without an end, and one that never matches', () => {
    expect(first('2027-01-31', 'FREQ=YEARLY', 100)).toHaveLength(26);
    expect(first('2027-01-31', 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30', 1)).toEqual([]);
  });

  it('refuses a broken rule and throws for a rule it does not model', () => {
    expect(() => first('2027-01-31', 'FREQ=MONTHLY;BYMONTHDAY=32', 1)).toThrow(
      expect.objectContaining({ code: 400 }),
    );
    expect(() => first('2027-01-31', 'FREQ=WEEKLY;BYDAY=MO', 1)).toThrow('BYDAY');
  });
});
