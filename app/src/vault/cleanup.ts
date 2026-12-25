import type { DriveItem, ItemUpdate } from '../google/drive.ts';
import { isMissing } from '../sync/converge.ts';
import { live } from '../sync/registers.ts';
import type { PageDoc } from './formats.ts';
import type { Model } from './model.ts';
import type { OpenVault } from './open.ts';
import { forgetTrashed } from './ops/place.ts';
import { readTags, TAG } from './tags.ts';

const CONTENTS = ['record', 'folder', 'file', 'shortcut'] as const;

function isWithin(model: Model, item: DriveItem | undefined, top: string): boolean {
  const parent = item?.parents?.[0];
  return parent !== undefined && (parent === top || isWithin(model, model.item(parent), top));
}

/** An item with what is in it, as far as this person sees it. */
function withContents(model: Model, id: string): string[] {
  const inside = CONTENTS.flatMap((kind) => model.items(kind)).filter((item) =>
    isWithin(model, item, id),
  );
  return [id, ...inside.map((item) => item.id)];
}

/**
 * What a record marks of its own. Whoever can edit one record must not have the owner's app trash
 * anything outside of it.
 */
function markedIn({ docs, model }: OpenVault, record: DriveItem): DriveItem[] {
  const top = record.parents?.[0];
  const pageId = readTags(record.appProperties)?.id;
  const folder = top === undefined ? undefined : model.item(top);
  const tags = readTags(folder?.appProperties);
  if (!folder || tags?.kind !== 'page' || tags.id !== pageId) return [];
  // Somebody who can only edit a document in the folder could pass it off as the record.
  const claims = model.items('record').filter((one) => readTags(one.appProperties)?.id === pageId);
  const mayOpen = new Set(folder.permissionIds);
  const isOfAll = record.permissionIds?.every((id) => mayOpen.has(id)) ?? true;
  if (claims[0]?.id !== record.id || !isOfAll) return [];
  const isOwn = (item: DriveItem) => item === folder || isWithin(model, item, folder.id);
  const marks = Object.keys(live(docs.get<PageDoc>(record.id)?.removed ?? {}));
  return marks.flatMap((id) => {
    const item = model.item(id);
    return item?.capabilities.canTrash && isOwn(item) ? [item] : [];
  });
}

const isMarkedInInbox = (model: Model, { appProperties, capabilities, parents }: DriveItem) =>
  readTags(appProperties)?.status === 'removed' &&
  capabilities.canTrash &&
  readTags(model.item(parents?.[0] ?? '')?.appProperties)?.kind === 'inbox';

/**
 * In My Drive only its owner can trash an item. Others have marked these as removed, and this is
 * the app of the owner. The mark goes too, or what somebody restores in Drive would be trashed again.
 */
export async function trashRemoved(v: OpenVault, signal: AbortSignal): Promise<void> {
  const { app, docs, model } = v;
  let failure: unknown;
  /** True when it is in the trash or gone. One that fails does not stop the others. */
  const trash = async (id: string, rest: ItemUpdate = {}): Promise<boolean> => {
    signal.throwIfAborted();
    const known = withContents(model, id);
    try {
      await app.drive.update(id, { ...rest, trashed: true });
    } catch (error) {
      if (!isMissing(error)) {
        failure ??= error;
        return false;
      }
    }
    await forgetTrashed(v, known);
    return true;
  };

  for (const record of model.items('record')) {
    const gone: string[] = [];
    for (const { id } of markedIn(v, record)) if (await trash(id)) gone.push(id);
    if (gone.length === 0 || !record.capabilities.canEdit) continue;
    await docs.edit({ fileId: record.id }, (e) => {
      for (const id of gone) e.del(['removed', id]);
    });
  }
  for (const item of model.items('file')) {
    if (!isMarkedInInbox(model, item)) continue;
    await trash(item.id, { appProperties: { [TAG.status]: 'inbox' } });
  }
  if (failure !== undefined) throw failure;
}
