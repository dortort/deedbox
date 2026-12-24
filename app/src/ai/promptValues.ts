import { normaliseField } from '@deedbox/registry/fields.ts';
import type { FieldValue } from '@deedbox/registry/fields.ts';
import type { FieldDef } from '@deedbox/registry';

/** How a model writes a value of each kind, because one schema for all fields knows only text. */
const FORMS: Record<FieldDef['kind'], string> = {
  text: 'text',
  multiline: 'text, may have several lines',
  date: 'YYYY-MM-DD',
  money: 'amount and currency code, like 1250.50 EUR',
  number: 'a plain number',
  percent: 'a number from 0 to 100 without the sign',
  boolean: 'true or false',
  select: 'one of',
  list: 'one entry per line',
  country: 'two-letter country code',
  address: 'street; city; region; postcode; two-letter country code. Keep all four semicolons',
  phone: 'phone number',
  email: 'email address',
  url: 'web address',
  shares: 'one owner per line, like Ann Lee = 50',
};

export function formOf({ kind, options = [] }: FieldDef): string {
  return [FORMS[kind], options.map(({ value }) => value).join(', ')].filter(Boolean).join(' ');
}

const lines = (text: string) => text.split('\n').map((line) => line.trim());

function rawOf({ kind }: FieldDef, text: string): unknown {
  switch (kind) {
    case 'money': {
      const [, amount = '', currency] =
        /^([+-]?\d[\d,]*(?:\.\d+)?)\s*([a-z]{3})$/i.exec(text) ?? [];
      return { amount: amount.replaceAll(',', ''), currency };
    }
    case 'boolean':
      return { true: true, false: false }[text.toLowerCase()];
    case 'list':
      return lines(text);
    case 'address': {
      const [street = '', city, region, postcode, country] = text.split(';');
      return { lines: lines(street), city, region, postcode, country };
    }
    case 'shares':
      return lines(text).map((line) => {
        const [, name = line, percent] = /^(.*?)\s*=\s*([\d.]+)\s*%?$/.exec(line) ?? [];
        return { name, percent };
      });
    case 'number':
    case 'percent':
      return text.replaceAll(',', '');
    case 'text':
    case 'multiline':
    case 'date':
    case 'select':
    case 'country':
    case 'phone':
    case 'email':
    case 'url':
      return text;
  }
}

/** Null for what does not have the form that was asked for. */
export function readValue(def: FieldDef, text: string): FieldValue | null {
  return normaliseField(def, rawOf(def, text.trim()));
}
