import { GoogleError } from '../google/http.ts';
import { t } from './strings.ts';
import { toast } from './toasts.tsx';

export const driveFull = (): string => t('driveFull');

/** What to tell a person about work that failed. */
export function explain(error: unknown, failed: string): string {
  const kind = error instanceof GoogleError ? error.kind : null;
  if (kind === 'offline') return t('needsConnection');
  return kind === 'quota' ? driveFull() : failed;
}

/**
 * For work that starts with a click and has no place of its own to show a failure. True when it
 * worked. Otherwise the person has been told.
 */
export async function attempt(
  work: () => Promise<unknown>,
  failed = t('didNotWork'),
): Promise<boolean> {
  try {
    await work();
    return true;
  } catch (error) {
    console.warn(error);
    toast(explain(error, failed));
    return false;
  }
}
