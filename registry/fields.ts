import { COUNTRIES } from './countries.ts';
import type { FieldDef } from './index.ts';
import { validate } from './validators.ts';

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

type Raw = Record<string, unknown>;

function isObject(raw: unknown): raw is Raw {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw);
}

function text(raw: unknown): string | null {
  return (typeof raw === 'string' && raw.trim()) || null;
}

function multiline(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const lines = raw.replaceAll(/\r\n?/g, '\n');
  return lines.replace(/^(?:[^\S\n]*\n)+/, '').trimEnd() || null;
}

function date(raw: unknown): string | null {
  const value = text(raw);
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(value);
  // Some engines roll 30 February over to March.
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value) ? value : null;
}

function number(raw: unknown): number | null {
  const value = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
  // Minus zero would not survive being written as JSON.
  return typeof value === 'number' && Number.isFinite(value) ? value + 0 : null;
}

function percent(raw: unknown): number | null {
  const value = number(raw);
  return value !== null && value >= 0 && value <= 100 ? value : null;
}

function list(raw: unknown): string[] | null {
  const items = Array.isArray(raw) ? raw.flatMap((item) => text(item) ?? []) : [];
  return items.length > 0 ? items : null;
}

function country(raw: unknown): string | null {
  const code = text(raw)?.toUpperCase();
  return code !== undefined && COUNTRIES.includes(code) ? code : null;
}

function money(raw: unknown): Money | null {
  if (!isObject(raw)) return null;
  const [, sign = '', whole = '', fraction = ''] =
    /^([+-]?)(\d+)(\.\d+)?$/.exec(String(raw['amount']).trim()) ?? [];
  const currency = text(raw['currency'])?.toUpperCase() ?? '';
  if (!whole || !/^[A-Z]{3}$/.test(currency)) return null;
  const amount = `${sign === '-' ? '-' : ''}${whole.replace(/^0+(?=\d)/, '')}${fraction}`;
  return { amount, currency };
}

function address(raw: unknown): Address | null {
  if (!isObject(raw)) return null;
  const part = (key: string) => text(raw[key]) ?? '';
  const value = {
    lines: list(raw['lines']) ?? [],
    city: part('city'),
    region: part('region'),
    postcode: part('postcode'),
    country: country(raw['country']) ?? '',
  };
  return Object.values(value).some((member) => member.length > 0) ? value : null;
}

function email(raw: unknown): string | null {
  const [, user, domain] = /^([^\s@]+)@([^\s@]+)$/.exec(text(raw) ?? '') ?? [];
  return user && domain ? `${user}@${domain.toLowerCase()}` : null;
}

function url(raw: unknown): string | null {
  const typed = text(raw);
  if (!typed) return null;
  // Browsers disagree on a space in the name of a site: Chromium makes it part of the name.
  if (/^(?:[a-z][a-z\d+.-]*:\/\/)?[^/?#]*\s/i.test(typed)) return null;
  const hasScheme = /^(?:[a-z][a-z\d+.-]*:\/\/|mailto:|tel:)/i.test(typed);
  try {
    const { protocol, href } = new URL(hasScheme ? typed : `https://${typed}`);
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(protocol) ? href : null;
  } catch {
    return null;
  }
}

function shares(raw: unknown): Share[] | null {
  const found = (Array.isArray(raw) ? raw : []).filter(isObject).flatMap((entry): Share[] => {
    const name = text(entry['name']) ?? '';
    const pageId = text(entry['pageId']);
    if (!name && !pageId) return [];
    return [{ name, ...(pageId && { pageId }), percent: percent(entry['percent']) }];
  });
  return found.length > 0 ? found : null;
}

/** The one form in which a value is stored. Null means empty, and so does what does not fit the kind. */
export function normaliseField(def: FieldDef, raw: unknown): FieldValue | null {
  switch (def.kind) {
    case 'text': {
      const typed = text(raw);
      return (typed && def.validator && validate(def.validator, typed).normal) ?? typed;
    }
    case 'phone':
      return text(raw);
    case 'multiline':
      return multiline(raw);
    case 'date':
      return date(raw);
    case 'money':
      return money(raw);
    case 'number':
      return number(raw);
    case 'percent':
      return percent(raw);
    case 'boolean':
      return typeof raw === 'boolean' ? raw : null;
    case 'select':
      return def.options?.find(({ value }) => value === raw)?.value ?? null;
    case 'list':
      return list(raw);
    case 'country':
      return country(raw);
    case 'address':
      return address(raw);
    case 'email':
      return email(raw);
    case 'url':
      return url(raw);
    case 'shares':
      return shares(raw);
  }
}
