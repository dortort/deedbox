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
  /** What a bill says about the service account it belongs to. Only types that hold accounts have it. */
  account?: FieldDef[];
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
  /** Regular expressions, matched without regard to case. One match settles the type. */
  anchors?: string[];
  offline?: true;
}

const files = import.meta.glob<Category>('./categories/*.json', { eager: true, import: 'default' });

export const registry: { version: number; categories: Category[] } = {
  version: 1,
  categories: Object.values(files).toSorted((a, b) => a.order - b.order),
};

function byId<T extends { id: string }>(items: T[]): Map<string, T> {
  return new Map(items.map((item) => [item.id, item]));
}

const pageTypes = byId(registry.categories.flatMap(({ types }) => types));
const docTypes = byId(registry.categories.flatMap(({ documents }) => documents));

export function pageType(id: string): PageType | undefined {
  return pageTypes.get(id);
}

export function docType(id: string): DocType | undefined {
  return docTypes.get(id);
}

/** Also for a type this build does not know, as long as it knows the category. */
export function categoryOf(typeId: string): Category | undefined {
  const [id] = typeId.split('.');
  return registry.categories.find((category) => category.id === id);
}
