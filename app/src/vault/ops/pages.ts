import { categoryOf, pageType } from '@deedbox/registry';
import { uuid } from '../../core/ids.ts';
import type { Json } from '../../core/json.ts';
import { GoogleError } from '../../google/http.ts';
import { isPassing } from '../../sync/converge.ts';
import { live } from '../../sync/registers.ts';
import { householdFolder } from '../bootstrap.ts';
import { findTagged } from '../find.ts';
import { PAGE_MIME } from '../formats.ts';
import type {
  FieldValue,
  FileEntry,
  PageDoc,
  PageItemIds,
  Register,
  Reminder,
  ReminderState,
  ServiceAccount,
} from '../formats.ts';
import type { OpenVault } from '../open.ts';
import { readTags, writeTags } from '../tags.ts';
import type { Tags } from '../tags.ts';
import { contentsOf, forgetTrashed, placePage, requireMove } from './place.ts';
import { noAccess, pageOf, timestamp, writePage, writeRecord } from './record.ts';
import type { Edited } from './record.ts';

export interface PageEditor {
  title(v: string): void;
  notes(v: string): void;
  type(v: string): void;
  archived(v: boolean): void;
  /**
   * With `restore`, a register the record once had, its value goes back as it was: it need not fit
   * the field, and it stays sensitive if it was.
   */
  field(
    key: string,
    v: FieldValue | null,
    o?: { src?: string; by?: 'pipeline'; restore?: Register },
  ): void;
  connection(pageId: string, v: { auto: boolean; label?: string } | null): void;
  /**
   * With `from`, the register its date comes from, it bears the time of that one. So devices that
   * derive the same write the same, and what a person has changed since wins. Taking it away then
   * keeps its state, because the date can come back.
   */
  reminder(id: string, v: Reminder | null, o?: { from?: Register<unknown> }): void;
  reminderState(id: string, patch: Partial<ReminderState>): void;
  file(fileId: string, patch: Partial<FileEntry> | null): void;
  removed(fileId: string): void;
  folder(folderId: string, v: { slot?: string; accountId?: string } | null): void;
  order(id: string, position: number): void;
  account(id: string, v: ServiceAccount | null): void;
  accountNumber(id: string, v: string | null): void;
}

/** Another tab may have made the record, and be about to save it. */
async function awaitRecord(v: OpenVault, pageId: string): Promise<void> {
  const queued = (await v.app.cache.outbox(v.id)).find(({ create }) => {
    const tags = readTags(create?.appProperties);
    return tags?.kind === 'record' && tags.id === pageId;
  });
  if (!queued) return;
  await v.docs.flush();
  const { found } = await v.feed.ingest([queued.fileId]);
  if (found.length === 0) throw new GoogleError('offline', 0, 'the page is not saved');
}

/** With an ID that exists, it makes only what is missing, so an interrupted run can be repeated. */
export async function createPage(
  v: OpenVault,
  i: {
    type: string;
    title: string;
    fields?: Record<string, FieldValue>;
    id?: string;
    itemIds?: PageItemIds;
  },
): Promise<string> {
  const cat = categoryOf(i.type)?.id;
  const title = i.title.trim();
  if (!cat || !pageType(i.type)) throw new RangeError(`unknown page type ${i.type}`);
  if (!title) throw new RangeError('a page needs a title');
  const { app, feed, model } = v;
  const id = i.id ?? uuid();
  const parent = await householdFolder(v, cat);
  if (!model.item(parent)?.capabilities.canAddChildren) throw noAccess('the category is read-only');

  await app.locks.run(`page:${id}`, async () => {
    const known = (kind: 'page' | 'record') =>
      model.items(kind).find(({ appProperties }) => readTags(appProperties)?.id === id)?.id;
    const isWhole = () => known('page') !== undefined && known('record') !== undefined;
    if (!isWhole() && i.itemIds) await feed.ingest([i.itemIds.folder, i.itemIds.record]);
    if (!isWhole() && i.id !== undefined) {
      await feed.ingest(await findTagged(v, { id }));
      if (known('record') === undefined) await awaitRecord(v, id);
    }

    const isNew = known('record') === undefined;
    const fresh = i.itemIds ? [i.itemIds.folder, i.itemIds.record] : await app.drive.ids(2);
    const folderId = known('page') ?? fresh[0] ?? '';
    const recordId = known('record') ?? fresh[1] ?? '';
    const tags = (rest: Omit<Tags, 'vault'>) => writeTags({ vault: v.id, id, cat, ...rest });
    if (known('page') === undefined) {
      const appProperties = tags({ kind: 'page' });
      const folder = { id: folderId, name: title, parents: [parent], appProperties };
      const made = await app.drive.createFolder(folder);
      const restore = made.trashed && made.capabilities.canTrash;
      await feed.ingest([restore ? await app.drive.update(folderId, { trashed: false }) : made]);
    }
    if (!isNew) return;
    const create = {
      name: 'page.json',
      parents: [folderId],
      mimeType: PAGE_MIME,
      appProperties: tags({ kind: 'record', type: i.type }),
    };
    const base = { kind: 'page', id, createdAt: timestamp(v) };
    const ref = { fileId: recordId, create, base };
    await writeRecord(v, { ref, pageId: id, type: i.type }, (e) => {
      e.type(i.type);
      e.title(title);
      for (const [key, value] of Object.entries(i.fields ?? {})) e.field(key, value);
    });
    v.log({ type: 'page.create', page: id, created: [folderId, recordId] });
  });
  return id;
}

