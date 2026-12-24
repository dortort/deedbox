import type { Repeat } from './fields.ts';

export interface Category {
  id: string;
  label: string;
  folder: string;
  icon: string;
  order: number;
  intro: string;
  types: PageType[];
  documents: DocType[];
}

export interface PageType {
  id: string;
  label: string;
  group?: string;
  hints: string[];
  fields: FieldDef[];
  expects: string[];
  folders?: string[];
  slots?: { id: string; folder: string; accepts: string[] }[];
  reminders: {
    id: string;
    field: string;
    title: string;
    notify: ('P0D' | 'P7D')[];
    repeat: Repeat;
  }[];
  connects: { type: string; label: string; byField?: string }[];
  identifiers: string[];
}

export interface FieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  sensitive?: true;
  primary?: true;
  options?: { value: string; label: string }[];
  validator?: 'iban' | 'vin' | 'swift' | 'sortcode' | 'mrz';
  help?: string;
}

export type FieldKind =
  | 'text'
  | 'multiline'
  | 'date'
  | 'money'
  | 'number'
  | 'percent'
  | 'boolean'
  | 'select'
  | 'list'
  | 'country'
  | 'address'
  | 'phone'
  | 'email'
  | 'url'
  | 'shares';

export interface DocType {
  id: string;
  label: string;
  pageTypes: string[];
  hints: string[];
  anchors?: string[];
  offline?: true;
}

export const registry: { version: number; categories: Category[] } = { version: 1, categories: [] };

export function pageType(id: string): PageType | undefined {
  throw new Error('not implemented');
}

export function docType(id: string): DocType | undefined {
  throw new Error('not implemented');
}

export function categoryOf(typeId: string): Category | undefined {
  throw new Error('not implemented');
}
