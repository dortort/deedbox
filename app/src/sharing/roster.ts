import type { Json } from '../core/json.ts';
import { GoogleError } from '../google/http.ts';
import type { Editor } from '../sync/docs.ts';
import { live } from '../sync/registers.ts';
import { completeVault } from '../vault/bootstrap.ts';
import type { AccessDoc, Member } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';

type Members = Record<string, Member>;

function membersOf(doc: AccessDoc | null | undefined): Members {
  const members = Object.entries(live(doc?.members ?? {}));
  return Object.fromEntries(
    members.flatMap(([id, { v: member }]) => (member ? [[id, member]] : [])),
  );
}

export const sameEmail = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** By Google's clock, which decides when access ends. */
export const nowOf = ({ app }: Pick<OpenVault, 'app'>): number =>
  app.clock.now() + app.http.serverOffset();

/** Who has access, by their `permissionId`. Empty for a partial member, who may not know. */
export function rosterOf(v: OpenVault): Members {
  return membersOf(v.model.system<AccessDoc>('access').value);
}

const NOBODY: Member = {
  email: '',
  name: '',
  pageId: null,
  role: 'partial',
  scope: [],
  grants: [],
  manifestId: null,
  invitedAt: '',
  expiresAt: null,
  enforcedBy: null,
};

/** Without a connection or a token the change waits on this device, like any other. */
async function refresh({ app, feed }: OpenVault, fileId: string): Promise<void> {
  const signedIn = app.auth.state.peek();
  if (signedIn.status !== 'active' || signedIn.expiresAt <= app.clock.now()) return;
  try {
    await feed.ingest([fileId]);
  } catch (error) {
    if (!(error instanceof GoogleError && error.kind === 'offline')) throw error;
  }
}

/** For a change that `putMember` cannot make, such as one of several people at once. */
export async function editRoster(
  v: OpenVault,
  change: (e: Editor, members: Members) => void,
): Promise<void> {
  if (v.model.items('access').length === 0) await completeVault(v);
  const [file] = v.model.items('access');
  if (!file) throw new GoogleError('no-access', 404, 'the household has no roster here');
  // One person is one register, so writing what this device last saw would undo another's change.
  await refresh(v, file.id);
  await v.docs.edit<AccessDoc>({ fileId: file.id }, (e, current) => change(e, membersOf(current)));
}

const put = (e: Editor, memberId: string, member: Member) =>
  e.set(['members', memberId], member as unknown as Json);

/** Changes what the roster says about somebody, or adds them. */
export function putMember(v: OpenVault, memberId: string, patch: Partial<Member>): Promise<void> {
  const invitedAt = new Date(nowOf(v)).toISOString();
  return editRoster(v, (e, members) =>
    put(e, memberId, { ...NOBODY, invitedAt, ...members[memberId], ...patch }),
  );
}

/** Like `putMember`, but nothing happens when another device has just taken them off the roster. */
export function patchMember(v: OpenVault, memberId: string, patch: Partial<Member>): Promise<void> {
  return editRoster(v, (e, members) => {
    const member = members[memberId];
    if (member) put(e, memberId, { ...member, ...patch });
  });
}

/** Takes somebody off the roster. What Drive lets them do is not touched. */
export function dropMember(v: OpenVault, memberId: string): Promise<void> {
  return editRoster(v, (e, members) => {
    if (members[memberId]) e.del(['members', memberId]);
  });
}

/**
 * Moves somebody to the key Drive knows them by. In one edit, so that they are never there twice or
 * not at all. Under the new key they may have access already, which then stays as it is.
 */
export function rekeyMember(v: OpenVault, from: string, to: string): Promise<void> {
  return editRoster(v, (e, members) => {
    const member = members[from];
    if (!member || from === to) return;
    const { legacy } = member;
    put(e, to, { ...member, ...members[to], ...(legacy && { legacy }) });
    e.del(['members', from]);
  });
}
