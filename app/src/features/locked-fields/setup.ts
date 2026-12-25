import { openDialog } from '../../shell/dialogs.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { keepPlace } from './place.ts';

async function open(vault: OpenVault, isNewKey: boolean): Promise<void> {
  const restore = keepPlace();
  if (await openDialog(() => import('./SetupDialog.tsx'), { vault, isNewKey })) restore();
}

export const setUp = (vault: OpenVault): void => void open(vault, false);

export const makeNewKey = (vault: OpenVault): void => void open(vault, true);
