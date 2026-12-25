import { pageType, registry } from '@deedbox/registry';
import { normaliseField } from '@deedbox/registry/fields.ts';
import { LockedFields } from '../../core/errors.ts';
import { canonicalJson } from '../../core/json.ts';
import type { Json } from '../../core/json.ts';
import { GoogleError } from '../../google/http.ts';
import type { DocRef, Editor, RegisterExtra } from '../../sync/docs.ts';
import { fieldLock, numberKey, sealValue } from '../fieldLock.ts';
import type { FieldValue, FileEntry, PageDoc, Register } from '../formats.ts';
import type { Page, VaultFile } from '../model.ts';
import type { OpenVault } from '../open.ts';
import { readTags } from '../tags.ts';
import type { PageEditor } from './pages.ts';

const sensitiveKeys = new Set(
  registry.categories
    .flatMap(({ types }) => types)
    .flatMap(({ fields }) => fields)
    .flatMap(({ key, sensitive }) => (sensitive ? [key] : [])),
);

export function noAccess(what: string): GoogleError {
  return new GoogleError('no-access', 404, what);
}

export function pageOf(v: OpenVault, pageId: string): Page {
  const page = v.model.pages.peek().get(pageId);
  if (!page) throw noAccess('page not found');
  return page;
}

export function editablePage(v: OpenVault, pageId: string): Page {
  const page = pageOf(v, pageId);
  if (!page.can.canEdit) throw noAccess('page is read-only');
  return page;
}

export function timestamp(v: OpenVault): string {
  return new Date(v.app.clock.now() + v.app.http.serverOffset()).toISOString();
}

/** What Drive and the tags know of a file that has no entry yet. */
export function defaultEntry({ item }: VaultFile): FileEntry {
  const tags = readTags(item.appProperties);
  return {
    docType: tags?.type ?? null,
    summary: null,
    keywords: [],
    extracted: {},
    addedBy: (item.owners?.[0] ?? item.lastModifyingUser)?.permissionId ?? '',
    addedAt: item.createdTime,
    source: tags?.src ?? 'drive',
  };
}

function isEmpty(value: FieldValue): boolean {
  return (typeof value === 'string' && !value.trim()) || (Array.isArray(value) && !value.length);
}

/** Null when it is empty. A value that does not fit is refused, not taken for an empty one. */
function normal(type: string, key: string, value: FieldValue): FieldValue | null {
  if (isEmpty(value)) return null;
  const def = pageType(type)?.fields.find((field) => field.key === key);
  const normalised = def ? normaliseField(def, value) : value;
  if (normalised === null) throw new RangeError(`the value does not fit the field ${key}`);
  return normalised;
}

/** A field its type does not declare counts as sensitive if it is in any other type. */
export function isSensitive(type: string, key: string, before: Register | undefined): boolean {
  if (before && !before.del && (before.sensitive || before.e)) return true;
  const def = pageType(type)?.fields.find((field) => field.key === key);
  return def ? def.sensitive === true : sensitiveKeys.has(key);
}

function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

type Step = (e: Editor, doc: PageDoc | undefined) => void;

/** A tombstone is only needed for what is there. */
function drop(map: keyof PageDoc, key: string): Step {
  return (e, doc) => {
    const register = (doc?.[map] as Record<string, Register> | undefined)?.[key];
    if (register && !register.del) e.del([map, key]);
  };
}

function derive(
  [map, key]: [keyof PageDoc, string],
  value: object | null,
  from: Register<unknown>,
): Step {
  return (e, doc) => {
    const before = (doc?.[map] as Record<string, Register> | undefined)?.[key];
    if (before && before.t >= from.t) {
      if (value === null) e.del([map, key]);
      else e.set([map, key], value as Json);
      return;
    }
    const { t, by } = from;
    e.adopt([map, key], value === null ? { v: null, del: true, t, by } : { v: value, t, by });
  };
}

interface FieldCall {
  value: FieldValue | null;
  src?: string;
  by?: 'pipeline';
  restore?: Register;
}

/** Everything that was called on a `PageEditor`, in one place and with the last call winning. */
export interface Calls {
  type?: string;
  title?: string;
  fields: Map<string, FieldCall>;
  numbers: Map<string, string | null>;
  steps: Step[];
}

