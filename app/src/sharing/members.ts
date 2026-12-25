import { GoogleError } from '../google/http.ts';
import { appAddress } from '../summary/document/address.ts';
import { ensureLogs } from '../vault/bootstrap.ts';
import type { Member } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';
import { sameEmail } from './address.ts';
import { endLinksOf } from './links.ts';
import {
  createManifest,
  endManifest,
  invitationPath,
  manifestsOf,
  reconcileManifests,
} from './manifests.ts';
import {
  expectNoAccess,
  isDenied,
  ownerOf,
  refreshAccess,
  revoke,
  sweep,
  updateGrant,
  whoEnforces,
} from './members/access.ts';
import type { Enforcer } from './members/access.ts';
import { diffGrants, homeOf, planGrants } from './members/plan.ts';
import type { Grant, Known } from './members/plan.ts';
import { t } from './members/invitation/strings.ts';
import { grantWithExpiry } from './permissions.ts';
import { dropMember, nowOf, patchMember, putMember, rekeyMember, rosterOf } from './roster.ts';

export type Access = Pick<Member, 'role' | 'scope' | 'expiresAt'>;

export interface NewInvitation {
  email: string;
  role: 'full' | 'partial';
  scope: Member['scope'];
  expiresAt: string | null;
  pageId: string | null;
}

export interface Invited {
  joinUrl: string;
  /** They have access, but Google could not send them the email. */
  emailFailed: boolean;
  /** Where to let them into the shared drive by hand, when Google does not let Deedbox do it. */
  manageUrl: string | null;
}

/** The key of somebody who still has to be added to the shared drive by hand. */
const PENDING = 'pending:';
const LEGACY = 'legacy:';

export const isPending = (memberId: string): boolean => memberId.startsWith(PENDING);

/** Google Drive's own window for the folder or the shared drive, from which its members open. */
export const manageUrl = (v: Pick<OpenVault, 'id' | 'driveId'>): string =>
  `https://drive.google.com/drive/folders/${encodeURIComponent(homeOf(v))}`;

export const joinUrlOf = (manifestId: string, email: string): string =>
  appAddress(invitationPath(manifestId, email));

/** Whether Google does not share with this account at all. */
export const isRefused = (error: unknown): boolean =>
  error instanceof GoogleError && error.kind === 'invalid';

function memberIn(v: OpenVault, memberId: string): Member {
  const member = rosterOf(v)[memberId];
  if (!member) throw new RangeError('nobody has this ID');
  if (member.role === 'owner' || memberId === v.me) {
    throw new RangeError('the access of the owner and of oneself cannot be changed');
  }
  return member;
}

function planFor(v: OpenVault, to: Pick<Member, 'role' | 'scope' | 'manifestId'>): Grant[] {
  const plan = planGrants(v, to);
  if (plan.every(({ itemId }) => itemId === to.manifestId))
    throw new RangeError('nothing to share');
  return plan;
}

const logged = (
  memberId: string,
  { name, email, role }: Pick<Member, 'name' | 'email' | 'role'>,
) => ({
  member: memberId,
  name: name || email,
  role,
});

/** Writes down who has access, and makes what a member needs besides the permissions. */
async function enlist(v: OpenVault, memberId: string, member: Member): Promise<void> {
  await putMember(v, memberId, member);
  await provide(v, memberId);
}

/** Makes what a member on the roster still lacks. Does nothing when all of it is there. */
export async function provide(v: OpenVault, memberId: string): Promise<void> {
  const member = rosterOf(v)[memberId];
  if (!member) return;
  const hasLog = v.model.items('activity').some(({ name }) => name === `${memberId}.jsonl`);
  if (member.role === 'full' && !hasLog) await ensureLogs(v, [memberId]);
  const [there] = manifestsOf(v, memberId).filter(({ id }) => id === member.manifestId);
  const isShared = member.role === 'full' || there?.permissionIds?.includes(memberId) !== false;
  if (there && isShared) return;
  const manifestId = await createManifest(v, memberId, member);
  const isOwn = member.role === 'partial';
  const others = member.grants.filter(({ itemId }) => itemId !== manifestId);
  const grants = isOwn ? [...others, { itemId: manifestId, permissionId: memberId }] : others;
  if (member.manifestId === manifestId && grants.length === member.grants.length) return;
  await patchMember(v, memberId, { manifestId, grants });
}

async function save(v: OpenVault): Promise<void> {
  await v.docs.flush();
  await refreshAccess(v);
}

/**
 * Shares the household or parts of it with a Google Account, and tells the person by one email of
 * Google. Repeating it for the same address finishes what was interrupted.
 */
