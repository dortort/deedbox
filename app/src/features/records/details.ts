import type { DocType, FieldDef, PageType } from '@deedbox/registry';
import { categoryOf, docType } from '@deedbox/registry';
import { normaliseField } from '@deedbox/registry/fields.ts';
import { covered, fieldsOf, fitted, valueText } from '../../forms/values.ts';
import { live } from '../../sync/registers.ts';
import { readField } from '../../vault/fieldLock.ts';
import type { FieldRead } from '../../vault/fieldLock.ts';
import type { FieldValue, PageDoc } from '../../vault/formats.ts';
import type { PastValue } from '../../vault/history.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { typeName } from './names.ts';

export interface Detail {
  def: FieldDef;
  read: FieldRead<FieldValue>;
}

export interface Details {
  declared: Detail[];
  /** Values its type has no field for. They stay until somebody removes them. */
  other: Detail[];
}

export function detailsOf(page: Page): Details {
  const { declared, other } = fieldsOf(page.type, page.doc);
  const withValue = (def: FieldDef): Detail => ({ def, read: readField(page, def.key) });
  return { declared: declared.map(withValue), other: other.map(withValue) };
}

/** The value, when it is one that the control of its field cannot hold. */
export function misfitOf({ def, read }: Detail): FieldValue | null {
  if (read.state !== 'value') return null;
  return normaliseField(def, read.v) === null ? read.v : null;
}

/** What tells one record from another in a list, without anything sensitive. */
export function highlights(page: Page): string[] {
  return detailsOf(page)
    .declared.filter(({ def }) => def.primary && !def.sensitive)
    .flatMap(({ def, read }) => (read.state === 'value' ? [valueText(def, read.v)] : []))
    .slice(0, 2);
}

/** The details that another type has no field for, or a field of another kind. */
export function homeless(page: Page, next: PageType): FieldDef[] {
  const { declared, other } = detailsOf(page);
  return [...declared, ...other].flatMap(({ def, read }) => {
    if (read.state === 'empty') return [];
    return next.fields.some(({ key }) => key === def.key) ? [] : [def];
  });
}

/** Any value that the record holds or held, with the field to show it as. */
export function shownAs(
  { path, register }: PastValue,
  value: FieldValue,
  page: Page,
): [FieldDef, FieldValue] {
  const [first] = path;
  if (first === 'type') return [{ key: first, label: '', kind: 'text' }, typeName(value as string)];
  if (first !== 'fields') return [{ key: first, label: '', kind: 'multiline' }, value];
  const [, key] = path;
  const { declared, other } = fieldsOf(page.type, page.doc);
  const def = [...declared, ...other].find((field) => field.key === key);
  const shown = def ? fitted(def, value) : inferred(key, value);
  // A tombstone holds no value, but it still tells that the last one was sensitive.
  return [covered(shown, register, page.doc.fields[key]), value];
}

/** For a field that the record no longer has. */
function inferred(key: string, value: FieldValue): FieldDef {
  const fields = { [key]: { v: value, t: '', by: '' } } as PageDoc['fields'];
  const [def] = fieldsOf(null, { fields }).other;
  return def ?? { key, label: key, kind: 'text' };
}

/** The documents people usually keep with this type of record, and that it does not have yet. */
export function missingDocuments(v: OpenVault, page: Page): DocType[] {
  const entries = Object.values(live(page.doc.files));
  const present = new Set(entries.map(({ v: entry }) => entry?.docType));
  const inFolder = [...v.model.files.value.values()].filter(({ pageId }) => pageId === page.id);
  for (const { entry } of inFolder) present.add(entry?.docType);
  return (page.type?.expects ?? []).flatMap((id) => {
    const known = docType(id);
    return known && !present.has(id) ? [known] : [];
  });
}

/** Where the Add screen puts a document of this type. */
export function uploadAddress(v: OpenVault, page: Page, docTypeId: string): string {
  const slot = page.type?.slots?.find(({ accepts }) => accepts.includes(docTypeId))?.id;
  const folder = [...v.model.folders.value.values()].find(
    (other) => slot !== undefined && other.pageId === page.id && other.slot === slot,
  );
  const query = new URLSearchParams({ page: page.id });
  if (folder) query.set('folder', folder.id);
  if (slot !== undefined) query.set('slot', slot);
  query.set('docType', docTypeId);
  return `/add?${query.toString()}`;
}

export function isOtherCategory(page: Page, next: PageType): boolean {
  return categoryOf(next.id)?.id !== page.category;
}
