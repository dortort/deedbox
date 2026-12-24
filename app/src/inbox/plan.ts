import { docType, pageType } from '@deedbox/registry';
import type { PageType } from '@deedbox/registry';
import { normaliseField } from '@deedbox/registry/fields.ts';
import { canonicalJson } from '../core/json.ts';
import type { Json } from '../core/json.ts';
import type { Suggestion } from '../pipeline/types.ts';
import { slotFor } from '../suggest/records.ts';
import { coverQuotes } from '../suggest/secrets.ts';
import { fieldLock, readField, sealValue } from '../vault/fieldLock.ts';
import type { FieldRead } from '../vault/fieldLock.ts';
import type { AcceptPlan, FieldValue } from '../vault/formats.ts';
import type { Page, VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { nameKey } from '../vault/ops/connectionsMatch.ts';
import type { FileDest } from '../vault/ops/files.ts';
import { findDuplicateOf } from '../vault/ops/files.ts';
import type { Extraction } from './extraction.ts';

export type Field = Suggestion['fields'][number];

/** A sensitive value that was not stored, because the locked fields of this device were locked. */
export const LEFT_OUT = 'locked';

export type Place = Extract<FileDest, { to: 'page' }>;

/** What a person decided about one file. */
export interface Decision {
  place: Place | { create: { type: string; title: string }; slot?: string };
  /** Of the file. */
  name: string;
  docType: string | null;
  summary: string | null;
  keywords: string[];
  /** Only those to write into the record. */
  fields: Field[];
  reminders: Suggestion['reminders'];
  connections: string[];
  /** The name of a company to make a contact for. */
  company: string | null;
  /** The record that loses what it had from this file. */
  leave: string | null;
}

/** The same for everybody who accepts one item, so that it cannot become two records. */
export async function derivedId(seed: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return hex.slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

/** What stands in a field already, next to what the document says. */
export type Comparison =
  | { state: 'new' }
  | { state: 'same' }
  | { state: 'differs'; current: FieldValue }
  /** The record has a value that this device cannot read now. */
  | { state: 'locked' };

export function compare(current: FieldRead<FieldValue>, value: FieldValue): Comparison {
  if (current.state === 'empty') return { state: 'new' };
  if (current.state === 'locked') return { state: 'locked' };
  const isSame = canonicalJson(current.v) === canonicalJson(value);
  return isSame ? { state: 'same' } : { state: 'differs', current: current.v };
}

export function compareWith(page: Page | undefined, { key, value }: Field): Comparison {
  if (!page || value === null) return { state: 'new' };
  return compare(readField(page, key), value);
}

/** The fields that a type of record has, with values that fit them. Sealed ones cannot be checked. */
export function fieldsFor(type: PageType | undefined, fields: readonly Field[]): Field[] {
  return fields.flatMap((field) => {
    const def = type?.fields.find(({ key }) => key === field.key);
    if (!def) return [];
    if (field.e || field.warning === LEFT_OUT) return [field];
    const value = normaliseField(def, field.value);
    return value === null ? [] : [{ ...field, value }];
  });
}

const isInUse = (page: Page | undefined): page is Page =>
  page !== undefined && page.can.canEdit && page.folderId !== null && !page.doc.archived.v;

/**
 * The record a new one would double. Of two papers about the same thing, the first to be accepted
 * makes the record that the second belongs to.
 */
export function sameRecord(v: OpenVault, type: string, title: string): Page | undefined {
  const key = nameKey(title);
  return [...v.model.pages.value.values()].find(
    (page) => isInUse(page) && page.type?.id === type && nameKey(page.title) === key,
  );
}

/** The records a suggestion offers that are still there, the best first. */
export function offeredRecords(v: OpenVault, s: Suggestion): Page[] {
  const ids = new Set([...(s.pageId === null ? [] : [s.pageId]), ...s.pages.map(({ id }) => id)]);
  return [...ids].map((id) => v.model.pages.value.get(id)).filter(isInUse);
}

/** Where a document goes on a record: into the folder of its slot, when there is one for it. */
export function slotOf(type: string | undefined, document: string | null): string | undefined {
  return (type && document && slotFor(type, document)) || undefined;
}

/** What a document takes the place of besides an older one of its own type. */
const REPLACES: Partial<Record<string, string>> = { 'insurance.renewal': 'insurance.policy' };

/**
 * The documents that a new one takes the place of. They stay with the record. A slot can also hold
 * documents that belong together, such as a policy and its declarations.
 */
export function replacedBy(
  v: OpenVault,
  { pageId, folderId, slot }: Pick<Place, 'pageId' | 'folderId' | 'slot'>,
  fileId: string,
  document: string | null,
): VaultFile[] {
  const { files, folders } = v.model;
  const wanted = folderId === undefined ? slot : (folders.value.get(folderId)?.slot ?? undefined);
  if (wanted === undefined) return [];
  const { type } = v.model.pages.value.get(pageId) ?? {};
  // As which a file counts that nobody has given a type.
  const usual = type?.slots?.find(({ id }) => id === wanted)?.accepts[0] ?? null;
  const own = document ?? usual;
  const replaced = [own, REPLACES[own ?? '']];
  return [...files.value.values()].filter(
    (file) =>
      file.id !== fileId &&
      file.pageId === pageId &&
      file.can.canEdit &&
      folders.value.get(file.folderId ?? '')?.slot === wanted &&
      replaced.includes(file.entry?.docType ?? usual),
  );
}

/** With the ending the file has, which tells other programs what it is. */
export function fileName(title: string, { item }: Pick<VaultFile, 'item'>): string {
  const [ending = ''] = /\.\w{1,8}$/.exec(item.name) ?? [];
  const name = title.trim().replaceAll(/[\r\n\t]+/g, ' ');
  if (!name) return item.name;
  return name.toLowerCase().endsWith(ending.toLowerCase()) ? name : name + ending;
}

export const titleOf = (name: string) => name.replace(/\.\w{1,8}$/, '');

/** What a new record is about, for its title. */
export function subjectOf(s: Suggestion): string | null {
  const type = pageType(s.pageType ?? '');
  const names = type?.fields.filter(({ key }) => /^(?:legalName|name)$/.test(key)) ?? [];
  const isCompany = (key: string) =>
    type?.connects.some((rule) => rule.type === 'contacts.company' && rule.byField === key);
  const company = type?.fields.filter(({ key, primary }) => primary && isCompany(key)) ?? [];
  for (const { key } of [...names, ...company]) {
    const value = s.fields.find((field) => field.key === key)?.value;
    if (typeof value === 'string') return value;
  }
  return s.institution;
}

/**
 * The record that a paper about the same subject has made. A title that is only the name of the
 * type says nothing: two birth certificates would seem to be of one child.
 */
export function recordFor(
  v: OpenVault,
  s: Suggestion,
  recordTitle: (s: Suggestion) => string,
): Page | undefined {
  return subjectOf(s) === null ? undefined : sameRecord(v, s.pageType ?? '', recordTitle(s));
}

/** Whether a person's own name is the whole title of a record of this type. */
export const isNamedAfter = (type: string | null) =>
  pageType(type ?? '')?.fields.some(({ key }) => key === 'legalName') ?? false;

/**
 * What to do with an item that needs no decision, or null for one that does: more than one type or
 * record is possible, a new record would have no name of its own, it is filed already, or a value
 * has to be checked or chosen.
 */
export function clearDecision(
  v: OpenVault,
  file: VaultFile,
  extraction: Extraction | undefined,
  recordTitle: (s: Suggestion) => string,
): Decision | null {
  const { accepted, status, suggestion } = extraction?.doc ?? {};
  const s = suggestion?.v;
  if (!s || accepted?.v || status?.v !== 'ready' || !file.can.canEdit) return null;
  if (s.docType === null || s.pageType === null || s.types.length > 1) return null;
  if (findDuplicateOf(v, file.id)) return null;
  const offered = offeredRecords(v, s);
  if (offered.length > 1 || (offered.length === 1 && offered[0]?.id !== s.pageId)) return null;

  const page = offered[0] ?? recordFor(v, s, recordTitle);
  if (!page && subjectOf(s) === null) return null;
  const type = page?.type ?? pageType(s.pageType);
  const fields = fieldsFor(type, s.fields);
  if (fields.some(({ e, warning }) => warning !== undefined || (e && !fieldLock.value)))
    return null;
  const states = fields.map((field) => (field.e ? { state: 'locked' } : compareWith(page, field)));
  if (page && states.some(({ state }) => state === 'differs' || state === 'locked')) return null;

  const slot = slotOf(type?.id, s.docType);
  const where = slot === undefined ? {} : { slot };
  return {
    place: page
      ? { to: 'page', pageId: page.id, ...where }
      : { create: { type: s.pageType, title: recordTitle(s) }, ...where },
    name: s.title === null ? file.item.name : fileName(s.title, file),
    docType: s.docType,
    summary: s.summary,
    keywords: s.keywords,
    fields: fields.filter((_, i) => states[i]?.state !== 'same'),
    reminders: s.reminders,
    connections: s.connections,
    company: s.institution,
    leave: null,
  };
}

/** What `e` of a suggested field seals. */
interface Opened {
  value: FieldValue;
  quote: string | null;
}

/** With the lock of this device. Null for a field that it cannot open. */
export async function openField(fileId: string, field: Field): Promise<Field | null> {
  const { e, ...rest } = field;
  if (!e) return field;
  try {
    const opened = await fieldLock.peek()?.open(fileId, field.key, e);
    return opened ? { ...rest, ...(opened as unknown as Opened) } : null;
  } catch {
    return null;
  }
}

/** As they may be stored: what is sensitive is sealed for as long as locked fields are on. */
export async function sealFields(
  v: OpenVault,
  fileId: string,
  fields: readonly Field[],
): Promise<Field[]> {
  if (!v.model.locked.peek()) return [...fields];
  return Promise.all(
    fields.map(async (field) => {
      const { key, quote, sensitive, value } = field;
      if (!sensitive || field.e || value === null) return field;
      const e = await sealValue(fileId, key, { value, quote } as unknown as Json);
      return { ...field, value: null, quote: null, e };
    }),
  );
}

/** Everything that carrying it out needs, so that any device can take over at any point. */
export async function buildPlan(
  v: OpenVault,
  { fileId, extractionId }: { fileId: string; extractionId: string },
  d: Decision,
): Promise<AcceptPlan> {
  const { company, leave, place, ...rest } = d;
  const fields = coverQuotes(rest.fields);
  if (d.docType !== null && !docType(d.docType)) throw new RangeError('unknown document type');
  const [folder = '', record = '', companyFolder = '', companyRecord = ''] =
    'create' in place || company !== null ? await v.app.drive.ids(4) : [];
  const page =
    'create' in place
      ? {
          id: await derivedId(extractionId),
          create: { ...place.create, itemIds: { folder, record } },
        }
      : { id: place.pageId, create: null };
  const { slot } = place;
  const dest: FileDest =
    'create' in place
      ? { to: 'page', pageId: page.id, ...(slot !== undefined && { slot }) }
      : place;
  return {
    page,
    dest,
    name: rest.name,
    docType: rest.docType,
    summary: rest.summary,
    keywords: rest.keywords,
    fields: await sealFields(v, fileId, fields),
    reminders: rest.reminders,
    connections: rest.connections,
    ...(company !== null && {
      company: {
        id: await derivedId(`${extractionId}/company`),
        name: company,
        itemIds: { folder: companyFolder, record: companyRecord },
      },
    }),
    ...(leave !== null && { leave }),
  };
}
