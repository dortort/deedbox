import { computed, signal } from '@preact/signals';
import type { ReadonlySignal, Signal } from '@preact/signals';
import type { Permission } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import type { Member, ScopeItem } from '../vault/formats.ts';
import type { TagKind } from '../vault/tags.ts';
import type { OpenVault } from '../vault/open.ts';
import { dismiss, isDismissed } from '../vault/ops/dismiss.ts';
import { readTags } from '../vault/tags.ts';
import { classify } from './drift/classify.ts';
import type { Mismatch } from './drift/classify.ts';
import { endManifest, manifestsOf, reconcileManifests } from './manifests.ts';
import { homeOf } from './members/plan.ts';
import { isDenied, nowOf, refreshAccess, revoke } from './members/access.ts';
import { isPending, isRefused, provide, removeMember, sameEmail } from './members.ts';
import { putMember, rekeyMember, rosterOf } from './roster.ts';

export type Finding =
  /** Null when Google does not tell this person who it is. */
  | { kind: 'outside'; id: string; itemId: string; permissionId: string; who: Permission | null }
  | { kind: 'limited'; id: string; itemId: string }
  | { kind: 'missing'; id: string; itemId: string; memberId: string };

interface State {
  found: Signal<Finding[]>;
  shown: ReadonlySignal<Finding[]>;
  /** By item and by who has access, so that Google is asked again only when that has changed. */
  lists: Map<string, Permission[] | null>;
}

const states = new WeakMap<OpenVault, State>();

function stateOf(v: OpenVault): State {
  let state = states.get(v);
  if (!state) {
    const found = signal<Finding[]>([]);
    const shown = computed(() => found.value.filter(({ id }) => !isDismissed(v, id)));
    state = { found, shown, lists: new Map() };
    states.set(v, state);
  }
  return state;
}

/** What was changed in Google Drive itself and nobody has accepted, as the last check found it. */
export function driftOf(v: OpenVault): ReadonlySignal<Finding[]> {
  return stateOf(v).shown;
}

const allItems = ({ model }: OpenVault) => KINDS.flatMap((kind) => model.items(kind));

const KINDS: TagKind[] = [
  'vault',
  'vaultdoc',
  'system',
  'access',
  'manifest',
  'activity',
  'links',
  'score',
  'inbox',
  'category',
  'page',
  'record',
  'folder',
  'file',
  'extraction',
];

const mismatches = (v: OpenVault): Mismatch[] =>
  classify({
    id: v.id,
    driveId: v.driveId,
    me: v.me,
    model: v.model,
    items: allItems(v),
    members: rosterOf(v),
    now: nowOf(v),
  });

/** Null when Google does not tell this person. */
async function listOf(v: OpenVault, itemId: string): Promise<Permission[] | null> {
  const { lists } = stateOf(v);
  const key = [itemId, ...(v.model.item(itemId)?.permissionIds ?? [])].join(' ');
  const known = lists.get(key);
  if (known !== undefined) return known;
  let list: Permission[] | null = null;
  try {
    list = await v.app.drive.permissions.list(itemId);
  } catch (error) {
    if (!isDenied(error)) throw error;
  }
  lists.set(key, list);
  return list;
}

/** Somebody who was on the roster by their address and is in the shared drive now. */
async function admit(v: OpenVault, who: Permission): Promise<boolean> {
  const [key] =
    Object.entries(rosterOf(v)).find(
      ([id, { email }]) => isPending(id) && sameEmail(email, who.emailAddress ?? ''),
    ) ?? [];
  if (key === undefined) return false;
  await rekeyMember(v, key, who.id);
  await putMember(v, who.id, {
    ...(who.displayName !== undefined && { name: who.displayName }),
    grants: [{ itemId: homeOf(v), permissionId: who.id }],
  });
  await provide(v, who.id);
  return true;
}

/** Does what an invitation or a removal has left undone, because it was interrupted. */
async function finish(v: OpenVault): Promise<void> {
  for (const { id, capabilities } of manifestsOf(v, null)) {
    if (capabilities.canTrash) await endManifest(v, id);
  }
  // One person does it, or two devices could make the same files.
  if (v.role !== 'owner') return;
  for (const [memberId, { role }] of Object.entries(rosterOf(v))) {
    const isMember = (role === 'full' || role === 'partial') && !isPending(memberId);
    if (!isMember || memberId === v.me) continue;
    try {
      await provide(v, memberId);
    } catch (error) {
      if (!isDenied(error) && !isRefused(error)) throw error;
    }
  }
}

