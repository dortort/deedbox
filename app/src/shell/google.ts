import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import { AccountMismatch, SignInError } from '../core/errors.ts';
import { loadGis } from '../google/gis.ts';
import { t } from './strings.ts';

const status = signal<'loading' | 'ready' | 'failed'>('loading');
/** A sign-in window only opens from a click when Google's library is already here. */
export const googleLibrary: ReadonlySignal<'loading' | 'ready' | 'failed'> = status;

export async function loadGoogle(load: () => Promise<void> = loadGis): Promise<void> {
  status.value = 'loading';
  try {
    await load();
    status.value = 'ready';
  } catch {
    status.value = 'failed';
  }
}

/** What to tell the person about a sign-in that did not work. */
export function explainSignIn(error: unknown, expected?: string): string {
  if (error instanceof AccountMismatch && expected) return t('wrongAccount', { email: expected });
  if (!(error instanceof SignInError)) return t('signInFailed');
  switch (error.kind) {
    case 'popup-blocked':
      return t('popupBlocked');
    case 'cancelled':
      return t('signInCancelled');
    case 'scope-missing':
      return t('scopeMissing');
    case 'failed':
      return t('signInFailed');
  }
}
