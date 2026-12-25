import type { App } from '../app.ts';
import type { About, Permission } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import type { GoogleErrorKind } from '../google/http.ts';
import type { Member } from './formats.ts';
import { readTags } from './tags.ts';

/** Google does not say it of every account. Without a yes, only a drive that exists can be used. */
export const canMakeDrives = (about: Pick<About, 'canCreateDrives'> | null): boolean =>
  about?.canCreateDrives === true;

/** Why a household cannot be made in a folder. */
export type FolderProblem =
  /** It is, or is in, a household that Deedbox has made. */
  | 'household'
  /** The person can only look. */
  | 'read-only'
  | 'trashed';

/** A folder a household could be made in, with everybody who will be able to read it. */
export interface HouseholdPlace {
  id: string;
  name: string;
  driveId: string | null;
  problem: FolderProblem | null;
  /** Everybody else with access. Null when Google does not tell it. */
  others: Permission[] | null;
}

const REFUSED: readonly GoogleErrorKind[] = ['no-access', 'policy', 'invalid', 'scope'];

export const isRefusal = (error: unknown): error is GoogleError =>
  error instanceof GoogleError && REFUSED.includes(error.kind);

/** The members of the drive. The folder can say it where the drive itself is not open to the app. */
async function accessTo(
  { drive }: App,
  id: string,
  driveId: string | null,
): Promise<Permission[] | null> {
  for (const place of driveId === null || driveId === id ? [id] : [driveId, id]) {
    try {
      return await drive.permissions.list(place);
    } catch (error) {
      if (!isRefusal(error)) throw error;
    }
  }
  return null;
}

export async function lookAtFolder(app: App, folderId: string): Promise<HouseholdPlace> {
  const state = app.auth.state.peek();
  const me = state.status === 'signed-out' ? null : state.account.memberId;
  const { id, name, driveId = null, ...folder } = await app.drive.get(folderId);
  const problem = folder.trashed
    ? 'trashed'
    : readTags(folder.appProperties)
      ? 'household'
      : folder.capabilities.canAddChildren
        ? null
        : 'read-only';
  const access = problem === null ? await accessTo(app, id, driveId) : null;
  const others = access?.filter((permission) => permission.id !== me) ?? null;
  return { id, name, driveId, problem, others };
}

/** They can already look at the household, but not write in it. */
export const onlyReads = ({ role }: Permission): boolean =>
  role === 'reader' || role === 'commenter';

/** The roster names people. A group or a link is in no roster, so only the person can decide on it. */
export function membersOf(others: readonly Permission[], now: number): Record<string, Member> {
  const people = others.filter(({ type }) => type === 'user');
  return Object.fromEntries(
    people.map(({ id, emailAddress = '', displayName = '', expirationTime }): [string, Member] => [
      id,
      {
        email: emailAddress,
        name: displayName,
        pageId: null,
        role: 'full',
        scope: [],
        grants: [],
        manifestId: null,
        invitedAt: new Date(now).toISOString(),
        expiresAt: expirationTime ?? null,
        enforcedBy: expirationTime ? 'drive' : null,
      },
    ]),
  );
}
