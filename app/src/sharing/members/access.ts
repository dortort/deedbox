import type { DriveItem } from '../../google/drive.ts';
import { GoogleError } from '../../google/http.ts';
import { isMissing } from '../../sync/converge.ts';
import { findTagged } from '../../vault/find.ts';
import type { Member } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { readTags } from '../../vault/tags.ts';
import { endLink } from '../links.ts';
import { missingGrants } from '../manifests.ts';
import { canExpire } from '../permissions.ts';
import { nowOf } from '../roster.ts';
import type { Grant } from './plan.ts';

const FOLDER = 'application/vnd.google-apps.folder';

export type Enforcer = Member['enforcedBy'];

/** An item and the folders it is in, as far as this person can see them. */
export function chainOf(
  itemOf: (id: string) => DriveItem | undefined,
  item: DriveItem,
): DriveItem[] {
  const parent = itemOf(item.parents?.[0] ?? '');
  return parent ? [item, ...chainOf(itemOf, parent)] : [item];
}

export const ownerOf = ({ owners }: DriveItem): string | undefined => owners?.[0]?.permissionId;

/**
 * Takes a permission away that was given on this very item. False when there was none any more.
 * Rejects when somebody keeps access that this person cannot end.
 */
export async function revoke(v: OpenVault, itemId: string, permissionId: string): Promise<boolean> {
  const { drive } = v.app;
  try {
    await drive.permissions.delete(itemId, permissionId);
    return true;
  } catch (error) {
    if (!(error instanceof GoogleError)) throw error;
    if (error.reason.startsWith('cannotModifyInherited')) return false;
    if (itemId === v.driveId && isDenied(error)) {
      // Deedbox may not even see the drive. What is in it shows whether anybody still has access.
      const { permissionIds } = await drive.get(v.id);
      if (permissionIds?.includes(permissionId) !== false) throw error;
      return false;
    }
    // Google says the same of a permission that is gone and of an item that is out of reach.
    if (error.status !== 404 || missingGrants(v).peek().includes(itemId)) throw error;
    return false;
  }
}

/** Shows this device who has access now, for the whole household. */
export async function refreshAccess(v: OpenVault): Promise<DriveItem[]> {
  const items = await findTagged(v, {});
  await v.feed.ingest(items);
  return items;
}

/**
 * Ends what somebody was given on single items besides `keep`, by whomever. What they own stays
 * theirs, together with what is in their folders: Google lets nobody take that away.
 */
export async function sweep(
  v: OpenVault,
  memberId: string,
  keep: readonly string[] = [],
): Promise<void> {
  for (;;) {
    const items = await refreshAccess(v);
    const byId = new Map(items.map((item) => [item.id, item]));
    const isLeft = (item: DriveItem) =>
      item.permissionIds?.includes(memberId) === true &&
      !chainOf((id) => byId.get(id), item).some(
        (one) => keep.includes(one.id) || ownerOf(one) === memberId,
      );
    // Only the topmost ones: what is in them may have it from there.
    const left = items.filter((item) => {
      const parent = byId.get(item.parents?.[0] ?? '');
      return isLeft(item) && !(parent && isLeft(parent));
    });
    let ended = 0;
    for (const { id, appProperties } of left) {
      if (!(await revoke(v, id, memberId))) continue;
      ended += 1;
      const tags = readTags(appProperties);
      // Nobody else can open it, so it would only be listed as if it still worked.
      if (tags?.kind === 'linkcopy' && tags.id) await endLink(v, tags.id);
    }
    if (ended === 0) return;
  }
}

/** Changes the role and the end of a permission that is there. Returns who ends it. */
export async function updateGrant(
  v: OpenVault,
  { itemId, role }: Grant,
  memberId: string,
  until: { expiresAt: string | null; before: Enforcer },
): Promise<Enforcer> {
  const { expiresAt, before } = until;
  const { permissions } = v.app.drive;
  // A shared drive is not among the items.
  const isFolder = (v.model.item(itemId)?.mimeType ?? FOLDER) === FOLDER;
  if (
    expiresAt !== null &&
    canExpire({ type: 'user', role }, { isFolder, expiresAt, now: nowOf(v) })
  ) {
    try {
      await permissions.update(itemId, memberId, { role, expirationTime: expiresAt });
      return 'drive';
    } catch (error) {
      if (!(error instanceof GoogleError && error.reason === 'cannotSetExpiration')) throw error;
    }
  }
  const ends = before === 'drive' && { expirationTime: null };
  await permissions.update(itemId, memberId, { role, ...ends });
  return expiresAt === null ? null : 'app';
}

/** Google where it ends every permission, else Deedbox. */
export function whoEnforces(expiresAt: string | null, by: readonly Enforcer[]): Enforcer {
  if (expiresAt === null) return null;
  return by.every((one) => one === 'drive') ? 'drive' : 'app';
}

/** Whether this error means that Google does not let this person do it, as opposed to a failure. */
export function isDenied(error: unknown): boolean {
  return (
    isMissing(error) || (error instanceof GoogleError && ['policy', 'scope'].includes(error.kind))
  );
}
