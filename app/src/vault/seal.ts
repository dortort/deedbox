import { untilAborted } from '../core/reusable.ts';
import { canonicalJson } from '../core/json.ts';
import type { Json } from '../core/json.ts';
import { createLimit } from '../core/limit.ts';
import type { DriveItem } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import type { Suggestion } from '../pipeline/types.ts';
import { rootSummaries, savedSummary } from '../summary/state.ts';
import { isMissing, RECHECK_MS } from '../sync/converge.ts';
import { live, registerAt } from '../sync/registers.ts';
import { fieldLock, numberKey } from './fieldLock.ts';
import type { FieldLock } from './fieldLock.ts';
import { locksOf } from './fieldLockState.ts';
import type { ExtractionDoc, LocksConfig, PageDoc, Register } from './formats.ts';
import type { OpenVault } from './open.ts';
import { isSensitive } from './ops/record.ts';
import { readTags } from './tags.ts';

/**
 * By then every device that was saving a file when its values were sealed has checked what it saved,
 * so nothing that is older can come back.
 */
const SETTLED_MS = 2 * RECHECK_MS;

type Field = Suggestion['fields'][number];

/** A value that is or can be sealed, wherever it is stored. */
interface Part {
  path: string[];
  register: Register;
  /** What stands in for it once `lock` is done with it. */
  next: (lock: FieldLock, off: boolean) => Promise<Register>;
}

interface Change {
  path: string[];
  before: Register;
  after: Register;
}

/** Later wins, and 1 ms loses against whatever anybody writes after that. Null for no real time. */
function timeAfter(t: string): string | null {
  const time = Date.parse(t) + 1;
  const next = Number.isNaN(time) ? '' : new Date(time).toISOString();
  return next > t ? next : null;
}

function replaces({ by, src, t }: Register, content: Omit<Register, 't' | 'by'>): Register {
  return { ...content, ...(src !== undefined && { src }), t: timeAfter(t) ?? t, by };
}

function valuePart(path: [string, string], scopeId: string, key: string, register: Register): Part {
  return {
    path,
    register,
    async next(lock, off) {
      const value = register.e ? await lock.open(scopeId, key, register.e) : register.v;
      if (off) return replaces(register, { v: value, sensitive: true });
      const e = await lock.seal(scopeId, key, value);
      return replaces(register, { v: null, sensitive: true, e });
    },
  };
}

const wants = (config: LocksConfig, e: Register['e'], isPlain: boolean): boolean => {
  if (config.off) return e !== undefined;
  // One whose key is gone stays as it is.
  if (e) return e.k !== config.kid && Object.hasOwn(config.previous ?? {}, e.k);
  return isPlain;
};

const recordOf = (v: OpenVault, item: DriveItem) => {
  const doc = v.docs.get<PageDoc>(item.id);
  return { doc, pageId: doc?.id ?? readTags(item.appProperties)?.id ?? '' };
};

/**
 * Each value of a record that must not be in plain text while locked fields are on. Whoever can edit
 * one record can put in it the ID and the sealed values of another. So sealed values count only in
 * the document that is that record, or this device would open them for somebody who may not.
 */
function* secretsOf(v: OpenVault, item: DriveItem): Iterable<Part> {
  const { doc, pageId } = recordOf(v, item);
  if (!doc) return;
  const isRecord = v.model.recordIds.value.get(pageId) === item.id;
  for (const [key, register] of Object.entries(doc.fields ?? {})) {
    if (register.e && !isRecord) continue;
    if (!register.e && !isSensitive(doc.type?.v ?? '', key, register as Register)) continue;
    yield valuePart(['fields', key], pageId, key, register as Register);
  }
  for (const [id, register] of Object.entries(doc.accountNumbers ?? {})) {
    if (register.e && !isRecord) continue;
    yield valuePart(['accountNumbers', id], pageId, numberKey(id), register);
  }
}

const isPlainField = ({ e, sensitive, value }: Field) => !e && sensitive === true && value !== null;

/** What was read from a file in the Inbox, and what somebody has decided about it. */
function* extractedIn(v: OpenVault, item: DriveItem, config: LocksConfig): Iterable<Part> {
  const doc = v.docs.get<Partial<ExtractionDoc>>(item.id);
  const fileId = readTags(item.appProperties)?.id ?? '';
  const isWanted = (field: Field) => wants(config, field.e, isPlainField(field));
  const change = async (lock: FieldLock, off: boolean, field: Field): Promise<Field> => {
    if (!isWanted(field)) return field;
    const { e, quote, value, ...rest } = field;
    const opened = (e ? await lock.open(fileId, field.key, e) : { value, quote }) as Json;
    if (off) return { ...rest, ...(opened as unknown as Pick<Field, 'value' | 'quote'>) };
    return { ...rest, value: null, quote: null, e: await lock.seal(fileId, field.key, opened) };
  };
  for (const path of ['suggestion', 'accepted'] as const) {
    const register = doc?.[path] as Register | undefined;
    const content = register?.v as unknown as { fields: Field[] } | null | undefined;
    if (!register || !Array.isArray(content?.fields) || !content.fields.some(isWanted)) continue;
    yield {
      path: [path],
      register,
      async next(lock, off) {
        const fields = await Promise.all(content.fields.map((one) => change(lock, off, one)));
        return replaces(register, { v: { ...content, fields } as unknown as Json });
      },
    };
  }
}

