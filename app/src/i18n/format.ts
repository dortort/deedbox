import type { Money } from '@deedbox/registry/fields.ts';
import { diffDays, today } from '../core/dates.ts';
import { locale } from './messages.ts';
import { PSEUDO_LOCALE, pseudo } from './pseudo.ts';

/** The person's own region where the browser names one: 'en' alone would show everyone US dates. */
function tag(): string {
  const chosen = locale.value;
  if (chosen === PSEUDO_LOCALE) return 'en';
  return navigator.languages?.find((l) => l === chosen || l.startsWith(`${chosen}-`)) ?? chosen;
}

function shown(text: string): string {
  return locale.value === PSEUDO_LOCALE ? pseudo(text) : text;
}

export function formatDate(date: string): string {
  const format = new Intl.DateTimeFormat(tag(), { dateStyle: 'medium', timeZone: 'UTC' });
  return shown(format.format(new Date(date)));
}

export function formatInstant(instant: string, timeStyle: 'short' | 'medium' = 'short'): string {
  const format = new Intl.DateTimeFormat(tag(), { dateStyle: 'medium', timeStyle });
  return shown(format.format(new Date(instant)));
}

export function formatMoney({ amount, currency }: Money): string {
  // The string goes in unparsed, because large amounts do not survive a float.
  const digits = amount as Intl.StringNumericLiteral;
  try {
    return shown(new Intl.NumberFormat(tag(), { style: 'currency', currency }).format(digits));
  } catch {
    // Another app may have written a code that is none. One such value must not stop a summary.
    const plain = new Intl.NumberFormat(tag(), { maximumFractionDigits: 20 }).format(digits);
    return shown(currency ? `${plain} ${currency}` : plain);
  }
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return shown(new Intl.NumberFormat(tag(), options).format(value));
}

const byteUnits = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const;

/** In the units of Google Drive, where 1 GB has 1024 MB. */
export function formatBytes(bytes: number): string {
  const step = bytes < 1024 ? 0 : Math.min(Math.floor(Math.log2(bytes) / 10), 4);
  return formatNumber(bytes / 1024 ** step, {
    style: 'unit',
    unit: byteUnits[step] ?? 'byte',
    unitDisplay: step === 0 ? 'long' : 'short',
    maximumFractionDigits: step > 1 ? 1 : 0,
  });
}

function inDays(days: number): [number, Intl.RelativeTimeFormatUnit] {
  const size = Math.abs(days);
  if (size < 14) return [days, 'day'];
  if (size < 60) return [Math.round(days / 7), 'week'];
  if (size < 730) return [Math.round(days / 30.44), 'month'];
  return [Math.round(days / 365.25), 'year'];
}

function sinceInstant(ms: number): [number, Intl.RelativeTimeFormatUnit] {
  const minutes = Math.round(ms / 60_000);
  if (minutes === 0) return [0, 'second'];
  if (Math.abs(minutes) < 60) return [minutes, 'minute'];
  const hours = Math.round(minutes / 60);
  return Math.abs(hours) < 24 ? [hours, 'hour'] : inDays(Math.round(hours / 24));
}

/** Takes a date or an instant. */
export function formatRelative(value: string, now: number): string {
  const isDay = !value.includes('T');
  const [amount, unit] = isDay
    ? inDays(diffDays(today(now), value))
    : sinceInstant(Date.parse(value) - now);
  return shown(new Intl.RelativeTimeFormat(tag(), { numeric: 'auto' }).format(amount, unit));
}
