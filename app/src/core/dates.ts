import type { Repeat } from '@deedbox/registry/fields.ts';

const DAY = 86_400_000;

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

function parts(date: string): [year: number, month: number, day: number] {
  return [Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))];
}

function daysIn(year: number, month: number): number {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  if (month === 2) return leap ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = parts(value);
  return month >= 1 && month <= 12 && day >= 1 && day <= daysIn(year, month);
}

/** The calendar day in this device's time zone. */
export function today(now: number): string {
  const local = new Date(now);
  return `${pad(local.getFullYear(), 4)}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`;
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
}

/** The same day of the month, or the last day of a shorter month. */
export function addMonths(date: string, months: number): string {
  const [year, month, day] = parts(date);
  const total = year * 12 + month - 1 + months;
  const toYear = Math.floor(total / 12);
  const toMonth = (total % 12) + 1;
  return `${pad(toYear, 4)}-${pad(toMonth)}-${pad(Math.min(day, daysIn(toYear, toMonth)))}`;
}

export function diffDays(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY);
}

function monthsApart(from: string, to: string): number {
  const [fromYear, fromMonth] = parts(from);
  const [toYear, toMonth] = parts(to);
  return (toYear - fromYear) * 12 + toMonth - fromMonth;
}

/** First occurrence later than `after`, or `due` itself when `after` is null. */
export function nextOccurrence(due: string, repeat: Repeat, after: string | null): string | null {
  if (after === null || after < due) return due;
  switch (repeat) {
    case 'NONE':
      return null;
    case 'DAILY':
      return addDays(after, 1);
    case 'WEEKLY':
      return addDays(due, (Math.floor(diffDays(due, after) / 7) + 1) * 7);
    case 'MONTHLY':
    case 'YEARLY': {
      const step = repeat === 'MONTHLY' ? 1 : 12;
      const reached = Math.floor(monthsApart(due, after) / step) * step;
      // Counted from `due` each time, so a clamped month end does not shorten the ones after it.
      const next = addMonths(due, reached);
      return next > after ? next : addMonths(due, reached + step);
    }
  }
}