function collect(change: (e: PageEditor) => void, strays: VaultFile[], by: string): Calls {
  const calls: Calls = { fields: new Map(), numbers: new Map(), steps: [] };
  const { steps } = calls;
  const put = (map: keyof PageDoc, key: string, value: object | null) =>
    steps.push(
      value === null ? drop(map, key) : (e) => e.set([map, key], withoutUndefined(value) as Json),
    );
  const files = new Map<string, FileEntry | null>();
  for (const stray of strays) {
    steps.push((e, doc) => {
      // Whoever moved or added it may have written its entry since, here or on another device. So
      // this one only fills a gap, and its time is that of the file, which loses against any other.
      if (doc?.files?.[stray.id]) return;
      const entry = defaultEntry(stray);
      files.set(stray.id, entry);
      e.adopt(['files', stray.id], { v: entry, t: entry.addedAt, by });
    });
  }

  change({
    title(value) {
      calls.title = value.trim();
    },
    notes: (value) => steps.push((e) => e.set(['notes'], value)),
    archived: (value) => steps.push((e) => e.set(['archived'], value)),
    type(value) {
      calls.type = value;
    },
    field(key, value, o = {}) {
      calls.fields.set(key, { value, ...o });
    },
    connection: (pageId, value) => put('connections', pageId, value),
    reminder(id, value, { from } = {}) {
      if (from) {
        steps.push(derive(['reminders', id], value, from));
        return;
      }
      put('reminders', id, value);
      if (value === null) steps.push(drop('reminderState', id));
    },
    reminderState: (id, patch) =>
      steps.push((e, doc) => {
        const register = doc?.reminderState?.[id];
        const state = register?.v ?? { doneThrough: null, muted: false };
        e.set(['reminderState', id], { ...state, ...patch });
      }),
    file: (fileId, patch) =>
      steps.push((e, doc) => {
        if (patch === null) {
          files.set(fileId, null);
          drop('files', fileId)(e, doc);
          return;
        }
        const register = doc?.files?.[fileId];
        const known = files.has(fileId) ? files.get(fileId) : register?.v;
        const entry = withoutUndefined({ ...BLANK_ENTRY, ...known, ...patch });
        // Sensitive values belong in their field, where they can be sealed.
        const extracted = Object.entries(entry.extracted).filter(
          ([key]) => !sensitiveKeys.has(key),
        );
        const stored = { ...entry, extracted: Object.fromEntries(extracted) };
        files.set(fileId, stored);
        e.set(['files', fileId], stored as unknown as Json);
      }),
    removed: (id) => steps.push((e) => e.set(['removed', id], true)),
    folder: (folderId, value) => put('folders', folderId, value),
    order: (id, position) => steps.push((e) => e.set(['order', id], position)),
    account(id, value) {
      put('accounts', id, value);
      if (value === null) calls.numbers.set(id, null);
    },
    accountNumber(id, value) {
      calls.numbers.set(id, value?.trim() || null);
    },
  });
  return calls;
}

const BLANK_ENTRY: FileEntry = {
  docType: null,
  summary: null,
  keywords: [],
  extracted: {},
  addedBy: '',
  addedAt: '',
  source: '',
};

export interface Edited {
  before: PageDoc | undefined;
  after: PageDoc | undefined;
}

interface Target {
  ref: DocRef;
  pageId: string;
  /** Of the page until now, or of a new one. */
  type: string;
}

/**
 * Writes one patch. Values are sealed before that, because sealing takes time and a document is
 * edited in one go.
 */
export async function writeRecord(
  v: OpenVault,
  { ref, pageId, type: oldType }: Target,
  change: (e: PageEditor) => void,
  /** Rejects when these changes must not be made. */
  check?: (calls: Calls) => Promise<void>,
  /** Files of the page that seem to have no entry. */
  strays: VaultFile[] = [],
): Promise<Edited> {
  const calls = collect(change, strays, v.me);
  await check?.(calls);
  const type = calls.type ?? oldType;
  const doc = v.docs.get<PageDoc>(ref.fileId);

  const secret: Step[] = [];
  const write = async (
    path: [string, string],
    scopeKey: string,
    { value, restore: _, ...extra }: FieldCall,
    before: Register | undefined,
    sensitive: boolean,
  ) => {
    const isLocked = sensitive && v.model.locked.peek();
    if (isLocked && !fieldLock.peek()) throw new LockedFields();
    if (value === null) {
      if (before && !before.del) secret.push((e) => e.del(path));
      return;
    }
    const base: RegisterExtra = { ...extra, ...(sensitive && { sensitive }) };
    if (!isLocked) {
      secret.push((e) => e.set(path, value as Json, base));
      return;
    }
    if (before?.e && (await holds(pageId, scopeKey, before, value as Json))) return;
    const e = await sealValue(pageId, scopeKey, value as Json);
    secret.push((editor) => editor.set(path, null, { ...base, e }));
  };
  for (const [key, call] of calls.fields) {
    const before = doc?.fields?.[key] as Register | undefined;
    const { restore } = call;
    const { value: given } = call;
    const value = given === null || restore ? given : normal(type, key, given);
    const wasSensitive = Boolean(restore?.sensitive || restore?.e);
    const sensitive = wasSensitive || isSensitive(type, key, before);
    await write(['fields', key], key, { ...call, value }, before, sensitive);
  }
  for (const [id, value] of calls.numbers) {
    const before = doc?.accountNumbers?.[id];
    await write(['accountNumbers', id], numberKey(id), { value }, before, true);
  }

  let before: PageDoc | undefined;
  await v.docs.edit<PageDoc>(ref, (e, current) => {
    before = current;
    if (calls.type !== undefined) e.set(['type'], calls.type);
    if (calls.title !== undefined) e.set(['title'], calls.title);
    for (const step of [...calls.steps, ...secret]) step(e, current);
  });
  return { before, after: v.docs.get<PageDoc>(ref.fileId) };
}

/** Sealing the same value again would look like a change. */
async function holds(scopeId: string, key: string, { e }: Register, value: Json): Promise<boolean> {
  try {
    const known = e && (await fieldLock.peek()?.open(scopeId, key, e));
    return known !== undefined && canonicalJson(known) === canonicalJson(value);
  } catch {
    return false;
  }
}

/** Also gives an entry to files that came into the page without one. */
export function writePage(
  v: OpenVault,
  pageId: string,
  change: (e: PageEditor) => void,
  check?: (calls: Calls) => Promise<void>,
): Promise<Edited> {
  const { doc, recordId } = editablePage(v, pageId);
  const strays = [...v.model.files.peek().values()].filter(
    (file) => file.pageId === pageId && !doc.files[file.id],
  );
  const target = { ref: { fileId: recordId }, pageId, type: doc.type.v ?? '' };
  return writeRecord(v, target, change, check, strays);
}
