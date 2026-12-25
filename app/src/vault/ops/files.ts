import type { DriveItem, NewItem } from '../../google/drive.ts';
import { uploadFile } from '../../google/upload.ts';
import type { UploadOptions } from '../../google/upload.ts';
import { isMissing } from '../../sync/converge.ts';
import { householdFolder } from '../bootstrap.ts';
import { collect, findTagged } from '../find.ts';
import type { FileEntry } from '../formats.ts';
import type { Page, VaultFile, VaultFolder } from '../model.ts';
import type { OpenVault } from '../open.ts';
import { NO_TAGS, writeTags } from '../tags.ts';
import type { Tags } from '../tags.ts';
import { forgetTrashed, relocate } from './place.ts';
import { defaultEntry, editablePage, noAccess, pageOf, timestamp, writePage } from './record.ts';

export type FileDest =
  { to: 'inbox' } | { to: 'page'; pageId: string; folderId?: string; slot?: string };

const MAX_HASHED_BYTES = 50 * 1024 ** 2;

function fileOf(v: OpenVault, fileId: string): VaultFile {
  const file = v.model.files.peek().get(fileId);
  if (!file) throw noAccess('file not found');
  return file;
}

function folderOf(v: OpenVault, folderId: string): VaultFolder {
  const folder = v.model.folders.peek().get(folderId);
  if (!folder) throw noAccess('folder not found');
  return folder;
}

function nameOf(text: string): string {
  const name = text.trim();
  if (!name) throw new RangeError('a name is needed');
  return name;
}

/** The first folder of a slot is made when something is put into it. */
async function slotFolder(v: OpenVault, pageId: string, slot: string): Promise<string> {
  const made = await v.app.locks.run(`slot:${pageId}/${slot}`, async () => {
    // The oldest, so that devices which both made one agree from then on.
    const known = () =>
      [...v.model.folders.peek().values()].find(
        (folder) => folder.pageId === pageId && folder.slot === slot && folder.can.canAddChildren,
      )?.id;
    const shown = known();
    if (shown) return shown;
    const def = pageOf(v, pageId).type?.slots?.find(({ id }) => id === slot);
    if (!def) throw new RangeError(`the page has no slot ${slot}`);
    // It may be from another device, or from a request whose answer was lost.
    await v.feed.ingest(await findTagged(v, { kind: 'folder', id: pageId, slot }));
    return known() ?? createFolder(v, pageId, def.folder, { slot });
  });
  return made ?? '';
}

/** What is put into a folder that a type of record suggests is taken for what belongs in there. */
function usualType(v: OpenVault, dest: FileDest): string | undefined {
  if (dest.to === 'inbox') return undefined;
  const { folderId, pageId } = dest;
  const id = folderId === undefined ? dest.slot : v.model.folders.peek().get(folderId)?.slot;
  const slot = pageOf(v, pageId).type?.slots?.find((other) => other.id === id);
  return slot?.accepts[0];
}

interface Destination {
  parent: string;
  tags: Pick<Tags, 'id' | 'cat' | 'status'>;
}

async function resolve(v: OpenVault, dest: FileDest): Promise<Destination> {
  if (dest.to === 'inbox') {
    // Named, so that a file on its way back loses them.
    const tags = {
      id: undefined,
      cat: undefined,
      status: 'inbox',
    } as unknown as Destination['tags'];
    return { parent: await householdFolder(v, 'inbox'), tags };
  }
  const { pageId, folderId, slot } = dest;
  const page = editablePage(v, pageId);
  const tags = { id: pageId, cat: page.category, status: 'filed' } as const;
  if (folderId !== undefined) {
    if (folderOf(v, folderId).pageId !== pageId) throw noAccess('the folder is of another page');
    return { parent: folderId, tags };
  }
  if (slot !== undefined) return { parent: await slotFolder(v, pageId, slot), tags };
  if (page.folderId === null) throw noAccess('the folder of the page is not shared');
  return { parent: page.folderId, tags };
}

/** Names the folder of a slot by the slot, which outlasts it. */
function lasting(v: OpenVault, dest: FileDest): FileDest {
  if (dest.to === 'inbox' || dest.folderId === undefined) return dest;
  const slot = v.model.folders.peek().get(dest.folderId)?.slot;
  return slot ? { to: 'page', pageId: dest.pageId, slot } : dest;
}

