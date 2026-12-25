import { expect, it } from 'vitest';
import { aliasOf, periodOf } from './rules.ts';

const now = new Date(2028, 1, 29, 15).getTime();
const since = '2028-01-05T10:00:00.000Z';

it('periodOf counts whole days of this device', () => {
  const at = (...date: [number, number, number]) => new Date(...date).getTime();
  expect(periodOf({ lookBack: { mode: 'years', years: 1 }, since }, now)).toEqual({
    after: at(2027, 1, 28),
    before: null,
  });
  expect(periodOf({ lookBack: { mode: 'years', years: 2 }, since }, now).after).toBe(
    at(2026, 1, 28),
  );
  const range = { mode: 'range' as const, from: '2026-03-01', to: '2026-12-31' };
  expect(periodOf({ lookBack: range, since }, now)).toEqual({
    after: at(2026, 2, 1),
    // The last day counts too.
    before: at(2027, 0, 1),
  });
  expect(periodOf({ lookBack: { mode: 'new' }, since }, now)).toEqual({
    after: Date.parse(since),
    before: null,
  });
});

it('aliasOf puts the addition before the @', () => {
  expect(aliasOf('sam.rivers@gmail.com', { suffix: 'deedbox-abc' })).toBe(
    'sam.rivers+deedbox-abc@gmail.com',
  );
});
