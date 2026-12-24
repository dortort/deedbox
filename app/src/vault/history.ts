import { LockedFields } from '../core/errors.ts';
import { canonicalJson } from '../core/json.ts';
import type { Json } from '../core/json.ts';
import type { Revision } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import { upcast } from '../sync/migrate.ts';
import { registerAt } from '../sync/registers.ts';
import { fieldLock, readField } from './fieldLock.ts';
import type { FieldRead } from './fieldLock.ts';
import type { FieldValue, PageDoc, Register } from './formats.ts';
import type { Page } from './model.ts';
import type { OpenVault } from './open.ts';
import { editPage } from './ops/pages.ts';
import { editablePage } from './ops/record.ts';

/** How long Drive keeps a version by itself, counted from when a newer one took its place. */
const VERSION_LIFE = 30 * 86_400_000;

export interface Version {
  id: string;
  /** When it was saved. */
  at: string;
  by: { id: string; name: string } | null;
}

/**
 * The versions before the present one, newest first. Reading a version can keep it in Drive for
 * good, and Google offers no way back but to delete it. So those that are past the usual life are
 * deleted here, or what somebody has removed from a record would stay in Drive for ever.
 */
export async function listVersions(v: OpenVault, pageId: string): Promise<Version[]> {
  const { recordId } = editablePage(v, pageId);
  const { clock, drive, http } = v.app;
  const all = await drive.revisions(recordId);
  const newestFirst = all
    .toReversed()
    .toSorted((a, b) => Date.parse(b.modifiedTime) - Date.parse(a.modifiedTime));
  const oldest = clock.now() + http.serverOffset() - VERSION_LIFE;
  const over: Revision[] = [];
  const inTime: Revision[] = [];
  for (const [i, revision] of newestFirst.entries()) {
    const next = newestFirst[i - 1];
    if (!next) continue;
    (Date.parse(next.modifiedTime) < oldest ? over : inTime).push(revision);
  }
  const kept = over.filter(({ keepForever }) => keepForever);
  // Those that cannot be deleted now are tried again the next time.
  await Promise.allSettled(kept.map(({ id }) => drive.deleteRevision(recordId, id)));
  return inTime.map(({ id, modifiedTime, lastModifyingUser: user }) => ({
    id,
    at: modifiedTime,
    by: user ? { id: user.permissionId, name: user.displayName } : null,
  }));
}

export async function openVersion(
  v: OpenVault,
  pageId: string,
  versionId: string,
): Promise<PageDoc> {
  const { recordId } = editablePage(v, pageId);
  const { drive } = v.app;
  const read = async () => {
    const blob = await drive.content(recordId, { revisionId: versionId });
    const doc = upcast(JSON.parse(await blob.text()) as Json) as unknown as PageDoc;
    return { ...doc, fields: doc.fields ?? {} };
  };
  try {
    return await read();
  } catch (error) {
    if (!(error instanceof GoogleError) || error.status !== 403) throw error;
    // Google documents that only versions kept forever can be downloaded.
    await drive.keepRevision(recordId, versionId, true);
    return read();
  }
}

/** Where a value is in the record: a name of its own, or a key among the fields. */
export type ValuePath = ['title'] | ['type'] | ['notes'] | ['fields', string];

export function isValuePath(path: string[]): path is ValuePath {
  const [first = ''] = path;
  if (path.length === 2) return first === 'fields';
  return path.length === 1 && ['title', 'type', 'notes'].includes(first);
}

export interface PastValue {
  path: ValuePath;
  /** None when there was no value at the time. */
  register: Register | undefined;
}

export interface Difference extends PastValue {
  was: FieldRead<FieldValue>;
  now: FieldRead<FieldValue>;
}

/** Any register of the record as if it stood in there now, so also one that is gone. */
export function readPast(page: Page, { path, register }: PastValue): FieldRead<FieldValue> {
  const [first, key] = path;
  if (first === 'fields') {
    const fields = register ? { [key]: register } : {};
    return readField({ ...page, doc: { ...page.doc, fields } as PageDoc }, key);
  }
  const text = register?.del ? null : (register?.v as string | null | undefined);
  return text ? { state: 'value', v: text } : { state: 'empty' };
}

export function registerOf(doc: PageDoc, path: ValuePath): Register | undefined {
  return registerAt(doc as unknown as Json, path);
}

/** What an earlier version says in other words than the record does now. */
export function compareVersion(page: Page, past: PageDoc): Difference[] {
  const keys = new Set([...Object.keys(page.doc.fields), ...Object.keys(past.fields)]);
  const paths: ValuePath[] = [
    ['title'],
    ['type'],
    ...[...keys].map((key): ValuePath => ['fields', key]),
    ['notes'],
  ];
  return paths.flatMap((path) => {
    const [register, present] = [registerOf(past, path), registerOf(page.doc, path)];
    const was = readPast(page, { path, register });
    const now = readPast(page, { path, register: present });
    const isSealed = was.state === 'locked' && now.state === 'locked';
    const isEqual = isSealed
      ? canonicalJson(register?.e) === canonicalJson(present?.e)
      : canonicalJson(was) === canonicalJson(now);
    return isEqual ? [] : [{ path, register, was, now }];
  });
}

/** Writes values the record once had as a new edit. */
export async function restoreValues(
  v: OpenVault,
  pageId: string,
  values: PastValue[],
): Promise<void> {
  const opened = await Promise.all(
    values.map(async ({ path, register }) => {
      const isGone = !register || register.del;
      const [, key = ''] = path;
      if (isGone || !register.e) return { path, value: isGone ? null : register.v, register };
      const lock = fieldLock.peek();
      if (!lock) throw new LockedFields();
      return { path, value: await lock.open(pageId, key, register.e), register };
    }),
  );
  await editPage(v, pageId, (e) => {
    for (const { path, value, register } of opened) {
      const [first, key] = path;
      if (first === 'fields') {
        const src = register?.src;
        e.field(key, value as FieldValue | null, {
          ...(src !== undefined && { src }),
          ...(register && { restore: register }),
        });
      } else if (first === 'notes') e.notes((value as string | null) ?? '');
      else if (typeof value === 'string') e[first](value);
    }
  });
}
