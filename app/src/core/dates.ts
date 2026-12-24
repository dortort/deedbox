import type { Repeat } from '@deedbox/registry/fields.ts';

export function isDate(value: string): boolean {
  throw new Error('not implemented');
}

export function today(now: number): string {
  throw new Error('not implemented');
}

export function addDays(date: string, days: number): string {
  throw new Error('not implemented');
}

export function addMonths(date: string, months: number): string {
  throw new Error('not implemented');
}

export function diffDays(from: string, to: string): number {
  throw new Error('not implemented');
}

/** First occurrence later than `after`, or `due` itself when `after` is null. */
export function nextOccurrence(due: string, repeat: Repeat, after: string | null): string | null {
  throw new Error('not implemented');
}
