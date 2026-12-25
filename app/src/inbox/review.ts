import { docType, pageType } from '@deedbox/registry';
import type { FieldDef, PageType } from '@deedbox/registry';
import type { Suggestion } from '../pipeline/types.ts';
import { autoReminders } from '../reminders/auto.ts';
import { readField } from '../vault/fieldLock.ts';
import type { FieldValue } from '../vault/formats.ts';
import type { Page, VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import {
  compare,
  compareWith,
  fieldsFor,
  fileName,
  LEFT_OUT,
  offeredRecords,
  recordFor,
  slotOf,
  titleOf,
} from './plan.ts';
import type { Comparison, Decision, Field, Place } from './plan.ts';

/** Stands for a new record among the choices. */
export const NEW = 'new';

/** What the person has chosen or typed so far. The rest follows from the suggestion. */
export interface Draft {
  docType: string | null;
  /** Of record, when it is a new one. */
  type: string | null;
  /** The ID of a record, `NEW`, or null while the person has to choose. */
  target: string | null;
  /** Null until somebody types one. */
  newTitle: string | null;
  /** Null for the usual place of such a document. */
  inside: Pick<Place, 'folderId' | 'slot'> | null;
  title: string;
  summary: string;
  values: Record<string, FieldValue | null>;
  /** Whose value stays, for a field that the record has another value for. */
  takes: Record<string, 'record' | 'document'>;
  /** The keys of details that the person adds to what was found. */
  added: string[];
  /** What the person does not want. */
  without: { reminders: string[]; connections: string[]; company: boolean };
  /** The record that the document leaves loses what the document had filled in. */
  forget: boolean;
}

/** The kinds of record that keep such a document, the likeliest first. */
export function typesFor(document: string | null, likely: string | null): string[] {
  const types = docType(document ?? '')?.pageTypes ?? [];
  return likely === null ? types : [likely, ...types.filter((id) => id !== likely)];
}

export function startDraft(
  v: OpenVault,
  file: VaultFile,
  s: Suggestion | undefined,
  recordTitle: (s: Suggestion) => string,
): Draft {
  const isUnsure = (s?.types.length ?? 0) > 1;
  const offered = s ? offeredRecords(v, s) : [];
  const makes = s?.pageType && !isUnsure ? (recordFor(v, s, recordTitle)?.id ?? NEW) : null;
  const sure = s?.pageId && offered.some(({ id }) => id === s.pageId) ? s.pageId : null;
  return {
    docType: file.entry?.docType ?? (isUnsure ? null : (s?.docType ?? null)),
    type: s?.pageType ?? null,
    target: file.pageId ?? sure ?? (offered.length > 0 ? null : makes),
    newTitle: null,
    inside: file.pageId !== null && file.folderId !== null ? { folderId: file.folderId } : null,
    // A suggested name says what the document is, which is still open when several types fit.
    title: file.pageId === null && s?.title && !isUnsure ? s.title : titleOf(file.item.name),
    summary: s?.summary ?? file.entry?.summary ?? '',
    values: {},
    takes: {},
    added: [],
    without: { reminders: [], connections: [], company: false },
    forget: true,
  };
}

/** What follows from another choice of what the document is. A candidate may name a record. */
export function withType(draft: Draft, id: string | null, s: Suggestion | undefined): Draft {
  const isRecord = id !== null && !docType(id) && pageType(id) !== undefined;
  const document = isRecord ? null : id;
  const types = isRecord ? [id] : typesFor(document, null);
  const isLikely = s?.pageType && types.includes(s.pageType);
  return {
    ...draft,
    docType: document,
    type: isLikely ? s.pageType : (types[0] ?? draft.type),
    target: draft.target ?? ((s?.pages.length ?? 0) > 0 ? null : NEW),
    inside: null,
  };
}

export interface Row {
  def: FieldDef;
  /** As it was found, without which the person has added it. */
  source: Field | null;
  value: FieldValue | null;
  comparison: Comparison;
}

export interface Shown {
  page: Page | undefined;
  type: PageType | undefined;
  newTitle: string;
  rows: Row[];
  /** Fields that the record has with the same value. */
  same: FieldDef[];
  /** Fields whose value is kept, and that this device cannot open now. */
  sealed: FieldDef[];
  /** Fields whose value was not kept, because it could not be sealed when it was read. */
  leftOut: FieldDef[];
  /** Details that can still be added. */
  others: FieldDef[];
  reminders: Suggestion['reminders'];
  connections: Page[];
}

/** What there is to review for the record that is chosen now. `fields` are opened. */
export function shownFor(
  v: OpenVault,
  draft: Draft,
  s: Suggestion | undefined,
  fields: readonly Field[],
  recordTitle: (s: Suggestion) => string,
): Shown {
  const page = v.model.pages.value.get(draft.target ?? '');
  const type = page?.type ?? (draft.target === NEW ? pageType(draft.type ?? '') : undefined);
  const defOf = (key: string) => type?.fields.find((def) => def.key === key);
  const rows: Row[] = [];
  const same: FieldDef[] = [];
  const sealed: FieldDef[] = [];
  const leftOut: FieldDef[] = [];
  for (const field of fieldsFor(type, fields)) {
    const def = defOf(field.key);
    if (!def) continue;
    const comparison = compareWith(page, field);
    if (field.e) sealed.push(def);
    else if (field.warning === LEFT_OUT) leftOut.push(def);
    else if (comparison.state === 'same') same.push(def);
    else {
      const { [field.key]: typed } = draft.values;
      rows.push({
        def,
        source: field,
        comparison,
        value: typed === undefined ? field.value : typed,
      });
    }
  }
  const has = (key: string) =>
    rows.some(({ def }) => def.key === key) || same.some((def) => def.key === key);
  for (const key of draft.added) {
    const def = defOf(key);
    if (!def || has(key)) continue;
    rows.push({
      def,
      source: null,
      comparison: { state: 'new' },
      value: draft.values[key] ?? null,
    });
  }
  const others = (type?.fields ?? []).filter(
    ({ key }) => !has(key) && (!page || readField(page, key).state === 'empty'),
  );
  return {
    page,
    type,
    newTitle: draft.newTitle ?? (s ? recordTitle({ ...s, pageType: draft.type }) : ''),
    rows,
    same,
    sealed,
    leftOut,
    others,
    reminders: remindersFor(
      type,
      draft,
      s,
      rows,
      fields.filter(({ key }) => same.some((def) => def.key === key)),
    ),
    connections: (s?.connections ?? [])
      .map((id) => v.model.pages.value.get(id))
      .filter((other): other is Page => other !== undefined && other.can.canEdit && other !== page),
  };
}

/** The dates as they are now, because the person may have corrected one. */
function remindersFor(
  type: PageType | undefined,
  { takes }: Draft,
  s: Suggestion | undefined,
  rows: readonly Row[],
  same: readonly Field[],
): Suggestion['reminders'] {
  if (!type) return [];
  const values = Object.fromEntries([
    ...same.map(({ key, value }) => [key, value]),
    ...rows
      .filter(({ comparison, def }) => comparison.state === 'new' || takes[def.key] === 'document')
      .map(({ def, value }) => [def.key, value]),
  ]) as Record<string, FieldValue | null>;
  const byRule = autoReminders(type, values).map(({ due, ruleId, title }) => ({
    ruleId,
    title,
    due,
  }));
  return [...byRule, ...(s?.reminders ?? []).filter(({ ruleId }) => ruleId === null)];
}

export const reminderKey = ({ due, ruleId, title }: Suggestion['reminders'][number]): string =>
  ruleId ?? `${title}/${due}`;

/** The fields for which the person has to say which value stays. */
export const undecided = (draft: Draft, { rows }: Shown): FieldDef[] =>
  rows
    .filter(
      ({ comparison: { state }, def }) =>
        (state === 'differs' || state === 'locked') && !draft.takes[def.key],
    )
    .map(({ def }) => def);

/** What `accept` carries out. Null as long as a choice is missing. */
export function decisionOf(
  file: VaultFile,
  draft: Draft,
  shown: Shown,
  s: Suggestion | undefined,
): Decision | null {
  const { page, type } = shown;
  const newTitle = shown.newTitle.trim();
  if (undecided(draft, shown).length > 0) return null;
  if (!page && (draft.target !== NEW || !type || !newTitle)) return null;
  const inside = placeIn(type, draft);
  const fields = shown.rows.flatMap(({ comparison, def, source, value }): Field[] => {
    if (value === null) return [];
    const isKept = comparison.state !== 'new' && draft.takes[def.key] !== 'document';
    const isSame =
      comparison.state === 'differs' &&
      compare({ state: 'value', v: comparison.current }, value).state === 'same';
    if (isKept || isSame) return [];
    const { page: at = null, quote = null, from = 'validator' } = source ?? {};
    return [
      { key: def.key, value, from, page: at, quote, ...(def.sensitive && { sensitive: true }) },
    ];
  });
  const { without } = draft;
  return {
    place: page
      ? { to: 'page', pageId: page.id, ...inside }
      : {
          create: { type: type?.id ?? '', title: newTitle },
          ...(inside.slot !== undefined && { slot: inside.slot }),
        },
    name: fileName(draft.title, file),
    docType: draft.docType,
    summary: draft.summary.trim() || null,
    keywords: s?.keywords ?? file.entry?.keywords ?? [],
    fields,
    reminders: shown.reminders.filter((one) => !without.reminders.includes(reminderKey(one))),
    connections: shown.connections
      .map(({ id }) => id)
      .filter((id) => !without.connections.includes(id)),
    company: without.company ? null : (s?.institution ?? null),
    leave: draft.forget && file.pageId !== null && file.pageId !== page?.id ? file.pageId : null,
  };
}

/** Where in the record the document goes. */
export function placeIn(
  type: PageType | undefined,
  { docType: document, inside }: Draft,
): Pick<Place, 'folderId' | 'slot'> {
  if (inside) return inside;
  const slot = slotOf(type?.id, document);
  return slot === undefined ? {} : { slot };
}