/** For an upload whose folder went into the trash meanwhile and took the file along. */
async function bringBack(v: OpenVault, dest: FileDest, id: string, from: string): Promise<void> {
  const { drive } = v.app;
  const page = dest.to === 'page' ? pageOf(v, dest.pageId) : null;
  const above = page ? [page.folderId, page.recordId].filter((known) => known !== null) : [];
  await v.feed.ingest([from, ...above]);
  const { parent } = await resolve(v, dest);
  const move = { addParents: [parent], removeParents: [from] };
  const item = parent === from ? null : await drive.update(id, move);
  if (!item || item.trashed) throw noAccess('the folder is in the trash');
  await v.feed.ingest([item]);
}

export interface UploadToOptions extends UploadOptions {
  source: string;
  docType?: string;
  msg?: string;
  /** Of `drive.ids`, so that a repeated upload cannot leave a second file. */
  id?: string;
  /** To show instead of the name of the file, which stays its original name. */
  name?: string;
}

/** Puts a new file where it belongs, whatever `make` takes its content from. */
async function addTo(
  v: OpenVault,
  dest: FileDest,
  o: Pick<UploadToOptions, 'source' | 'docType' | 'msg' | 'id'> & { from?: string },
  make: (create: Omit<NewItem, 'name'> & { id: string }) => Promise<DriveItem>,
): Promise<string> {
  const { source, msg, from } = o;
  const docType = o.docType ?? usualType(v, dest);
  const { app, feed } = v;
  const { parent, tags } = await resolve(v, dest);
  const id = o.id ?? (await app.drive.ids(1))[0] ?? '';
  const appProperties = writeTags({
    kind: 'file',
    vault: v.id,
    ...tags,
    src: source,
    ...(docType !== undefined && { type: docType }),
    ...(msg !== undefined && { msg }),
    ...(from !== undefined && { from }),
  });
  const again = lasting(v, dest);
  const made = await make({ id, parents: [parent], appProperties });
  if (made.trashed) await bringBack(v, again, id, parent);
  else await feed.ingest([made]);
  v.log({
    type: 'file.upload',
    file: id,
    created: [id],
    ...(dest.to === 'page' && { page: dest.pageId }),
  });
  if (dest.to === 'page') {
    const entry = { docType: docType ?? null, source, addedBy: v.me, addedAt: timestamp(v) };
    await writePage(v, dest.pageId, (e) => e.file(id, entry));
  }
  return id;
}

export function uploadTo(
  v: OpenVault,
  dest: FileDest,
  file: File,
  o: UploadToOptions,
): Promise<string> {
  const { onProgress, signal } = o;
  const options = { ...(onProgress && { onProgress }), ...(signal && { signal }) };
  const name = o.name ?? file.name;
  return addTo(v, dest, o, (create) =>
    uploadFile(v.app.upload, { ...create, name }, file, options),
  );
}

/** Copies a file of this person's Drive, which stays as it is. Google copies the content itself. */
export function copyTo(
  v: OpenVault,
  dest: FileDest,
  original: Pick<DriveItem, 'id' | 'name'>,
  o: Pick<UploadToOptions, 'source' | 'id'>,
): Promise<string> {
  const { id: from, name } = original;
  return addTo(v, dest, { ...o, from }, ({ appProperties, ...create }) =>
    v.app.drive.copy(from, {
      ...create,
      name,
      originalFilename: name,
      appProperties: { ...NO_TAGS, ...appProperties },
    }),
  );
}

/** The pages whose record says something about a file. */
function mentions(v: OpenVault, fileId: string): { page: Page; entry: FileEntry }[] {
  return [...v.model.pages.peek().values()].flatMap((page) => {
    const register = page.doc.files[fileId];
    return register?.v && !register.del ? [{ page, entry: register.v }] : [];
  });
}

/** Removes the second locations of a file, on the pages this person can edit. */
async function unlink(v: OpenVault, fileId: string): Promise<void> {
  for (const { page, entry } of mentions(v, fileId)) {
    if (entry.linkedFrom === undefined || !page.can.canEdit) continue;
    await dropShortcut(v, entry.shortcutId);
    await writePage(v, page.id, (e) => e.file(fileId, null));
  }
}