/** The values of one file that are not stored as they should be. */
function dueIn(v: OpenVault, item: DriveItem, config: LocksConfig): Part[] {
  const { kind } = readTags(item.appProperties) ?? {};
  const parts =
    kind === 'extraction'
      ? [...extractedIn(v, item, config)]
      : [...secretsOf(v, item)].filter(({ register: { e, v: value } }) =>
          wants(config, e, value !== null),
        );
  // Whoever can edit a file can write a time that nothing comes after.
  return parts.filter(({ register }) => timeAfter(register.t) !== null);
}

const documentsOf = (v: OpenVault): DriveItem[] => [
  ...v.model.items('record'),
  ...v.model.items('extraction'),
];

/** The files that still have to be rewritten. It reads signals. */
export function outstanding(v: OpenVault): DriveItem[] {
  const config = locksOf(v.model.vault.value);
  if (!config) return [];
  return documentsOf(v).filter(
    (item) => item.capabilities.canEdit && dueIn(v, item, config).length > 0,
  );
}

/** The files whose older versions have to go when locked fields are turned on. */
export function filesWithSecrets(v: OpenVault): string[] {
  const records = v.model.items('record').filter((item) => {
    // Also where somebody has removed a value: the versions before that still have it.
    for (const _ of secretsOf(v, item)) return true;
    return false;
  });
  const others = [...v.model.items('extraction'), ...rootSummaries(v).map(({ item }) => item)];
  return [...records, ...others].map(({ id }) => id);
}

/** The files of which Drive still has versions that must go. It reads signals. */
export const uncleaned = (v: OpenVault): Record<string, Register<string>> =>
  live(v.model.vault.value?.sealing ?? {});

const nowOf = ({ app }: OpenVault) => app.clock.now() + app.http.serverOffset();

async function changesFor(
  v: OpenVault,
  item: DriveItem,
  config: LocksConfig,
  lock: FieldLock,
): Promise<Change[]> {
  const made = await Promise.all(
    dueIn(v, item, config).map(async ({ next, path, register }): Promise<Change | null> => {
      try {
        return { path, before: register, after: await next(lock, config.off === true) };
      } catch {
        // Somebody has put in what nobody can open, which must not hold up the rest.
        return null;
      }
    }),
  );
  return made.filter((change) => change !== null);
}

/** Before the first value is sealed. Whoever comes next then knows which files to finish. */
async function mark(v: OpenVault, vaultDocId: string, ids: string[]): Promise<void> {
  const since = new Date(nowOf(v)).toISOString();
  await v.docs.edit({ fileId: vaultDocId }, (e) => {
    for (const id of ids) e.set(['sealing', id], since);
  });
  await v.docs.flush();
  if (v.docs.state(vaultDocId).peek() !== 'saved') {
    throw new GoogleError('offline', 0, 'the marks are not saved');
  }
}

async function rewrite(v: OpenVault, item: DriveItem, changes: Change[]): Promise<void> {
  let wasChanged = false;
  await v.docs.edit<Json>({ fileId: item.id }, (e, current) => {
    for (const { after, before, path } of changes) {
      // Somebody has written something else meanwhile. The next run takes care of that.
      if (canonicalJson(registerAt(current, path)) !== canonicalJson(before)) continue;
      e.adopt(path, after);
      wasChanged = true;
    }
  });
  const { kind } = readTags(item.appProperties) ?? {};
  // Or the history would take it for a change that was made in Google Drive itself.
  if (wasChanged && kind === 'record') {
    v.log({ type: 'record.save', page: recordOf(v, item).pageId });
  }
}

/** Deletes all versions before the one that is there now. */
async function deleteOlder(v: OpenVault, fileId: string): Promise<void> {
  const { drive } = v.app;
  const { headRevisionId } = await drive.get(fileId);
  const all = await drive.revisions(fileId);
  const head = all.findIndex(({ id }) => id === headRevisionId);
  for (const { id } of all.slice(0, Math.max(head, 0))) {
    await drive.deleteRevision(fileId, id).catch((error: unknown) => {
      if (!isMissing(error)) throw error;
    });
  }
}

