import { readAgain } from '../../inbox/read.ts';
import { attempt } from '../../shell/attempt.ts';
import { navigate } from '../../shell/router.ts';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

/** Reads a document again and leads to where the result is reviewed. */
export async function reread(v: OpenVault, { id }: VaultFile): Promise<void> {
  if (await attempt(() => readAgain(v, id), t('readAgainFailed'))) navigate(`/inbox/${id}`);
}