/** Compares Google Drive with the roster. Google is asked only about what does not fit. */
export async function checkDrift(v: OpenVault): Promise<void> {
  await finish(v);
  const found: Finding[] = [];
  for (const one of mismatches(v)) {
    const { itemId } = one;
    if (one.kind !== 'unknown') {
      const what = one.kind === 'missing' ? one.memberId : 'limited';
      found.push({ ...one, id: `drift:${itemId}:${what}` });
      continue;
    }
    const { permissionId } = one;
    const list = await listOf(v, itemId);
    const who = list?.find(({ id }) => id === permissionId) ?? null;
    if (list && !who) {
      // They have lost it since the item was read.
      await v.feed.ingest([itemId]);
      continue;
    }
    if (who && itemId === v.id && (await admit(v, who))) continue;
    found.push({
      kind: 'outside',
      id: `drift:${itemId}:${permissionId}`,
      itemId,
      permissionId,
      who,
    });
  }
  stateOf(v).found.value = found;
}

/** Ends an access that was given in Google Drive. */
export async function endOutside(
  v: OpenVault,
  { itemId, permissionId, who }: Extract<Finding, { kind: 'outside' }>,
): Promise<void> {
  const isMembership = itemId === v.id && v.driveId !== null && who?.inherited !== false;
  await revoke(v, isMembership ? homeOf(v) : itemId, permissionId);
  await refreshAccess(v);
  if (v.model.item(itemId)?.permissionIds?.includes(permissionId)) {
    throw new GoogleError('no-access', 403, 'they have it from a folder around it');
  }
  await checkDrift(v);
}

const EDITS = new Set(['writer', 'fileOrganizer', 'organizer']);

/** The part of the household that an item stands for, if somebody can be given just that. */
function partOf(v: OpenVault, itemId: string, access: ScopeItem['access']): ScopeItem | null {
  const tags = readTags(v.model.item(itemId)?.appProperties);
  if (tags?.kind === 'file') return { kind: 'file', id: itemId, access };
  if (tags?.kind === 'page' && tags.id) return { kind: 'page', id: tags.id, access };
  if (tags?.kind === 'category' && tags.cat) return { kind: 'category', id: tags.cat, access };
  return null;
}

/** What accepting an access makes of somebody. Null when they are only not mentioned any more. */
export function acceptedAs(v: OpenVault, finding: Finding): Pick<Member, 'role' | 'scope'> | null {
  if (finding.kind !== 'outside' || finding.who?.type !== 'user') return null;
  const { itemId, who, permissionId } = finding;
  const canEdit = EDITS.has(who.role);
  if (itemId === v.id) return canEdit ? { role: 'full', scope: [] } : null;
  const part = partOf(v, itemId, canEdit ? 'edit' : 'view');
  const { scope = [] } = rosterOf(v)[permissionId] ?? {};
  return part && { role: 'partial', scope: [...scope, part] };
}

/** Puts somebody on the roster with what they have, or says that it is fine as it is. */
export async function accept(v: OpenVault, finding: Finding): Promise<void> {
  const as = acceptedAs(v, finding);
  if (finding.kind !== 'outside' || !finding.who || !as) return dismiss(v, finding.id);
  const { itemId, permissionId, who } = finding;
  const before = rosterOf(v)[permissionId];
  const name = who.displayName ?? who.emailAddress ?? '';
  const grant = { itemId: itemId === v.id ? homeOf(v) : itemId, permissionId };
  const expiresAt = before?.expiresAt ?? who.expirationTime ?? null;
  await putMember(v, permissionId, {
    ...as,
    ...(!before && { name, email: who.emailAddress ?? '' }),
    grants: [...(before?.grants ?? []), grant],
    expiresAt,
    enforcedBy: expiresAt === null ? null : who.expirationTime ? 'drive' : 'app',
  });
  await provide(v, permissionId);
  await reconcileManifests(v);
  v.log({
    type: before ? 'member.change' : 'member.invite',
    data: { member: permissionId, name: before?.name ?? name, role: as.role, accepted: true },
  });
  await v.docs.flush();
  await checkDrift(v);
}

/** Ends the access of those whose time is up, where Google does not do it by itself. */
export async function endExpired(v: OpenVault): Promise<void> {
  const due = () =>
    Object.entries(rosterOf(v)).flatMap(([id, { role, expiresAt }]) =>
      expiresAt !== null && role !== 'owner' && id !== v.me && Date.parse(expiresAt) <= nowOf(v)
        ? [{ id, expiresAt }]
        : [],
    );
  if (due().length === 0) return;
  // Somebody may have given them more time on another device.
  await v.feed.ingest(v.model.items('access').map(({ id }) => id));
  const failed: unknown[] = [];
  for (const { id, expiresAt } of due()) {
    try {
      await removeMember(v, id, { expired: expiresAt });
    } catch (error) {
      failed.push(error);
    }
  }
  // Only Google Drive can end those, which the list of people says.
  const other = failed.find((error) => !isDenied(error));
  if (other) throw other;
}