export async function invite(v: OpenVault, i: NewInvitation): Promise<Invited> {
  const { app } = v;
  const email = i.email.trim();
  const access: Access = {
    role: i.role,
    scope: i.role === 'full' ? [] : i.scope,
    expiresAt: i.expiresAt,
  };
  const [key, before] =
    Object.entries(rosterOf(v)).find(([, m]) => sameEmail(m.email, email)) ?? [];
  const isKnown = key !== undefined && before?.role !== 'legacy' && !isPending(key);
  if (isKnown) {
    await changeMember(v, key, access);
    if (i.pageId !== null) await patchMember(v, key, { pageId: i.pageId });
    const manifestId = rosterOf(v)[key]?.manifestId ?? '';
    return { joinUrl: joinUrlOf(manifestId, email), emailFailed: false, manageUrl: null };
  }

  const manifestId = before?.manifestId ?? (await app.drive.ids(1))[0] ?? '';
  const joinUrl = joinUrlOf(manifestId, email);
  const plan = planFor(v, { ...access, manifestId: null });
  const state = app.auth.state.peek();
  const inviter = state.status === 'signed-out' ? '' : state.account.name;
  const emailMessage = t('mail', {
    inviter,
    household: v.model.vault.peek()?.name.v ?? '',
    link: joinUrl,
    email,
  });

  const given: { itemId: string; permissionId: string; enforcedBy: Enforcer }[] = [];
  let name = '';
  let emailFailed = false;
  const undo = () =>
    Promise.allSettled(given.map(({ itemId, permissionId }) => revoke(v, itemId, permissionId)));
  try {
    for (const [n, { itemId, role }] of plan.entries()) {
      // The email goes last, so that nobody is told of something that Google then refuses.
      const told = n === plan.length - 1 ? { emailMessage } : { notify: false };
      const permission = { type: 'user', role, emailAddress: email, ...told } as const;
      const made = await grantWithExpiry(app.drive, itemId, permission, i.expiresAt, nowOf(v));
      given.push({ itemId, permissionId: made.permission.id, enforcedBy: made.enforcedBy });
      name = made.permission.displayName ?? name;
      emailFailed ||= made.emailFailed;
    }
  } catch (error) {
    await undo();
    // Its rules keep this address out, whoever tries to add them.
    const isForbidden = error instanceof GoogleError && error.kind === 'policy';
    if (v.driveId === null || i.role !== 'full' || !isDenied(error) || isForbidden) throw error;
    const id = key && isPending(key) ? key : `${PENDING}${crypto.randomUUID()}`;
    if (key !== undefined) await rekeyMember(v, key, id);
    await putMember(v, id, {
      ...access,
      enforcedBy: whoEnforces(i.expiresAt, ['app']),
      email,
      name: before?.name ?? '',
      pageId: i.pageId,
      manifestId,
    });
    await v.docs.flush();
    v.log({ type: 'member.invite', data: logged(id, { name: '', email, role: i.role }) });
    return { joinUrl, emailFailed: true, manageUrl: manageUrl(v) };
  }

  const memberId = given[0]?.permissionId ?? '';
  const known = rosterOf(v)[memberId];
  if (key !== undefined) await rekeyMember(v, key, memberId);
  if (known) {
    // One person can have several addresses.
    await changeMember(v, memberId, access);
    const id = rosterOf(v)[memberId]?.manifestId ?? manifestId;
    return { joinUrl: joinUrlOf(id, email), emailFailed, manageUrl: null };
  }
  const member: Member = {
    ...access,
    email,
    name: before?.name || name || email,
    pageId: i.pageId ?? before?.pageId ?? null,
    grants: given.map(({ itemId, permissionId }) => ({ itemId, permissionId })),
    manifestId,
    invitedAt: new Date(nowOf(v)).toISOString(),
    enforcedBy: whoEnforces(
      i.expiresAt,
      given.map(({ enforcedBy }) => enforcedBy),
    ),
    ...(before?.legacy && { legacy: before.legacy }),
  };
  try {
    await enlist(v, memberId, member);
  } catch (error) {
    if (isDenied(error) || isRefused(error)) await endAccess(v, memberId, member);
    throw error;
  }
  v.log({ type: 'member.invite', data: logged(memberId, member) });
  await save(v);
  const made = rosterOf(v)[memberId]?.manifestId ?? manifestId;
  return { joinUrl: joinUrlOf(made, email), emailFailed, manageUrl: null };
}

/**
 * Gives somebody other access than they had. With what they have already, it repairs whatever part
 * of it is missing. Access is taken away before any is given, so a failure in between leaves less.
 */