export type OnProgress = (done: number, total: number) => void;

/** Whether something in there has to be sealed, as far as this device can tell. */
async function isDue(
  v: OpenVault,
  item: DriveItem | undefined,
  config: LocksConfig,
): Promise<boolean> {
  if (!item) return false;
  const lock = fieldLock.peek();
  const hasKey = lock?.kid === config.kid;
  const found = hasKey ? await changesFor(v, item, config, lock) : dueIn(v, item, config);
  return found.length > 0;
}

/** True when nothing is left to do for this file. */
async function clean(
  v: OpenVault,
  config: LocksConfig,
  [id, since]: [string, Register<string>],
  signal: AbortSignal,
): Promise<boolean> {
  const { clock } = v.app;
  // A device without the key only finishes what another one has begun.
  if (await isDue(v, v.model.item(id), config)) return false;
  await untilAborted(v.docs.settled(id), signal);
  const left = (Date.parse(since.v ?? '') || 0) + SETTLED_MS - nowOf(v);
  if (left > 0) await clock.sleep(Math.min(left, SETTLED_MS), signal);
  const { missing } = await v.feed.ingest([id]);
  if (missing.length > 0) return true;
  const item = v.model.item(id);
  if (!item?.capabilities.canEdit) return false;
  if (rootSummaries(v).some((summary) => summary.id === id)) {
    // It is made from the records, so they come first.
    const others = await Promise.all(outstanding(v).map((one) => isDue(v, one, config)));
    if (others.includes(true)) return false;
    if (savedSummary(v)?.id !== id) {
      // Of two, the older one counts, and this one can only go.
      if (!item.capabilities.canTrash) return false;
      await v.feed.ingest([await v.app.drive.update(id, { trashed: true })]);
      return true;
    }
    const { saveSummary } = await import('../summary/save.ts');
    await saveSummary(v, { sensitive: true }, signal);
  } else if (await isDue(v, item, config)) return false;
  await deleteOlder(v, id);
  return true;
}

async function run(v: OpenVault, signal: AbortSignal, onProgress?: OnProgress): Promise<void> {
  const [vaultDoc] = v.model.items('vaultdoc');
  const config = locksOf(v.model.vault.peek());
  if (!vaultDoc || !config) return;
  const lock = fieldLock.peek();
  const places = createLimit(4);
  let done = 0;
  let total = 0;
  const step = () => onProgress?.((done += 1), total);

  if (lock?.kid === config.kid) {
    const all = outstanding(v).map(
      async (item) => [item, await changesFor(v, item, config, lock)] as const,
    );
    const todo = (await Promise.all(all)).filter(([, changes]) => changes.length > 0);
    signal.throwIfAborted();
    if (todo.length > 0) {
      total = todo.length;
      onProgress?.(0, total);
      const ids = todo.map(([{ id }]) => id);
      if (!config.off) await mark(v, vaultDoc.id, ids);
      for (const [item, changes] of todo) {
        signal.throwIfAborted();
        await rewrite(v, item, changes);
        step();
      }
    }
  }
  if (config.off) return;

  const summaries = new Set(rootSummaries(v).map(({ id }) => id));
  const marks = Object.entries(uncleaned(v));
  if (marks.length === 0) return;
  total += marks.length;
  onProgress?.(done, total);
  const finished: typeof marks = [];
  const failures: unknown[] = [];
  const tidy = async (one: (typeof marks)[number]) => {
    try {
      if (await clean(v, config, one, signal)) finished.push(one);
    } catch (error) {
      failures.push(error);
    }
    step();
  };
  const [last, first] = [true, false].map((isLast) =>
    marks.filter(([id]) => summaries.has(id) === isLast),
  );
  await Promise.all((first ?? []).map((one) => places(() => tidy(one))));
  for (const one of last ?? []) await tidy(one);
  if (finished.length > 0) {
    await v.docs.edit({ fileId: vaultDoc.id }, (e) => {
      for (const [id, mark] of finished) {
        // Only this mark: another device may have set a newer one meanwhile, for a version since.
        e.adopt(['sealing', id], { v: null, del: true, t: timeAfter(mark.t) ?? mark.t, by: v.me });
      }
    });
  }
  signal.throwIfAborted();
  if (failures.length > 0) throw failures[0];
}

/**
 * Brings every stored value in line with whether locked fields are on: seals it with the key of now,
 * or puts it back in plain text. Then deletes the versions from before. It can be stopped at any
 * point, and any device of a full member goes on from there. The first part needs the key here.
 */
export async function sealVault(
  v: OpenVault,
  signal: AbortSignal,
  onProgress?: OnProgress,
): Promise<void> {
  await v.app.locks.run(`seal:${v.id}`, () => run(v, signal, onProgress));
}
