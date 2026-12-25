import { attempt } from '../shell/attempt.ts';
import { toast } from '../shell/toasts.tsx';
import type { OpenVault } from '../vault/open.ts';
import { requestGrants } from './manifests.ts';
import { t } from './strings.ts';

/** Lets the person pick these items in Google's window, and says what came of it. */
export async function giveAccess(v: OpenVault, ids: string[]): Promise<void> {
  await attempt(async () => {
    const { granted } = await requestGrants(v, ids);
    toast(granted.length > 0 ? t('given', { n: granted.length }) : t('nothingChosen'));
  }, t('giveFailed'));
}