type Registers = Record<string, Register> | undefined;

/** The keys whose register is another one than before. */
function changedKeys(before: unknown, after: unknown): string[] {
  const [old, now] = [before as Registers, after as Registers];
  const isSame = (key: string, { t, by }: Register) => old?.[key]?.t === t && old[key].by === by;
  return Object.entries(now ?? {}).flatMap(([key, register]) =>
    isSame(key, register) ? [] : [key],
  );
}

function text(doc: PageDoc | undefined): Registers {
  const registers = Object.entries(doc ?? {}).filter(([key]) => key === 'title' || key === 'notes');
  return Object.fromEntries(registers) as Registers;
}

function logEdits(v: OpenVault, pageId: string, { before, after }: Edited): void {
  const log = (type: string, data?: Record<string, Json>, o?: { id: string; by: string }) =>
    v.log({ type, page: pageId, ...o, ...(data && { data }) });
  const compare = (map: 'connections' | 'files') => {
    const [old, now] = [live<unknown>(before?.[map] ?? {}), live<unknown>(after?.[map] ?? {})];
    return {
      added: Object.keys(now).filter((id) => !old[id]),
      gone: Object.keys(old).filter((id) => !now[id]),
      isChanged: changedKeys(old, now).some((id) => old[id]),
    };
  };

  const [oldType, newType] = [before?.type?.v ?? '', after?.type?.v ?? ''];
  if (oldType !== newType) {
    const isMove = categoryOf(oldType) !== categoryOf(newType);
    log(isMove ? 'page.move' : 'page.type', { from: oldType, to: newType });
  }
  const isArchived = after?.archived?.v ?? false;
  if (isArchived !== (before?.archived?.v ?? false)) {
    log(isArchived ? 'page.archive' : 'page.restore');
  }
  const [oldReminders, newReminders] = [
    live(before?.reminders ?? {}),
    live(after?.reminders ?? {}),
  ];
  let isReminderChanged = false;
  let isDerived = false;
  for (const id of changedKeys(before?.reminders, after?.reminders)) {
    const register = after?.reminders?.[id];
    const [had, has] = [oldReminders[id] !== undefined, newReminders[id] !== undefined];
    if (!register || (!had && !has)) continue;
    const { by, t } = register;
    // It bears the time of the date that it comes from. Every device that sees this date derives
    // the same, so it is one event of whoever has set the date.
    const from = Object.values(after?.fields ?? {}).some(
      (field) => field.t === t && field.by === by,
    );
    const own = from && id.startsWith('auto:') ? { id: `${pageId}/${id}/${t}`, by } : undefined;
    if (own) isDerived = true;
    if (!has) log('reminder.remove', { id }, own);
    else if (!had) log('reminder.create', { id }, own);
    else if (own) log('page.update', { keys: ['reminders'] }, own);
    else isReminderChanged = true;
  }
  // Drive names the person whose device has saved it.
  if (isDerived) log('record.save');
  for (const id of changedKeys(before?.reminderState, after?.reminderState)) {
    const doneThrough = after?.reminderState[id]?.v?.doneThrough;
    // An earlier day is what undoing leaves.
    if (!doneThrough || doneThrough <= (before?.reminderState?.[id]?.v?.doneThrough ?? ''))
      continue;
    log('reminder.done', { id, doneThrough });
  }
  const connections = compare('connections');
  for (const id of connections.added) log('connection.add', { id });
  for (const id of connections.gone) log('connection.remove', { id });

  const keys = [
    ...changedKeys(text(before), text(after)),
    ...changedKeys(before?.fields, after?.fields),
    ...(['accounts', 'accountNumbers'] as const).filter(
      (map) => changedKeys(before?.[map], after?.[map]).length > 0,
    ),
    ...(compare('files').isChanged ? ['files'] : []),
    ...(isReminderChanged ? ['reminders'] : []),
    ...(connections.isChanged ? ['connections'] : []),
  ];
  if (keys.length > 0) log('page.update', { keys });
}