export async function changeMember(v: OpenVault, memberId: string, to: Access): Promise<void> {
  const member = memberIn(v, memberId);
  if (member.role === 'legacy' || isPending(memberId)) {
    throw new RangeError('they have no access that could be changed');
  }
  const next: Access = {
    role: to.role,
    scope: to.role === 'full' ? [] : to.scope,
    expiresAt: to.expiresAt,
  };
  const { app } = v;
  await refreshAccess(v);
  const plan = planFor(v, { ...next, manifestId: member.manifestId });
  const has = (itemId: string) =>
    v.model.item(itemId === v.driveId ? v.id : itemId)?.permissionIds?.includes(memberId) === true;
  const recorded = member.grants.map(({ itemId }) => ({ itemId, role: null }));
  const had: Known[] = [...recorded, ...planGrants(v, member)].filter(({ itemId }) => has(itemId));
  const { remove, change, add } = diffGrants(had, plan);

  // Somebody who sees a part has no list of links with which they could end theirs.
  if (member.role === 'full' && next.role === 'partial') await endLinksOf(v, memberId);
  for (const itemId of remove) await revoke(v, itemId, memberId);
  if (remove.length > 0 && next.role === 'partial') {
    const keep = plan.map(({ itemId }) => itemId);
    await sweep(v, memberId, keep);
    // The list must not say that they see a part while they see everything.
    if (member.role === 'full') expectNoAccess(v, v.id, memberId);
  }

  const until = { expiresAt: next.expiresAt, before: member.enforcedBy };
  const enforcers: Enforcer[] = [];
  const give = async ({ itemId, role }: Grant) => {
    const permission = { type: 'user', role, emailAddress: member.email, notify: false } as const;
    const made = await grantWithExpiry(app.drive, itemId, permission, next.expiresAt, nowOf(v));
    enforcers.push(made.enforcedBy);
  };
  for (const grant of plan) {
    if (add.includes(grant)) await give(grant);
    else if (member.expiresAt === next.expiresAt && !change.includes(grant)) {
      enforcers.push(member.enforcedBy);
    } else {
      try {
        enforcers.push(await updateGrant(v, grant, memberId, until));
      } catch (error) {
        // It has this access only from a folder around it.
        const isInherited =
          error instanceof GoogleError &&
          (error.status === 404 || error.reason.startsWith('cannotModifyInherited'));
        if (!isInherited) throw error;
        await give(grant);
      }
    }
  }

  await patchMember(v, memberId, {
    ...next,
    grants: plan.map(({ itemId }) => ({ itemId, permissionId: memberId })),
    enforcedBy: whoEnforces(next.expiresAt, enforcers),
  });
  await provide(v, memberId);
  await reconcileManifests(v);
  const after = rosterOf(v)[memberId] ?? member;
  if (
    JSON.stringify([member.role, member.scope, member.expiresAt]) !==
    JSON.stringify([after.role, after.scope, after.expiresAt])
  ) {
    v.log({ type: 'member.change', data: logged(memberId, after) });
  }
  await save(v);
}

async function endAccess(v: OpenVault, memberId: string, member: Member): Promise<void> {
  await endLinksOf(v, memberId);
  await revoke(v, homeOf(v), memberId);
  const { manifestId } = member;
  // The one to the list goes last: until then their app can still tell what happened.
  const grants = member.grants.toSorted(
    (a, b) => Number(a.itemId === manifestId) - Number(b.itemId === manifestId),
  );
  for (const { itemId } of grants) if (itemId !== homeOf(v)) await revoke(v, itemId, memberId);
  await sweep(v, memberId);
  expectNoAccess(v, v.id, memberId);
  for (const { id } of manifestsOf(v, memberId)) await endManifest(v, id);
  await strike(v, memberId, member);
}

/** Takes somebody off the roster, except who is to get the household one day. */
async function strike(v: OpenVault, memberId: string, member: Member): Promise<void> {
  if (!member.legacy || member.role === 'legacy') return dropMember(v, memberId);
  await patchMember(v, memberId, {
    role: 'legacy',
    scope: [],
    grants: [],
    manifestId: null,
    expiresAt: null,
    enforcedBy: null,
  });
  await rekeyMember(v, memberId, `${LEGACY}${crypto.randomUUID()}`);
}

/** What this person owns in the household, which stays theirs. */
export function ownedBy(v: OpenVault, memberId: string): string[] {
  const owned = [...v.model.items('file'), ...v.model.items('page')];
  return owned.filter((item) => ownerOf(item) === memberId).map(({ id }) => id);
}

/**
 * Ends somebody's access at once. What they have added stays, and `stillOwns` names the files and
 * folders among it that belong to their account. `expired` is for access that was to end by itself.
 */
export async function removeMember(
  v: OpenVault,
  memberId: string,
  o: { expired?: string } = {},
): Promise<{ stillOwns: string[] }> {
  const member = memberIn(v, memberId);
  if (member.role === 'legacy' || isPending(memberId)) await strike(v, memberId, member);
  else await endAccess(v, memberId, member);
  const { expired } = o;
  v.log({
    type: 'member.remove',
    data: { ...logged(memberId, member), ...(expired !== undefined && { expired }) },
    // Every device of the owner may be the one that ends it.
    ...(expired !== undefined && { id: `expired:${memberId}:${expired}` }),
  });
  await v.docs.flush();
  return { stillOwns: ownedBy(v, memberId) };
}
