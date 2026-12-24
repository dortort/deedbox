import type { FieldDef } from './index.ts';

export type Repeat = 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export type FieldValue = string | number | boolean | string[] | Money | Address | Share[];

export interface Money {
  amount: string;
  currency: string;
}

export interface Address {
  lines: string[];
  city: string;
  region: string;
  postcode: string;
  country: string;
}

export interface Share {
  name: string;
  pageId?: string;
  percent: number | null;
}

export function normaliseField(def: FieldDef, raw: unknown): FieldValue | null {
  throw new Error('not implemented');
}
