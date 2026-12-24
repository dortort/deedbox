import type { DriveItem, ItemUpdate } from '../../google/drive.ts';
import { isMissing } from '../../sync/converge.ts';
import { householdFolder } from '../bootstrap.ts';
import type { VaultFile, VaultFolder } from '../model.ts';
import type { OpenVault } from '../open.ts';
import { changeTags, readTags } from '../tags.ts';
import type { Tags } from '../tags.ts';
import { noAccess, pageOf } from './record.ts';

export interface Place {
  parent?: string;
  name?: string;
  tags?: Partial<Tags>;
}

const TRIES = 3;

/** One update with everything that differs, and none when nothing does. True if it moved. */
export async function relocate(v: OpenVault, id: string, to: Place): Promise<boolean> {
  const { drive } = v.app;
  for (let tries = 1; ; tries++) {
    // From Drive, because a move has to name the folder the item is in now.
    const item = await drive.get(id);
    const tags = readTags(item.appProperties);
    const changed = tags && to.tags && changeTags(item.appProperties, { ...tags, ...to.tags });
    const moves = to.parent !== undefined && !item.parents?.includes(to.parent);
    if (moves && !item.parents) throw noAccess('the folder it is in is not shared');
    const update: ItemUpdate = {
      ...(to.name !== undefined && to.name !== item.name && { name: to.name }),
      ...(changed && { appProperties: changed }),
      ...(moves && { addParents: [to.parent ?? ''], removeParents: item.parents ?? [] }),
    };
    const isSame = Object.keys(update).length === 0;
    try {
      await v.feed.ingest([isSame ? item : await drive.update(id, update)]);
      return moves;
    } catch (error) {
      // Somebody else moved it in between, and it is no longer in the folder named here.
      if (!moves || !isMissing(error) || tries === TRIES) throw error;
    }
  }
}

/** Refuses a move before anything is written, when the folder cannot follow. */
export async function requireMove(v: OpenVault, pageId: string, category: string): Promise<void> {
  const { folderId } = pageOf(v, pageId);
  const folder = folderId === null ? undefined : v.model.item(folderId);
  const target = v.model.item(await householdFolder(v, category));
  const parent = folder?.parents?.[0];
  if (!folder?.capabilities.canEdit || parent === undefined || !v.model.item(parent)) {
    throw noAccess('the folder of the page cannot be moved');
  }
  if (!target?.capabilities.canAddChildren) throw noAccess('the category is read-only');
}

export function contentsOf(v: OpenVault, pageId: string): (VaultFile | VaultFolder)[] {
  const { files, folders } = v.model;
  const everything = [...files.peek().values(), ...folders.peek().values()];
  return everything.filter((found) => found.pageId === pageId);
}

/** Brings the folder of a page, and the tags of all that is in it, in line with its record. */
export async function placePage(v: OpenVault, pageId: string): Promise<void> {
  const { category: cat, doc, folderId, recordId, title } = pageOf(v, pageId);
  const type = doc.type.v ?? '';
  const { model } = v;
  const inside = contentsOf(v, pageId);
  const differ = (id: string, tags: Partial<Tags>) => {
    const has = model.item(id)?.appProperties;
    const known = readTags(has);
    return known !== null && changeTags(has, { ...known, ...tags }) !== null;
  };
  const folder = folderId === null ? undefined : model.item(folderId);
  if (folder?.capabilities.canEdit) {
    const parentKind = readTags(model.item(folder.parents?.[0] ?? '')?.appProperties);
    const isElsewhere = parentKind?.kind === 'category' && parentKind.cat !== cat;
    const parent = isElsewhere ? { parent: await householdFolder(v, cat) } : {};
    const name = title || folder.name;
    if (isElsewhere || name !== folder.name || differ(folder.id, { cat })) {
      await relocate(v, folder.id, { ...parent, name, tags: { cat } });
    }
  }
  if (differ(recordId, { cat, type })) await relocate(v, recordId, { tags: { cat, type } });
  const outdated = inside.filter(({ id, can }) => can.canEdit && differ(id, { cat }));
  await Promise.all(outdated.map(({ id }) => relocate(v, id, { tags: { cat } })));
}

/** Takes items out of the model at once. Drive has trashed them with the folder they are in. */
export async function forgetTrashed(v: OpenVault, ids: string[]): Promise<void> {
  const items = ids.flatMap((id): DriveItem[] => {
    const item = v.model.item(id);
    return item ? [{ ...item, trashed: true }] : [];
  });
  await v.feed.ingest(items);
}
