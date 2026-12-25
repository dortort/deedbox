import { isKnownOutside, locksOf } from '../../vault/fieldLockState.ts';
import type { OpenVault } from '../../vault/open.ts';
import { canDismiss, dismiss, isDismissed } from '../../vault/ops/dismiss.ts';
import { mayHaveKey, overtaken, work } from './work.ts';

const OFFER = 'locked-fields';
const outsideKey = (v: OpenVault) => `locked-fields.key.${locksOf(v.model.vault.value)?.kid}`;

export const isOffered = (v: OpenVault): boolean =>
  mayHaveKey(v) && canDismiss(v) && !locksOf(v.model.vault.value) && !isDismissed(v, OFFER);

export const turnDownOffer = (v: OpenVault): Promise<void> => dismiss(v, OFFER);

export type Notice = 'overtaken' | 'overtakenPassphrase' | 'working' | 'outside';

/** What somebody has to know on every screen. It reads signals. */
export function noticeOf(v: OpenVault): Notice | null {
  if (overtaken.value) return overtaken.value === 'locks' ? 'overtaken' : 'overtakenPassphrase';
  if (work.value) return 'working';
  return isKnownOutside(v) && !isDismissed(v, outsideKey(v)) ? 'outside' : null;
}

export const turnDownKey = (v: OpenVault): Promise<void> => dismiss(v, outsideKey(v));
