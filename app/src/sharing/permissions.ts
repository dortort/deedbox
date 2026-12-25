import type { Drive, NewPermission, Permission } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import { sameEmail } from './address.ts';
import { t } from './strings.ts';

const FOLDER = 'application/vnd.google-apps.folder';
const YEAR = 365 * 86_400_000;

/** Whether Google can end this permission by itself. It may still refuse, depending on the account. */
export function canExpire(
  p: { type: string; role: string },
  o: { isFolder: boolean; expiresAt: string; now: number },
): boolean {
  const left = Date.parse(o.expiresAt) - o.now;
  if (p.type !== 'user' && p.type !== 'group') return false;
  return left > 0 && left <= YEAR && (!o.isFolder || p.role === 'reader');
}

const isRefusal = (error: unknown, reason: string): error is GoogleError =>
  error instanceof GoogleError && error.reason === reason;

/**
 * Google answers a share whose email could not be sent like one that it refused. Only the list of
 * permissions tells them apart.
 */
async function sharedAnyway(
  drive: Drive,
  itemId: string,
  { emailAddress = '', role }: NewPermission,
): Promise<Permission | undefined> {
  const all = await drive.permissions.list(itemId);
  return all.find(
    (found) => sameEmail(found.emailAddress ?? '', emailAddress) && found.role === role,
  );
}

/**
 * Shares an item. `enforcedBy` tells who ends it: Google where it can, otherwise Deedbox at the
 * next open. With `emailFailed` the person has access but does not know about it.
 */
export async function grantWithExpiry(
  drive: Drive,
  itemId: string,
  p: NewPermission,
  expiresAt: string | null,
  now = Date.now(),
): Promise<{ permission: Permission; enforcedBy: 'drive' | 'app' | null; emailFailed: boolean }> {
  const create = async (expirationTime?: string) => {
    const wanted = { ...p, ...(expirationTime !== undefined && { expirationTime }) };
    try {
      return { permission: await drive.permissions.create(itemId, wanted), emailFailed: false };
    } catch (error) {
      if (!isRefusal(error, 'invalidSharingRequest') || p.notify === false) throw error;
      const permission = await sharedAnyway(drive, itemId, p);
      if (!permission) throw error;
      return { permission, emailFailed: true };
    }
  };

  if (expiresAt === null) return { ...(await create()), enforcedBy: null };
  const isFolder = (await drive.get(itemId)).mimeType === FOLDER;
  if (canExpire(p, { isFolder, expiresAt, now })) {
    try {
      const made = await create(expiresAt);
      return { ...made, enforcedBy: made.permission.expirationTime ? 'drive' : 'app' };
    } catch (error) {
      if (!isRefusal(error, 'cannotSetExpiration')) throw error;
    }
  }
  return { ...(await create()), enforcedBy: 'app' };
}

/** Why Google did not share something, or null when the failure is of another kind. */
export function explainRefusal(error: unknown): string | null {
  if (!(error instanceof GoogleError)) return null;
  if (error.reason === 'sharingRateLimitExceeded') return t('refusedLimit');
  if (error.reason === 'invalidSharingRequest' || error.kind === 'policy') {
    return t('refusedPolicy');
  }
  return error.kind === 'no-access' ? t('refusedRights') : null;
}
