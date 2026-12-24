import { canonicalJson } from '../../core/json.ts';
import { collect } from '../find.ts';
import type { Register } from '../formats.ts';
import type { VaultFolder } from '../model.ts';
import type { OpenVault } from '../open.ts';
import { laterSide, resolveSides } from './connections.ts';
import type { Connection } from './connections.ts';
import { moveFile, trashFolder } from './files.ts';
import { timestamp } from './record.ts';

/** An upload can go on for a week, as long as Google keeps its session, and a day to start it. */
const UPLOAD_LIFE = 8 * 86_400_000;

/** What each record lacks, by the ID of the page at the other end. */
function findOneSided(v: OpenVault): Map<string, Map<string, Register<Connection>>> {
  const pages = v.model.pages.peek();
  const lacking = new Map<string, Map<string, Register<Connection>>>();
  for (const page of pages.values()) {
    for (const [otherId, here] of Object.entries(page.doc.connections)) {
      const other = pages.get(otherId);
      if (!other) continue;
      const there = other.doc.connections[page.id];
      const winner = laterSide(here, there);
      if (!winner) continue;
      const isSame = (side: typeof here | undefined) =>
        canonicalJson(resolveSides(side, undefined)) ===
        canonicalJson(resolveSides(winner, undefined));
      for (const [end, side, to] of [
        [page, here, otherId],
        [other, there, page.id],
      ] as const) {
        if (!end.can.canEdit || isSame(side)) continue;
        lacking.set(end.recordId, (lacking.get(end.recordId) ?? new Map()).set(to, winner));
      }
    }
  }
  return lacking;
}

async function repairSides(v: OpenVault, signal: AbortSignal): Promise<void> {
  for (const [fileId, connections] of findOneSided(v)) {
    signal.throwIfAborted();
    // With its own time, or it would win against a change that a device offline has yet to send.
    await v.docs.edit({ fileId }, (e) => {
      for (const [to, register] of connections) e.adopt(['connections', to], register);
    });
  }
}

/** The folders of one slot, the oldest first, where there is more than one. */
function findTwins(v: OpenVault): VaultFolder[][] {
  const pages = v.model.pages.peek();
  const bySlot = new Map<string, VaultFolder[]>();
  for (const folder of v.model.folders.peek().values()) {
    if (folder.slot === null || !pages.get(folder.pageId)?.can.canEdit) continue;
    const key = `${folder.pageId}/${folder.slot}`;
    bySlot.set(key, [...(bySlot.get(key) ?? []), folder]);
  }
  return [...bySlot.values()].filter((folders) => folders.length > 1);
}

/** Two devices that fill a slot at the same moment both make its folder. */
async function mergeTwins(v: OpenVault, signal: AbortSignal): Promise<void> {
  for (const folders of findTwins(v)) {
    const kept = folders.find(({ can }) => can.canAddChildren);
    if (!kept) continue;
    const { id: folderId, pageId } = kept;
    for (const twin of folders.filter(({ id }) => id !== folderId)) {
      const inside = [...v.model.files.peek().values()].filter((file) => file.folderId === twin.id);
      for (const file of inside.filter(({ can }) => can.canEdit)) {
        signal.throwIfAborted();
        await moveFile(v, file.id, { to: 'page', pageId, folderId });
      }
      signal.throwIfAborted();
      // An upload that is still on its way into the folder cannot be seen, and would end in the trash.
      const madeAt = Date.parse(v.model.item(twin.id)?.createdTime ?? '');
      if (!(Date.parse(timestamp(v)) - madeAt > UPLOAD_LIFE)) continue;
      // Asked of Drive, because another device may have put something in that is not known here yet.
      const driveId = v.driveId === null ? {} : { driveId: v.driveId };
      const left = await collect(v.app.drive.list(`'${twin.id}' in parents`, driveId));
      if (left.length === 0) await trashFolder(v, twin.id);
    }
  }
}

/** Completes connections that only one page has, and joins folders that exist twice. */
export async function repairConnections(v: OpenVault, signal: AbortSignal): Promise<void> {
  // An old copy could make a connection that somebody has removed since look like the newer side.
  await v.feed.poll();
  if (!v.editable.peek() || v.feed.status.peek() === 'waiting') return;
  await repairSides(v, signal);
  await mergeTwins(v, signal);
}