export async function editPage(
  v: OpenVault,
  pageId: string,
  change: (e: PageEditor) => void,
): Promise<void> {
  const { category } = pageOf(v, pageId);
  let isRetyped = false;
  const edited = await writePage(v, pageId, change, async ({ title, type }) => {
    if (title === '') throw new RangeError('a page needs a title');
    if (type === undefined) return;
    isRetyped = true;
    const cat = categoryOf(type)?.id;
    if (!cat || !pageType(type)) throw new RangeError(`unknown page type ${type}`);
    if (cat !== category) await requireMove(v, pageId, cat);
  });
  logEdits(v, pageId, edited);
  try {
    await placePage(v, pageId);
  } catch (error) {
    // A folder that keeps its old name for now does no harm, and the next edit tries again.
    if (isRetyped || !isPassing(error)) throw error;
  }
}

export function changeType(v: OpenVault, pageId: string, type: string): Promise<void> {
  return editPage(v, pageId, (e) => e.type(type));
}

export function archivePage(v: OpenVault, pageId: string, archived: boolean): Promise<void> {
  return editPage(v, pageId, (e) => e.archived(archived));
}

/** Does nothing when the page is gone already, so that an interrupted run can be repeated. */
export async function trashPage(v: OpenVault, pageId: string): Promise<void> {
  const page = v.model.pages.peek().get(pageId);
  if (!page) return;
  const { can, folderId, recordId } = page;
  if (folderId === null) throw noAccess('the folder of the page is not shared');
  if (!v.model.item(folderId)?.capabilities.canTrash) {
    if (!can.canEdit) throw noAccess('page is read-only');
    // Before the record hides the page, so that the event still finds its title.
    v.log({ type: 'page.trash', page: pageId });
    await writePage(v, pageId, (e) => e.removed(folderId));
    return;
  }
  await v.app.drive.update(folderId, { trashed: true });
  v.log({ type: 'page.trash', page: pageId });
  const inside = contentsOf(v, pageId).map(({ id }) => id);
  await forgetTrashed(v, [folderId, recordId, ...inside]);
}

export async function restorePage(v: OpenVault, pageId: string): Promise<void> {
  const { app, docs, feed, model } = v;
  const isOfPage = ({ appProperties }: { appProperties?: Record<string, string> }) =>
    readTags(appProperties)?.id === pageId;
  const folder = model.items('page').find(isOfPage);
  const record = model.items('record').find(isOfPage);
  if (folder && record) {
    const mark = docs.get<PageDoc>(record.id)?.removed?.[folder.id];
    if (!mark || mark.del) return;
    if (!record.capabilities.canEdit) throw noAccess('page is read-only');
    await docs.edit({ fileId: record.id }, (e) => e.del(['removed', folder.id]));
  } else {
    const [trashed] = await findTagged(v, { kind: 'page', id: pageId }, { trashed: true });
    if (trashed) await app.drive.update(trashed.id, { trashed: false });
    await feed.ingest(await findTagged(v, { id: pageId }));
    if (!model.pages.peek().has(pageId)) throw noAccess('page not found');
  }
  v.log({ type: 'page.restore', page: pageId });
}

/** `pageIds` are the pages of one category, in their new order. */
export async function reorderPages(
  v: OpenVault,
  category: string,
  pageIds: string[],
): Promise<void> {
  const [vaultDoc] = v.model.items('vaultdoc');
  if (!vaultDoc?.capabilities.canEdit) throw noAccess('the order of pages is read-only');
  const { pages } = v.model;
  const own = pageIds.filter((id) => pages.peek().get(id)?.category === category);
  await v.docs.edit({ fileId: vaultDoc.id }, (e) => {
    for (const [i, id] of own.entries()) e.set(['order', id], i);
  });
}
