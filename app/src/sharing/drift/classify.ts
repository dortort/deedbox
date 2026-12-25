import type { DriveItem } from '../../google/drive.ts';
import type { Member } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { readTags } from '../../vault/tags.ts';
import type { TagKind } from '../../vault/tags.ts';
import { chainOf, ownerOf } from '../members/access.ts';
import { planGrants } from '../members/plan.ts';

/** Where Google Drive and the roster do not agree, by what the cached items say. */
export type Mismatch =
  | { kind: 'unknown'; itemId: string; permissionId: string }
  /** Its folder no longer passes on who has access. */
  | { kind: 'limited'; itemId: string }
  | { kind: 'missing'; itemId: string; memberId: string };

export interface Household extends Pick<OpenVault, 'id' | 'driveId' | 'me' | 'model'> {
  items: readonly DriveItem[];
  members: Record<string, Member>;
  now: number;
}

/** Shared with whoever has the link, on purpose. */
const NOT_CHECKED = new Set<TagKind | undefined>(['linkcopy', 'shortcut']);

/** Who is meant to have access to what, compared with who has it. */
export function classify(h: Household): Mismatch[] {
  const { id: rootId, driveId, me, items, members, now } = h;
  const byId = new Map(items.map((item) => [item.id, item]));
  const everywhere = new Set([me]);
  /** What was given to each partial member, which counts for everything in it as well. */
  const given = new Map<string, Set<string>>();
  const missing: Mismatch[] = [];
  for (const [memberId, member] of Object.entries(members)) {
    if (member.role === 'owner' || member.role === 'full') everywhere.add(memberId);
    const plan = planGrants(h, member).map(({ itemId }) => (itemId === driveId ? rootId : itemId));
    if (member.role === 'partial') given.set(memberId, new Set(plan));
    const hasEnded = member.expiresAt !== null && Date.parse(member.expiresAt) <= now;
    // Those have a name for a key until they are let in.
    if (memberId === me || memberId.includes(':') || hasEnded) continue;
    const gap = plan.find((itemId) => {
      const permissionIds = byId.get(itemId)?.permissionIds;
      return permissionIds !== undefined && !permissionIds.includes(memberId);
    });
    if (gap !== undefined) missing.push({ kind: 'missing', itemId: gap, memberId });
  }

  const unknown = new Map<string, Set<string>>();
  const limited: Mismatch[] = [];
  for (const item of items) {
    if (NOT_CHECKED.has(readTags(item.appProperties)?.kind)) continue;
    const chain = chainOf((id) => byId.get(id), item);
    // What is around it is not known here, so neither is who has access from there.
    if (chain.at(-1)?.id !== rootId) continue;
    if (item.inheritedPermissionsDisabled) limited.push({ kind: 'limited', itemId: item.id });
    // In a shared drive Google tells whether an item was shared by itself.
    if (item.hasAugmentedPermissions === false && item.id !== rootId) continue;
    const owners = new Set(chain.map(ownerOf));
    const isMeant = (id: string) =>
      everywhere.has(id) || owners.has(id) || chain.some((one) => given.get(id)?.has(one.id));
    unknown.set(item.id, new Set((item.permissionIds ?? []).filter((id) => !isMeant(id))));
  }

  // In a folder they are the same ones again.
  const isTopmost = (itemId: string, permissionId: string) => {
    const [, ...around] = chainOf((id) => byId.get(id), byId.get(itemId) as DriveItem);
    return !around.some(({ id }) => unknown.get(id)?.has(permissionId));
  };
  const outside = [...unknown].flatMap(([itemId, ids]) =>
    [...ids]
      .filter((permissionId) => isTopmost(itemId, permissionId))
      .map((permissionId): Mismatch => ({ kind: 'unknown', itemId, permissionId })),
  );
  return [...outside, ...limited, ...missing];
}
