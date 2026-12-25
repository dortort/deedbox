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

/** Somebody can open the household because of a folder that it is in, which is not Deedbox's. */
const FROM_AROUND = 'they have it from a folder around it';

export const isFromAround = (error: unknown): boolean =>
  error instanceof GoogleError && error.reason === FROM_AROUND;

/** For after everything that Deedbox can end has ended: rejects when somebody still has access. */
export function expectNoAccess(v: OpenVault, itemId: string, permissionId: string): void {
  if (v.model.item(itemId)?.permissionIds?.includes(permissionId)) {
    throw new GoogleError('no-access', 403, FROM_AROUND);
  }
}

/** One access on one item, with the item and the folders around it. */
type IsLeft = (chain: readonly DriveItem[], permissionId: string) => boolean;

/** The topmost items that somebody still has access to. What is in them may be open from there. */
function leftIn(items: readonly DriveItem[], isLeft: IsLeft): [DriveItem, string][] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const itemOf = (id: string) => byId.get(id);
  const isOpen = (item: DriveItem, id: string) =>
    item.permissionIds?.includes(id) === true && isLeft(chainOf(itemOf, item), id);
  return items.flatMap((item) => {
    const parent = byId.get(item.parents?.[0] ?? '');
    return (item.permissionIds ?? [])
      .filter((id) => isOpen(item, id) && !(parent && isOpen(parent, id)))
      .map((id): [DriveItem, string] => [item, id]);
  });
}

/** What someone owns stays theirs, with what is in their folders: Google lets nobody take that. */
const isOwnedBy = (chain: readonly DriveItem[], permissionId: string) =>
  chain.some((one) => ownerOf(one) === permissionId);

/** Takes away what is left, until there is nothing more that was given on an item itself. */
async function endAll(
  v: OpenVault,
  isLeft: IsLeft,
  end: (item: DriveItem, permissionId: string) => Promise<boolean>,
): Promise<void> {
  for (;;) {
    let ended = 0;
    for (const [item, permissionId] of leftIn(await refreshAccess(v), isLeft)) {
      if (!(await end(item, permissionId))) continue;
      ended += 1;
      const tags = readTags(item.appProperties);
      // Nobody else can open it, so it would only be listed as if it still worked.
      if (tags?.kind === 'linkcopy' && tags.id) await endLink(v, tags.id);
    }
    if (ended === 0) return;
  }
}

/** Ends what somebody was given on single items besides `keep`, by whomever. */
export function sweep(v: OpenVault, memberId: string, keep: readonly string[] = []): Promise<void> {
  const isLeft: IsLeft = (chain, id) =>
    id === memberId && !isOwnedBy(chain, id) && !chain.some((one) => keep.includes(one.id));
  return endAll(v, isLeft, (item, id) => revoke(v, item.id, id));
}

const isOfOthers =
  (v: OpenVault): IsLeft =>
  (chain, id) =>
    // In a shared drive Google tells whether an item was shared by itself.
    id !== v.me && !isOwnedBy(chain, id) && chain[0]?.hasAugmentedPermissions !== false;

/** Whether anybody else can open any of these, whom the roster may not even know. */
export const isOpenToOthers = (v: OpenVault, items: readonly DriveItem[]): boolean =>
  leftIn(items, isOfOthers(v)).length > 0;

/**
 * Ends every access that others have, also what was given in Google Drive itself. An item of
 * somebody else is theirs to share.
 */
export async function endAllOthers(v: OpenVault): Promise<void> {
  const isLeft = isOfOthers(v);
  await endAll(v, isLeft, async (item, id) => {
    try {
      return await revoke(v, item.id, id);
    } catch (error) {
      if (item.ownedByMe || !isDenied(error)) throw error;
      return false;
    }
  });
  const root = v.model.item(v.id);
  // The members of a shared drive are for its managers to remove.
  if (!root || v.driveId !== null) return;
  for (const [{ id }, permissionId] of leftIn([root], isLeft)) expectNoAccess(v, id, permissionId);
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
  // Google may end only some of the permissions of somebody, and Deedbox the others.
  const hasEnd = async () => {
    const all = await permissions.list(itemId);
    return all.find(({ id }) => id === memberId)?.expirationTime !== undefined;
  };
  const ends = (before === 'drive' || (before === 'app' && (await hasEnd()))) && {
    expirationTime: null,
  };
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
