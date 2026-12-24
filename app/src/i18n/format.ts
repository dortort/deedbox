import type { Money } from '@deedbox/registry/fields.ts';

export function formatDate(date: string): string {
  throw new Error('not implemented');
}

export function formatInstant(instant: string): string {
  throw new Error('not implemented');
}

export function formatMoney(money: Money): string {
  throw new Error('not implemented');
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  throw new Error('not implemented');
}

export function formatBytes(bytes: number): string {
  throw new Error('not implemented');
}

/** Takes a date or an instant. */
export function formatRelative(value: string, now: number): string {
  throw new Error('not implemented');
}