async function dropShortcut(v: OpenVault, id: string | undefined): Promise<void> {
  // Somebody else's shortcut stays in the folder. It is only a pointer, and the app ignores it.
  if (id === undefined || !v.model.item(id)?.capabilities.canTrash) return;
  try {
    await v.app.drive.update(id, { trashed: true });
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  await forgetTrashed(v, [id]);
}

/** Leaves these out when it is merged into an entry that has them. */
const NOT_LINKED = {
  linkedFrom: undefined,
  shortcutId: undefined,
} as unknown as Partial<FileEntry>;

const isHome = (entry: FileEntry) => entry.linkedFrom === undefined;

/** Safe to repeat after an interruption: what Drive has done already is not done again. */
export async function moveFile(v: OpenVault, fileId: string, dest: FileDest): Promise<void> {
  const file = fileOf(v, fileId);
  if (!file.can.canEdit) throw noAccess('file is read-only');
  const { parent, tags } = await resolve(v, dest);
  const wasInInbox = file.status === 'inbox';
  const said = mentions(v, fileId);
  const target = dest.to === 'page' ? dest.pageId : null;
  const left = said.filter((found) => isHome(found.entry) && found.page.id !== target);
  // After an interrupted run the file is there already, and the page it left still has its entry.
  const isThere = file.pageId === target;
  const here = isThere ? undefined : file.entry;
  const known = here ?? left[0]?.entry ?? file.entry ?? defaultEntry(file);
  const docType = known.docType ?? usualType(v, dest) ?? null;
  const isNew = docType !== known.docType;

  const moved = await relocate(v, fileId, {
    parent,
    tags: { ...tags, ...(isNew && typeTag(docType)) },
  });
  if (target === null) {
    await unlink(v, fileId);
  } else {
    const link = said.find(({ page, entry }) => page.id === target && !isHome(entry));
    await writePage(v, target, (e) => e.file(fileId, { ...known, ...NOT_LINKED, docType }));
    await dropShortcut(v, link?.entry.shortcutId);
    for (const { page, entry: other } of said) {
      const isStale = !isHome(other) && other.linkedFrom !== target;
      if (page.id === target || !isStale || !page.can.canEdit) continue;
      await writePage(v, page.id, (e) => e.file(fileId, { linkedFrom: target }));
    }
  }
  for (const { page } of left) {
    if (page.can.canEdit) await writePage(v, page.id, (e) => e.file(fileId, null));
  }
  if (!moved && left.length === 0) return;
  const page = target ?? file.pageId;
  const type = wasInInbox ? 'file.file' : 'file.move';
  v.log({ type, file: fileId, ...(page !== null && { page }) });
}

/** Named also when there is none, so that a type the file had goes. */
const typeTag = (docType: string | null) =>
  ({ type: docType ?? undefined }) as unknown as Pick<Tags, 'type'>;

/** Says what kind of document a file is, or that nobody knows. Safe to repeat, as `moveFile` is. */
export async function setFileType(
  v: OpenVault,
  fileId: string,
  docType: string | null,
): Promise<void> {
  const file = fileOf(v, fileId);
  if (!file.can.canEdit) throw noAccess('file is read-only');
  await relocate(v, fileId, { tags: typeTag(docType) });
  const shownOn = mentions(v, fileId).map(({ page }) => page.id);
  for (const id of new Set([...(file.pageId === null ? [] : [file.pageId]), ...shownOn])) {
    const page = v.model.pages.peek().get(id);
    if (!page?.can.canEdit) continue;
    const register = page.doc.files[fileId];
    const entry = register?.del ? null : register?.v;
    if (entry?.docType === docType) continue;
    await writePage(v, id, (e) => e.file(fileId, { ...(entry ?? defaultEntry(file)), docType }));
    v.log({ type: 'page.update', page: id, data: { keys: ['files'] } });
  }
}

/** Shows a filed file on a second page. A Drive shortcut stands for it in the folder there. */
export async function linkFile(v: OpenVault, fileId: string, pageId: string): Promise<void> {
  const file = fileOf(v, fileId);
  const page = editablePage(v, pageId);
  if (file.pageId === pageId) return;
  const { folderId } = page;
  if (file.pageId === null) throw new RangeError('a file in the Inbox has to be filed first');
  if (folderId === null) throw noAccess('the folder of the page is not shared');
  const { app, feed, model } = v;
  await app.locks.run(`link:${pageId}/${fileId}`, async () => {
    const isIt = (item: DriveItem) =>
      item.shortcutDetails?.targetId === fileId && item.parents?.[0] === folderId;
    let shortcut = model.items('shortcut').find(isIt);
    if (!shortcut) {
      // Drive gives no IDs for shortcuts in advance, so a repeated run has to look for its own.
      const query = `'${folderId}' in parents and shortcutDetails.targetId='${fileId}'`;
      const options = v.driveId === null ? {} : { driveId: v.driveId };
      [shortcut] = await collect(app.drive.list(query, options));
      shortcut ??= await app.drive.createShortcut(
        {
          name: file.item.name,
          parents: [folderId],
          appProperties: writeTags({ kind: 'shortcut', vault: v.id, id: pageId }),
        },
        fileId,
      );
      await feed.ingest([shortcut]);
    }
    const shortcutId = shortcut.id;
    const before = pageOf(v, pageId).doc.files[fileId];
    if (before && !before.del && before.v?.shortcutId === shortcutId) return;
    const entry = {
      ...(file.entry ?? defaultEntry(file)),
      addedBy: v.me,
      addedAt: timestamp(v),
      linkedFrom: file.pageId ?? '',
      shortcutId,
    };
    await writePage(v, pageId, (e) => e.file(fileId, entry));
    v.log({ type: 'file.file', file: fileId, page: pageId });
  });
}

/** Takes a file off a second page. It stays where it is filed. */
export async function unlinkFile(v: OpenVault, fileId: string, pageId: string): Promise<void> {
  const register = editablePage(v, pageId).doc.files[fileId];
  if (!register?.v || register.del || isHome(register.v)) return;
  await dropShortcut(v, register.v.shortcutId);
  await writePage(v, pageId, (e) => e.file(fileId, null));
  v.log({ type: 'page.update', page: pageId, data: { keys: ['files'] } });
}

export async function renameFile(v: OpenVault, fileId: string, text: string): Promise<void> {
  const name = nameOf(text);
  const file = fileOf(v, fileId);
  if (!file.can.canEdit) throw noAccess('file is read-only');
  if (name !== file.item.name) {
    await relocate(v, fileId, { name });
    v.log({
      type: 'file.rename',
      file: fileId,
      ...(file.pageId !== null && { page: file.pageId }),
    });
  }
  for (const shortcut of v.model.items('shortcut')) {
    if (shortcut.shortcutDetails?.targetId !== fileId || !shortcut.capabilities.canEdit) continue;
    if (shortcut.name === name) continue;
    await relocate(v, shortcut.id, { name });
  }
}

/** Trashes the file, or marks it for the app of its owner, since only they can in My Drive. */
export async function trashFile(v: OpenVault, fileId: string): Promise<void> {
  const file = v.model.files.peek().get(fileId);
  if (file) {
    const { can, item, pageId } = file;
    const page = pageId === null ? undefined : v.model.pages.peek().get(pageId);
    const event = {
      type: 'file.trash',
      file: fileId,
      ...(pageId !== null && { page: pageId }),
    };
    if (can.canTrash) {
      await v.app.drive.update(fileId, { trashed: true });
      v.log(event);
      await forgetTrashed(v, [fileId]);
    } else if (page?.can.canEdit) {
      v.log(event);
      await writePage(v, page.id, (e) => e.removed(fileId));
    } else if (pageId === null && can.canEdit) {
      v.log(event);
      await relocate(v, item.id, { tags: { status: 'removed' } });
    } else throw noAccess('file is read-only');
  }
  await forgetFile(v, fileId);
}

/** Also what an interrupted run has left of a file that is gone. */
async function forgetFile(v: OpenVault, fileId: string): Promise<void> {
  await unlink(v, fileId);
  for (const { page } of mentions(v, fileId)) {
    if (page.can.canEdit) await writePage(v, page.id, (e) => e.file(fileId, null));
  }
}

/** With an ID that exists, it makes only what is missing, so an interrupted run can be repeated. */
export async function createFolder(
  v: OpenVault,
  pageId: string,
  text: string,
  o: { slot?: string; accountId?: string; id?: string } = {},
): Promise<string> {
  const { app, feed, model } = v;
  const name = nameOf(text);
  const { category, folderId } = editablePage(v, pageId);
  if (folderId === null) throw noAccess('the folder of the page is not shared');
  const { id: given, ...rest } = o;
  if (given !== undefined && !model.item(given)) await feed.ingest([given]);
  const id = given ?? (await app.drive.ids(1))[0] ?? '';
  if (!model.item(id)) {
    const tags: Tags = {
      kind: 'folder',
      vault: v.id,
      id: pageId,
      cat: category,
      ...(o.slot !== undefined && { slot: o.slot }),
    };
    const create = { id, name, parents: [folderId], appProperties: writeTags(tags) };
    await feed.ingest([await app.drive.createFolder(create)]);
    v.log({ type: 'folder.create', page: pageId, created: [id] });
  }
  if (Object.keys(rest).length > 0) await writePage(v, pageId, (e) => e.folder(id, rest));
  return id;
}

export async function renameFolder(v: OpenVault, folderId: string, text: string): Promise<void> {
  const name = nameOf(text);
  const folder = folderOf(v, folderId);
  if (!folder.can.canEdit) throw noAccess('folder is read-only');
  if (name === folder.name) return;
  await relocate(v, folderId, { name });
  v.log({ type: 'page.update', page: folder.pageId, data: { keys: ['folders'] } });
}

/** Safe to repeat after an interruption, as trashFile is. */
export async function trashFolder(v: OpenVault, folderId: string): Promise<void> {
  const { files, folders, pages } = v.model;
  const folder = folders.peek().get(folderId);
  const inside = folder
    ? [...files.peek().values()].filter((file) => file.folderId === folderId).map(({ id }) => id)
    : await trashedInside(v, folderId);
  if (folder) {
    const { can, pageId } = folder;
    if (can.canTrash) {
      await v.app.drive.update(folderId, { trashed: true });
      await forgetTrashed(v, [folderId, ...inside]);
    } else {
      if (!pages.peek().get(pageId)?.can.canEdit) throw noAccess('folder is read-only');
      await writePage(v, pageId, (e) => e.removed(folderId));
    }
    v.log({ type: 'page.update', page: pageId, data: { keys: ['folders'] } });
  }
  for (const { can, doc, id } of pages.peek().values()) {
    const register = doc.folders[folderId];
    if (can.canEdit && register && !register.del) {
      await writePage(v, id, (e) => e.folder(folderId, null));
    }
  }
  for (const id of inside) await forgetFile(v, id);
}

/** Drive still tells what was in a folder that an interrupted run has trashed. */
async function trashedInside(v: OpenVault, folderId: string): Promise<string[]> {
  const options = { trashed: true, ...(v.driveId !== null && { driveId: v.driveId }) } as const;
  try {
    const found = await collect(v.app.drive.list(`'${folderId}' in parents`, options));
    return found.map(({ id }) => id);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

/** `ids` are file and folder IDs of the page, in their new order. */
export async function reorderFiles(v: OpenVault, pageId: string, ids: string[]): Promise<void> {
  await writePage(v, pageId, (e) => {
    for (const [i, id] of ids.entries()) e.order(id, i);
  });
}

/** A filed copy says more than one that still waits in the Inbox. */
function best(files: VaultFile[]): VaultFile | null {
  return files.find(({ status }) => status === 'filed') ?? files[0] ?? null;
}

export async function findDuplicate(v: OpenVault, file: File): Promise<VaultFile | null> {
  if (file.size > MAX_HASHED_BYTES) return null;
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  const files = [...v.model.files.peek().values()];
  return best(files.filter(({ item }) => item.sha256Checksum === hash));
}

/** The filed copy of a file that is in Drive already. Older files may only have an MD5. */
export function findDuplicateOf(v: OpenVault, fileId: string): VaultFile | null {
  const item = v.model.item(fileId);
  if (!item) return null;
  const others = [...v.model.files.peek().values()].filter(
    ({ id, status }) => id !== fileId && status === 'filed',
  );
  const same = (key: 'sha256Checksum' | 'md5Checksum') =>
    item[key] ? others.find((other) => other.item[key] === item[key]) : undefined;
  return same('sha256Checksum') ?? same('md5Checksum') ?? null;
}
