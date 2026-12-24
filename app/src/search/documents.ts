import { categoryOf, docType } from '@deedbox/registry';
import type { FieldDef } from '@deedbox/registry';
import { normaliseField } from '@deedbox/registry/fields.ts';
import type { Address, FieldValue, Money, Share } from '@deedbox/registry/fields.ts';
import { locale } from '../i18n/messages.ts';
import { live } from '../sync/registers.ts';
import type { Page, VaultFile } from '../vault/model.ts';

/** The words one record or file is found by. Nothing sensitive may ever get in here. */
export interface SearchDocument {
  id: string;
  title: string;
  type: string;
  details: string;
  keywords: string;
  notes: string;
  /** The record a file belongs to. */
  context: string;
}

function countryName(code: string): string {
  return new Intl.DisplayNames([locale.value, 'en'], { type: 'region' }).of(code) ?? code;
}

function textOf(def: FieldDef, value: FieldValue): string {
  switch (def.kind) {
    case 'text':
    case 'multiline':
    case 'email':
    case 'number':
    case 'percent':
      return typeof value === 'object' ? '' : String(value);
    case 'boolean':
      return '';
    case 'url':
      return (value as string).replace(/^\w+:/, '');
    case 'select':
      return def.options?.find((option) => option.value === value)?.label ?? '';
    case 'list':
      return (value as string[]).join(' ');
    case 'country':
      return countryName(value as string);
    case 'date': {
      const format = new Intl.DateTimeFormat(locale.value, { dateStyle: 'long', timeZone: 'UTC' });
      return format.format(new Date(value as string));
    }
    case 'phone':
      // Also in one piece, for whoever pastes a number without its spaces.
      return `${value as string} ${(value as string).replaceAll(/\D/g, '')}`;
    case 'money': {
      const { amount, currency } = value as Money;
      return `${amount} ${currency}`;
    }
    case 'address': {
      const { lines, city, region, postcode, country } = value as Address;
      return [...lines, city, region, postcode, country && countryName(country)].join(' ');
    }
    case 'shares':
      return (value as Share[]).map(({ name }) => name).join(' ');
  }
}

function fieldText({ doc, type }: Page): string[] {
  const fields = live(doc.fields);
  return (type?.fields ?? []).flatMap((def) => {
    const register = fields[def.key];
    if (!register || def.sensitive || register.sensitive || register.e) return [];
    const value = normaliseField(def, register.v);
    return value === null ? [] : [textOf(def, value)];
  });
}

export function pageDocument(page: Page): SearchDocument {
  const { doc, type, category, title, id } = page;
  const accounts = Object.values(live(doc.accounts)).flatMap(({ v }) => v ?? []);
  return {
    id: `page/${id}`,
    title,
    type: [type?.label, type?.group, categoryOf(category)?.label].join(' '),
    details: [
      ...fieldText(page),
      ...accounts.flatMap(({ name, serviceType }) => [name, serviceType]),
    ].join('\n'),
    keywords: '',
    notes: [doc.notes.v, ...accounts.map(({ notes }) => notes)].join('\n'),
    context: '',
  };
}

export function fileDocument(file: VaultFile, page: Page | undefined): SearchDocument {
  const { id, item, entry } = file;
  return {
    id: `file/${id}`,
    title: item.name,
    type: docType(entry?.docType ?? '')?.label ?? '',
    details: '',
    keywords: (entry?.keywords ?? []).join(' '),
    notes: entry?.summary ?? '',
    context: page?.title ?? '',
  };
}
