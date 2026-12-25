import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  formatBytes,
  formatDate,
  formatInstant,
  formatMoney,
  formatNumber,
  formatRelative,
} from './format.ts';
import { setLocale } from './messages.ts';

vi.mock('../core/dates.ts', () => ({
  today: (now: number) => new Date(now).toISOString().slice(0, 10),
  diffDays: (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000,
}));

beforeEach(() => vi.stubGlobal('navigator', { languages: ['en-US'] }));

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await setLocale('en');
});

const now = Date.parse('2026-12-24T12:00:00.000Z');

it('shows a date as that day in every time zone', () => {
  vi.stubEnv('TZ', 'America/Los_Angeles');
  expect(formatDate('2027-03-31')).toBe('Mar 31, 2027');
});

it('follows the region of the browser', () => {
  vi.stubGlobal('navigator', { languages: ['de-DE', 'en-GB'] });
  expect(formatDate('2027-03-31')).toBe('31 Mar 2027');
});

it('shows an instant in local time', () => {
  vi.stubEnv('TZ', 'Europe/Berlin');
  expect(formatInstant('2026-12-24T12:00:00.000Z').replace(/\s/g, ' ')).toBe(
    'Dec 24, 2026, 1:00 PM',
  );
  expect(formatInstant('2026-12-24T12:00:07.000Z', 'medium').replace(/\s/g, ' ')).toBe(
    'Dec 24, 2026, 1:00:07 PM',
  );
});

it('keeps every digit of an amount and the decimals of its currency', () => {
  expect(formatMoney({ amount: '12345678901234567.89', currency: 'EUR' })).toBe(
    '€12,345,678,901,234,567.89',
  );
  expect(formatMoney({ amount: '1500', currency: 'JPY' })).toBe('¥1,500');
});

it.each([
  ['EURO', '1,234.75 EURO'],
  ['€', '1,234.75 €'],
  ['', '1,234.75'],
  [undefined, '1,234.75'],
])('shows an amount with the stored currency %j, which Intl does not take', (currency, text) => {
  expect(formatMoney({ amount: '1234.75', currency: currency as string })).toBe(text);
});

it('formats numbers with options', () => {
  expect(formatNumber(1234.5)).toBe('1,234.5');
  expect(formatNumber(0.25, { style: 'percent' })).toBe('25%');
});

it.each([
  [0, '0 bytes'],
  [1, '1 byte'],
  [1023, '1,023 bytes'],
  [1024, '1 kB'],
  [2.45 * 1024 ** 2, '2.5 MB'],
  [5 * 1024 ** 3, '5 GB'],
  [5000 * 1024 ** 4, '5,000 TB'],
])('shows %d bytes as %s', (bytes, text) => {
  expect(formatBytes(bytes)).toBe(text);
});

it.each([
  ['2026-12-24', 'today'],
  ['2026-12-25', 'tomorrow'],
  ['2026-12-14', '10 days ago'],
  ['2027-01-21', 'in 4 weeks'],
  ['2027-06-24', 'in 6 months'],
  ['2036-12-24', 'in 10 years'],
  ['2026-12-24T12:00:10.000Z', 'now'],
  ['2026-12-24T11:15:00.000Z', '45 minutes ago'],
  ['2026-12-24T07:00:00.000Z', '5 hours ago'],
  ['2026-12-21T12:00:00.000Z', '3 days ago'],
])('describes %s as %s', (value, text) => {
  expect(formatRelative(value, now)).toBe(text);
});

it('brackets formatted values in the pseudo-locale', async () => {
  vi.stubEnv('VITE_PSEUDO', 'on');
  await setLocale('en-XA');
  expect(formatDate('2027-03-31')).toBe('[Már 31, 2027]');
});
