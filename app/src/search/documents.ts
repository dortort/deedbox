import { computed } from '@preact/signals';
import { categoryOf, docType } from '@deedbox/registry';
import type { FieldDef } from '@deedbox/registry';
import { normaliseField } from '@deedbox/registry/fields.ts';
import type { Address, FieldValue, Money, Share } from '@deedbox/registry/fields.ts';
import { countryName } from '../forms/names.ts';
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

/** Making one takes far longer than using it, and a list asks for many. */
const longDate = computed(
  () => new Intl.DateTimeFormat(locale.value, { dateStyle: 'long', timeZone: 'UTC' }),
);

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
    case 'date':
      return longDate.value.format(new Date(value as string));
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

/**
 * Of the values under the keys of the fields that the record declares and does not hide, with those
 * that a bill gives its service account.
 */
function openText({ doc, type }: Page, values: Record<string, unknown>): string[] {
  return [...(type?.fields ?? []), ...(type?.account ?? [])].flatMap((def) => {
    const { e, sensitive } = doc.fields[def.key] ?? {};
    if (def.sensitive || sensitive || e || values[def.key] === undefined) return [];
    const value = normaliseField(def, values[def.key]);
    return value === null ? [] : [textOf(def, value)];
  });
}

function fieldText(page: Page): string[] {
  const values = Object.entries(live(page.doc.fields)).map(([key, { v }]) => [key, v]);
  return openText(page, Object.fromEntries(values));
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
    details: page ? openText(page, entry?.extracted ?? {}).join('\n') : '',
    keywords: (entry?.keywords ?? []).join(' '),
    notes: entry?.summary ?? '',
    context: page?.title ?? '',
  };
}
