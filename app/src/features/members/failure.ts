import { GoogleError } from '../../google/http.ts';
import { isDenied, isFromAround } from '../../sharing/members/access.ts';
import { explainRefusal } from '../../sharing/permissions.ts';
import { explain } from '../../shell/attempt.ts';
import type { Member } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

export interface Failure {
  text: string;
  /** Google Drive itself may let them do what it does not let Deedbox do. */
  isDenied: boolean;
  isFromAround: boolean;
}

/** What a shared drive has besides the reasons of every other share. */
function explainDrive(error: unknown, wanted: Member['role'] | undefined): string | null {
  const kind = error instanceof GoogleError ? error.kind : null;
  if (kind === 'policy' && wanted === 'full') return t('driveRefuses');
  return kind === 'no-access' && wanted === 'partial' ? t('driveRights') : null;
}

/** `wanted` is the access that could not be given. */
export function failureOf(
  v: Pick<OpenVault, 'driveId'>,
  error: unknown,
  failed: string,
  wanted?: Member['role'],
): Failure {
  const ofDrive = v.driveId === null ? null : explainDrive(error, wanted);
  return {
    text: ofDrive ?? explainRefusal(error) ?? explain(error, failed),
    isDenied: isDenied(error),
    isFromAround: isFromAround(error),
  };
}
